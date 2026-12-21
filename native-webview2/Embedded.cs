using System;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

// Hosts the browser tabs inside the native WPF window. Business automation is
// intentionally outside this public host and can be added through plugins.
internal sealed class Embedded {
    [DllImport("user32.dll")]
    static extern bool SetWindowPos(IntPtr window,IntPtr after,int x,int y,int width,int height,uint flags);
    const uint KeepSizePositionAndFocus=0x0001|0x0002|0x0010;
    readonly Canvas layer;
    readonly Action<object> publish;
    readonly Dictionary<string,WebView2> pages=new Dictionary<string,WebView2>();
    readonly Dictionary<string,string> pageProfiles=new Dictionary<string,string>();
    readonly HashSet<string> retiringProfiles=new HashSet<string>();
    readonly string browserRoot;
    readonly Task<CoreWebView2Environment> environment;
    readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=2000000};
    string active="", placed="";
    string samePageShortcut="";
    int samePageKey, samePageModifiers;
    readonly Dictionary<string,ulong> pendingNavigation=new Dictionary<string,ulong>();
    internal long ToolRevision {get;private set;}
    Rect area;

    internal void SetSamePageKey(Dictionary<string,object> key){
        samePageShortcut=key==null ? "" : (string)key["shortcut"];
        samePageKey=key==null ? 0 : Convert.ToInt32(key["vk"]);
        samePageModifiers=key==null ? 0 : Convert.ToInt32(key["modifiers"]);
    }
    internal CoreWebView2 ToolPage(string id,long revision){
        var page=Page(id);
        if(revision!=ToolRevision || id!=active || id!=placed || page==null || !page.IsVisible ||
           area.Width<=1 || area.Height<=1 || pendingNavigation.ContainsKey(id))return null;
        return page.CoreWebView2;
    }
    public Embedded(Canvas layer,string root,Action<object> publish){
        this.layer=layer;this.publish=publish;
        browserRoot=Path.GetFullPath(Path.Combine(root,"BrowserWebView2"));
        environment=CoreWebView2Environment.CreateAsync(null,browserRoot);
    }
#if SHELL_TEST
    internal Action<CoreWebView2,string> BeforeNavigate;
