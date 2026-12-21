using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Controls;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

[assembly: AssemblyVersion(Shell.ReleaseNumber + ".0")]
[assembly: AssemblyFileVersion(Shell.ReleaseNumber)]
[assembly: AssemblyInformationalVersion(Shell.ReleaseNumber)]
[assembly: AssemblyProduct("Zz")]
[assembly: AssemblyTitle("Zz")]

internal sealed class Shell {
    internal const string ReleaseNumber="0.7.22";
    const string Origin="https://zz-open.invalid/index.html";
    public readonly Window Win=new Window {Title="Zz",Width=1440,Height=900,MinWidth=960,MinHeight=610,
        WindowStartupLocation=WindowStartupLocation.CenterScreen};
    public readonly WebView2 View=new WebView2();
    public readonly Embedded Browser;
    public bool External=false;
    readonly ResourceDownloads resources=new ResourceDownloads();
    readonly string root;
    readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=2000000};
    readonly Dictionary<int,string> hotkeys=new Dictionary<int,string>();
    IntPtr hwnd;
    bool closed;
    bool canMergeFrame,mergedFrame;
    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr hwnd,int index,uint modifiers,uint key);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr hwnd,int index);

    [STAThread] public static void Main(){
        bool first;
        using(var guard=new Mutex(true,@"LocalZzOpenNativeShell",out first)){
            if(!first){MessageBox.Show("Zz 工作台已经打开。");return;}
            try{CoreWebView2Environment.GetAvailableBrowserVersionString();}
            catch{MessageBox.Show("请先安装 Microsoft Edge WebView2 运行时，再打开工作台。","Zz");return;}
            var folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ZzOpen","Data");
            var app=new Application();
            var shell=new Shell(folder);
            shell.Win.WindowState=WindowState.Maximized;
            shell.Win.Loaded+=async delegate{
                try{await shell.Start();}
                catch(Exception e){MessageBox.Show(e.Message,"Zz · 启动失败");shell.Win.Close();}
            };
            app.Run(shell.Win);
        }
    }

    public Shell(string folder){
        root=folder;
        Directory.CreateDirectory(root);
        var grid=new Grid();var surface=new Canvas();
        grid.Children.Add(View);grid.Children.Add(surface);Win.Content=grid;
        Browser=new Embedded(surface,root,Emit);
        Win.Closed+=delegate{closed=true;resources.Stop();ClearKeys();Browser.Dispose();View.Dispose();};
    }
    void Emit(object data){
        if(!closed&&View.CoreWebView2!=null)View.CoreWebView2.PostWebMessageAsJson(json.Serialize(data));
    }
    void FrameAction(string action){
        if(!canMergeFrame)throw new Exception("当前窗口使用系统标题栏");
        if(action=="ready"){
            if(mergedFrame)return;
            System.Windows.Shell.WindowChrome.SetWindowChrome(Win,new System.Windows.Shell.WindowChrome {
                CaptionHeight=0,ResizeBorderThickness=new Thickness(4),GlassFrameThickness=new Thickness(0),
                CornerRadius=new CornerRadius(0),UseAeroCaptionButtons=false
            });
            mergedFrame=true;
            Win.StateChanged+=delegate{Emit(new {eventName="frame-state",maximized=Win.WindowState==WindowState.Maximized});};
            return;
        }
        if(!mergedFrame)throw new Exception("窗口尚未就绪");
        switch(action){
            case "minimize":SystemCommands.MinimizeWindow(Win);break;
            case "toggle":
                if(Win.WindowState==WindowState.Maximized)SystemCommands.RestoreWindow(Win);
                else SystemCommands.MaximizeWindow(Win);
                break;
            case "close":SystemCommands.CloseWindow(Win);break;
            default:throw new Exception("不支持的窗口操作");
        }
    }
    public async Task Start(){
        hwnd=new WindowInteropHelper(Win).Handle;
        HwndSource.FromHwnd(hwnd).AddHook(Hook);
        var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(root,"WorkbenchUI"));
        await View.EnsureCoreWebView2Async(env);
        var core=View.CoreWebView2;
        core.Settings.AreBrowserAcceleratorKeysEnabled=false;
        core.Settings.AreDefaultContextMenusEnabled=false;
        core.Settings.IsZoomControlEnabled=false;
        core.Settings.IsPinchZoomEnabled=false;
        core.Settings.AreDevToolsEnabled=false;
        try{core.Settings.IsNonClientRegionSupportEnabled=true;canMergeFrame=true;}
        catch(NotImplementedException){}catch(NotSupportedException){}catch(COMException){}
        core.SetVirtualHostNameToFolderMapping("zz-open.invalid",Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"ui"),CoreWebView2HostResourceAccessKind.DenyCors);
        core.NavigationStarting+=(s,e)=>{if(e.Uri!=Origin)e.Cancel=true;};
        core.NewWindowRequested+=(s,e)=>e.Handled=true;
        core.WebMessageReceived+=Message;
        core.Navigate(Origin);
    }
    IntPtr Hook(IntPtr window,int msg,IntPtr w,IntPtr l,ref bool handled){
        string id;
        if(msg==0x312&&hotkeys.TryGetValue(w.ToInt32(),out id)){handled=true;Emit(new {eventName="key",id=id});}
        return IntPtr.Zero;
    }
    void ClearKeys(){
        foreach(var key in hotkeys.Keys)UnregisterHotKey(hwnd,key);
        hotkeys.Clear();
    }
    List<string> Register(System.Collections.IEnumerable items,string required){
        var failed=new List<string>();
        var desired=new Dictionary<int,string>();
        var added=new List<int>();
        foreach(Dictionary<string,object> key in items){
            var id=(string)key["id"];
            int vk=Convert.ToInt32(key["vk"]),mods=Convert.ToInt32(key["modifiers"]);
            if(vk<1||vk>254||mods<0||mods>15){failed.Add(id);continue;}
            int slot=(mods<<8)|vk;
            if(desired.ContainsKey(slot)){failed.Add(id);continue;}
            if(!hotkeys.ContainsKey(slot)){
                if(!RegisterHotKey(hwnd,slot,(uint)mods|0x4000u,(uint)vk)){failed.Add(id);continue;}
                added.Add(slot);
            }
            desired.Add(slot,id);
        }
        if(required!=null&&failed.Contains(required)){foreach(int slot in added)UnregisterHotKey(hwnd,slot);return failed;}
        foreach(int slot in hotkeys.Keys.Where(k=>!desired.ContainsKey(k)).ToArray()){UnregisterHotKey(hwnd,slot);hotkeys.Remove(slot);}
        foreach(var entry in desired)hotkeys[entry.Key]=entry.Value;
        return failed;
    }
    async void Message(object sender,CoreWebView2WebMessageReceivedEventArgs args){
        if(args.Source!=Origin)return;
        int serial=0;string operation="";
        try{
            var data=json.Deserialize<Dictionary<string,object>>(args.WebMessageAsJson);
            serial=Convert.ToInt32(data["serial"]);
            operation=(string)data["op"];
            object result=null;
            switch(operation){
                case "windowFrame":FrameAction((string)data["action"]);break;
                case "init":
                    result=new {count=1,embedded=true,links=new string[0],mergedFrame=canMergeFrame,
                        maximized=Win.WindowState==WindowState.Maximized};
                    break;
                case "keys":{
                    var required=data.ContainsKey("required")?data["required"] as string:null;
                    result=Register((System.Collections.IEnumerable)data["keys"],required);break;
                }
                case "focus":Browser.Focus((string)data["id"]);break;
                case "open":await Browser.Open((string)data["id"],(string)data["profile"],(string)data["url"]);break;
                case "close":Browser.Close((string)data["id"]);break;
                case "navigate":case "back":case "forward":case "reload":
                    Browser.Navigate((string)data["id"],operation,data.ContainsKey("url")?(string)data["url"]:"");break;
                case "deleteProfile":{
                    var profile=data.ContainsKey("profile")?data["profile"] as string:null;
                    if(String.IsNullOrWhiteSpace(profile))throw new Exception("无效的环境");
                    await Browser.DeleteProfile(profile,()=>Task.CompletedTask);result=true;break;
                }
                case "resources":
                    result=await resources.Run(Win,Browser,data,step=>Emit(new {eventName="resource-progress",request=serial,step=step}));break;
                case "pageTool":
                    result=await PageTool.Run(Browser,data);break;
                case "exportReport":
                    result=await LocalReport.Save(Win,(string)data["kind"],(string)data["format"],(string)data["text"]);break;
                case "savePricePng":
                    result=await PriceExport.Save(Win,(string)data["name"],(string)data["png"],(string)data["audit"]);break;
                case "bounds":
                    Browser.Bounds((string)data["id"],new Rect((int)data["x"],(int)data["y"],(int)data["width"],(int)data["height"]));break;
                default:throw new Exception("不支持的工作台操作");
            }
            var output=new JavaScriptSerializer{MaxJsonLength=12000000};
            View.CoreWebView2.PostWebMessageAsJson(output.Serialize(new {serial=serial,result=result}));
        }catch(Exception e){
            View.CoreWebView2.PostWebMessageAsJson(json.Serialize(new {serial=serial,error=e.Message}));
        }
    }
}