#endif
    public WebView2 Page(string id){
        WebView2 page;
        return pages.TryGetValue(id,out page)?page:null;
    }
    static bool Web(string url){
        Uri u;return Uri.TryCreate(url,UriKind.Absolute,out u) &&
            (u.Scheme=="https"||u.Scheme=="http") && u.UserInfo.Length==0;
    }
    internal void DuplicateVisiblePage(string id){
        var page=Page(id);
        if(page!=null && page.IsVisible && id==active && id==placed && Web(page.CoreWebView2.Source))
            publish(new {eventName="duplicate-page",id=id});
    }
    void AddPageMenu(CoreWebView2 core,string id){
        CoreWebView2ContextMenuItem duplicate=null;
        core.ContextMenuRequested+=(s,e)=>{
            if(id!=active||id!=placed||e.ContextMenuTarget.Kind!=CoreWebView2ContextMenuTargetKind.Page)return;
            if(duplicate==null){
                duplicate=core.Environment.CreateContextMenuItem("复制标签页",null,CoreWebView2ContextMenuItemKind.Command);
                duplicate.CustomItemSelected+=(sender,args)=>DuplicateVisiblePage(id);
            }
            e.MenuItems.Insert(0,duplicate);
        };
    }
    static string ProfileName(string profile){return BrowserProfile.Name(profile);}
    internal async Task DeleteProfile(string profile,Func<Task> verify){
        var name=ProfileName(profile);
        if(!retiringProfiles.Add(name))throw new Exception("该环境已在删除中");
        bool marked=false;
        WebView2 hidden=null;
        try{
            if(pageProfiles.Any(p=>p.Value==name))
                throw new Exception("请先关闭该环境的网页");
            var env=await environment;
            if(!string.Equals(Path.GetFullPath(env.UserDataFolder).TrimEnd(Path.DirectorySeparatorChar),browserRoot,StringComparison.OrdinalIgnoreCase))
                throw new Exception("浏览器数据目录已变化，未删除环境");
            var options=env.CreateCoreWebView2ControllerOptions();
            options.ProfileName=name;
            hidden=new WebView2{Width=1,Height=1,Focusable=false,IsHitTestVisible=false};
            Canvas.SetLeft(hidden,-32);
            layer.Children.Add(hidden);
            await hidden.EnsureCoreWebView2Async(env,options);
            var target=hidden.CoreWebView2.Profile;
            if(target.IsInPrivateModeEnabled||!string.Equals(target.ProfileName,name,StringComparison.OrdinalIgnoreCase)||
                !Path.GetFullPath(target.ProfilePath).StartsWith(browserRoot+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))
                throw new Exception("无法核对目标环境，未删除登录数据");
            await verify();
            target.Delete();
            marked=true;
        }catch(NotImplementedException){
            throw new Exception("当前 WebView2 不支持删除环境，请更新运行时");
        }finally{
            if(!marked)retiringProfiles.Remove(name);
            if(hidden!=null){
                layer.Children.Remove(hidden);
                try{hidden.Dispose();}catch(InvalidOperationException){if(!marked)throw;}
                catch(COMException){if(!marked)throw;}
            }
        }
    }
    public async Task Open(string id,string profile,string url){
        Guid unique;
        if(!Web(url)||!Guid.TryParse(id,out unique)||string.IsNullOrEmpty(profile))
            throw new Exception("无效的标签、环境或网址");
        var name=ProfileName(profile);
        if(retiringProfiles.Contains(name))throw new Exception("该环境已在删除中，请选择其他环境");
        if(Page(id)!=null)return;
        var page=new WebView2();
        page.PreviewKeyDown+=(s,e)=>{
            if(samePageKey==0 || id!=active || id!=placed || !page.IsVisible || e.Handled)return;
            var key=e.Key==System.Windows.Input.Key.System ? e.SystemKey : e.Key;
            if(System.Windows.Input.KeyInterop.VirtualKeyFromKey(key)!=samePageKey ||
               (int)e.KeyboardDevice.Modifiers!=samePageModifiers)return;
            e.Handled=true;
            if(e.IsRepeat)return;
            var keyName=samePageShortcut;
            page.Dispatcher.BeginInvoke(new Action(()=>{
                if(active==id && page.IsVisible && keyName==samePageShortcut)
                    publish(new {eventName="same-page-key",id=id,shortcut=keyName});
            }));
        };
        pages.Add(id,page);pageProfiles.Add(id,name);layer.Children.Add(page);Layout();
        try{
            var env=await environment;
            if(Page(id)!=page)return;
            var options=env.CreateCoreWebView2ControllerOptions();
            options.ProfileName=name;
            await page.EnsureCoreWebView2Async(env,options);
            if(Page(id)!=page)return;
            var core=page.CoreWebView2;
            core.Settings.IsWebMessageEnabled=false;
            core.Settings.AreHostObjectsAllowed=false;
            AddPageMenu(core,id);
            string destination=null;
            core.NavigationStarting+=(s,e)=>{
                if(!Web(e.Uri)&&e.Uri!="about:blank")e.Cancel=true;
                else if(Page(id)==page){
                    pendingNavigation[id]=e.NavigationId;
                    destination=e.Uri;
                    if(id==active)ToolRevision++;
                    publish(new {eventName="navigating",id=id});
                }
            };
            core.NavigationCompleted+=(s,e)=>{
                if(Page(id)!=page)return;
                ulong pending;
                if(pendingNavigation.TryGetValue(id,out pending)&&e.NavigationId==pending){
                    if(e.IsSuccess)pendingNavigation.Remove(id);
                    publish(new {eventName="loadResult",id=id,url=destination,
                        ok=e.IsSuccess&&e.HttpStatusCode<400,login=e.HttpStatusCode==401});
                }
                if(Web(core.Source))publish(new {eventName="page",id=id,url=core.Source,title=core.DocumentTitle});
            };
            core.SourceChanged+=(s,e)=>{
                if(id==active)ToolRevision++;
                if(Page(id)==page&&Web(core.Source))
                    publish(new {eventName="page",id=id,url=core.Source,title=core.DocumentTitle});
            };
            core.DocumentTitleChanged+=(s,e)=>{
                if(Page(id)==page&&Web(core.Source))
                    publish(new {eventName="page",id=id,url=core.Source,title=core.DocumentTitle});
            };
            core.NewWindowRequested+=(s,e)=>{
                e.Handled=true;
                if(Web(e.Uri))publish(new {eventName="popup",id=id,url=e.Uri,name=e.Name});
            };
            core.WindowCloseRequested+=delegate{publish(new {eventName="closed",id=id});Close(id);};
#if SHELL_TEST
            if(BeforeNavigate!=null)BeforeNavigate(core,url);
#endif
            core.Navigate(url);Layout();
        }catch{
            if(Page(id)==page)Close(id);
            throw;
        }
    }
    public void Close(string id){
        var page=Page(id);
        if(page==null)return;
        pendingNavigation.Remove(id);
        pageProfiles.Remove(id);
        pages.Remove(id);
        layer.Children.Remove(page);
        page.Dispose();
    }
    public void Dispose(){foreach(var id in pages.Keys.ToArray())Close(id);}
    public void Focus(string id){if(id!=active)ToolRevision++;active=id;Layout();}
    public void Bounds(string id,Rect bounds){placed=id;area=bounds;Layout();}
    void Layout(){
        foreach(var p in pages){
            bool show=p.Key==active&&placed==active&&area.Width>1&&area.Height>1;
            var page=p.Value;
            page.Visibility=show?Visibility.Visible:Visibility.Hidden;
            page.Focusable=show;
            System.Windows.Input.KeyboardNavigation.SetIsTabStop(page,show);
            if(show){
                Canvas.SetLeft(page,area.X);Canvas.SetTop(page,area.Y);
                page.Width=area.Width;page.Height=area.Height;
                if(page.Handle!=IntPtr.Zero)
                    SetWindowPos(page.Handle,IntPtr.Zero,0,0,0,0,KeepSizePositionAndFocus);
            }
        }
    }
    public void Navigate(string id,string op,string url){
        var page=Page(id);
        if(page==null||page.CoreWebView2==null)throw new Exception("标签尚未就绪");
        var core=page.CoreWebView2;
        if(op=="navigate"&&Web(url))core.Navigate(url);
        else if(op=="back"&&core.CanGoBack)core.GoBack();
        else if(op=="forward"&&core.CanGoForward)core.GoForward();
        else if(op=="reload")core.Reload();
    }
}
