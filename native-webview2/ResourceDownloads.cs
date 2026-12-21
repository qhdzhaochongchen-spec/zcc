using System;
using System.IO;
using System.Text;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Reflection;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using Microsoft.Web.WebView2.Core;
using Obj=System.Collections.Generic.Dictionary<string,object>;

// One transient index per workbench. The sidebar receives opaque keys, never signed asset URLs.
// No hooks, cookies, download folders or response bodies survive a scan.
internal sealed class ResourceDownloads {
    const int MaxImage=24*1024*1024, MaxVideo=128*1024*1024, CacheLimit=4*1024*1024;
    const string Changed="页面或环境已切换，请重新扫描";
    static readonly string Probe=Script("resource-probe.js"), Transfer=Script("resource-transfer.js");
    static string Script(string name){
        using(var read=new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream(name)))
            return read.ReadToEnd();
    }
    sealed class Asset {
        public string Key,Kind,Name,Url,Poster;
    }
    sealed class Scan {
        public string Id,Profile,Url,Frame,Token=Guid.NewGuid().ToString("N");
        public long Revision;
        public int World;
        public CoreWebView2 Core;
        public Embedded Browser;
        public readonly Dictionary<string,Asset> Items=new Dictionary<string,Asset>();
        public readonly HashSet<string> Images=new HashSet<string>();
        public CancellationTokenSource Saving;
    }
    Scan current;
    readonly SemaphoreSlim cacheAccess=new SemaphoreSlim(1,1);
    public void Stop(){
        if(current!=null && current.Saving!=null)current.Saving.Cancel();
        current=null;
    }
    static string Text(Obj row,string key){
        object value;
        return row!=null && row.TryGetValue(key,out value)?value as string??"":"";
    }
    static int Number(Obj row,string key){
        object value;
        if(row==null || !row.TryGetValue(key,out value) || !(value is int || value is decimal || value is double))return 0;
        double n=Convert.ToDouble(value,CultureInfo.InvariantCulture);
        return n>0 && n<=Int32.MaxValue?(int)n:0;
    }
    static Uri Web(string url){
        Uri u;
        if(url.Length<=4096 && Uri.TryCreate(url,UriKind.Absolute,out u) && (u.Scheme=="https"||u.Scheme=="http")
            && u.UserInfo.Length==0 && !String.IsNullOrEmpty(u.Host))return u;
        return null;
    }
    static Uri Source(string url,Uri origin){
        if(!url.StartsWith("blob:",StringComparison.Ordinal))return Web(url);
        var blob=Web(url.Substring(5));
        return blob!=null && origin.GetLeftPart(UriPartial.Authority)==blob.GetLeftPart(UriPartial.Authority)?blob:null;
    }
    void Check(Scan s){
        if(s==null || s!=current || s.Core==null || s.Core!=s.Browser.ToolPage(s.Id,s.Revision) ||
           s.Core.Source!=s.Url || !BrowserProfile.Matches(s.Core,s.Profile))throw new InvalidDataException(Changed);
    }
    // CDP stays inside this WebView's current main frame. No debugger port or global network listener.
    static readonly JavaScriptSerializer Json=new JavaScriptSerializer{MaxJsonLength=7*1024*1024};
    async Task<Obj> Call(Scan s,string method,object args,Task timeout){
        Check(s);
        if(timeout.IsCompleted)throw new TimeoutException();
        var pending=s.Core.CallDevToolsProtocolMethodAsync(method,Json.Serialize(args));
        if(await Task.WhenAny(pending,timeout)!=pending){
            var observe=pending.ContinueWith(t=>GC.KeepAlive(t.Exception),TaskContinuationOptions.OnlyOnFaulted);
            throw new TimeoutException();
        }
        Check(s);
        var msg=Json.Deserialize<Obj>(await pending);
        if(msg==null || msg.ContainsKey("exceptionDetails"))throw new InvalidOperationException();
        return msg;
    }
    async Task<Obj> Evaluate(Scan s,string expression,Task timeout,string group=null){
        var args=new Obj{{"expression",expression},{"contextId",s.World},{"awaitPromise",true},{"returnByValue",group==null}};
        if(group!=null)args["objectGroup"]=group;
        var answer=await Call(s,"Runtime.evaluate",args,timeout);
        return (Obj)answer["result"];
    }
    async Task<object> Index(Scan s){
        var timeout=Task.Delay(8000);
        var tree=(Obj)(await Call(s,"Page.getResourceTree",new {},timeout))["frameTree"];
        s.Frame=Text(tree["frame"] as Obj,"id");
        // Only read images already in this frame, with a known, bounded encoded size.
        if(tree.ContainsKey("resources"))foreach(Obj entry in (IList)tree["resources"]){
            int size=Number(entry,"contentSize");
            if(size>0 && size<=CacheLimit && Text(entry,"type")=="Image" &&
               Text(entry,"mimeType").StartsWith("image/",StringComparison.OrdinalIgnoreCase))
                s.Images.Add(Text(entry,"url"));
        }
        s.World=Number(await Call(s,"Page.createIsolatedWorld",new {frameId=s.Frame,worldName="Zz.PageResources"},timeout),"executionContextId");
        var data=(Obj)(await Evaluate(s,Probe,timeout))["value"];
        if(Text(data,"error")=="login")throw new InvalidDataException("请先完成登录，再读取资源");
        if(!data.ContainsKey("items"))throw new InvalidDataException("网页尚未加载完成，请刷新重试");
        var rows=new List<object>();
        var origin=Web(s.Url);
        var known=new HashSet<string>();
        foreach(Obj item in (IList)data["items"]){
            if(rows.Count>=200)break;
            string url=Text(item,"url"),kind=Text(item,"kind"),poster=Text(item,"poster");
            var source=Source(url,origin);
            if(source==null || (kind!="image" && kind!="video") || !known.Add(url))continue;
            var key=(rows.Count+1).ToString(CultureInfo.InvariantCulture);
            var name=SafeName(Text(item,"name"),kind,key);
            var asset=s.Items[key]=new Asset{Key=key,Kind=kind,Url=url,Name=name,Poster=Source(poster,origin)==null?"":poster};
            rows.Add(new {key=key,kind=kind,name=name,width=Number(item,"width"),height=Number(item,"height"),host=source.Host});
        }
        return new {token=s.Token,items=rows,limited=data.ContainsKey("limited") && true.Equals(data["limited"])};
    }
    static string SafeName(string name,string kind,string key){
        var stem=Regex.Replace(name,@"\.(?:png|jpe?g|gif|webp|bmp|avif|mp4|mov|webm)$","",RegexOptions.IgnoreCase);
        stem=Regex.Replace(stem,@"[\p{C}<>:""/\\|?*#&]+"," ").Trim(' ','.');
        if(stem.Length>60)stem=stem.Substring(0,60).TrimEnd(' ','.');
        if(stem.Length==0)stem=(kind=="video"?"视频":"图片")+key;
        if(Regex.IsMatch(stem,@"^(?:CON|PRN|AUX|NUL|COM[0-9¹²³]|LPT[0-9¹²³])(?:\.|$)",RegexOptions.IgnoreCase))stem="_"+stem;
        return stem;
    }
    async Task<string> Cached(Scan s,string url,Task timeout){
        if(!s.Images.Contains(url))return "";
        // WebView2 requires Page.enable for getResourceContent. Serialize cache
        // reads, and put the domain back to sleep before the next command.
        await cacheAccess.WaitAsync();
        try{
            await Call(s,"Page.enable",new {},timeout);
            var image=await Call(s,"Page.getResourceContent",new {frameId=s.Frame,url=url},timeout);
            string b64=Text(image,"content");
            if(true.Equals(image["base64Encoded"]) && b64.Length>16 && b64.Length<=4*((CacheLimit+2)/3))return b64;
        }catch{Check(s);}
        finally{EndCacheRead(s.Core);}
        return "";
    }
    async void EndCacheRead(CoreWebView2 core){
        try{await Task.WhenAny(core.CallDevToolsProtocolMethodAsync("Page.disable","{}"),Task.Delay(1000));}
        catch{}
        finally{cacheAccess.Release();}
    }
    async Task<string> Thumbnail(Scan s,Asset item){
        var timeout=Task.Delay(4000);
        string url=item.Kind=="image"?item.Url:item.Poster;
        try{
            for(int pass=0;pass<2;pass++){
                string cache=pass==0?"":await Cached(s,url,timeout);
                if(pass==1 && cache.Length==0)break;
                var args=new {url=item.Url,kind=item.Kind,preview=true,cached=cache};
                string value=Text(await Evaluate(s,"("+Transfer+"\n)("+Json.Serialize(args)+")",timeout),"value");
                if(value.StartsWith("data:image/jpeg;base64,",StringComparison.Ordinal) && value.Length<300000)return value;
            }
        }catch{Check(s);}
        return "";
    }
    static string Extension(FileStream stream,string kind){
        var b=new byte[32];stream.Position=0;
        if(stream.Read(b,0,b.Length)<16)return null;
        var text=Encoding.ASCII.GetString(b);
        if(kind=="image"){
            if(BitConverter.ToUInt64(b,0)==0x0a1a0a0d474e5089UL && text.Substring(12,4)=="IHDR")return "png";
            if(b[0]==255 && b[1]==216 && b[2]==255)return "jpg";
            if(text.StartsWith("GIF87a") || text.StartsWith("GIF89a"))return "gif";
            if(text.StartsWith("RIFF") && text.Substring(8,4)=="WEBP")return "webp";
            if(text.StartsWith("BM") && BitConverter.ToUInt32(b,2)==stream.Length)return "bmp";
            if(text.Substring(4,4)=="ftyp" && (text.Contains("avif") || text.Contains("avis")))return "avif";
        }else{
            if(BitConverter.ToUInt32(b,0)==0xa3df451a)return "webm";
            if(text.Substring(4,4)=="ftyp" && !text.Contains("avif") && !text.Contains("mif1")){
                if(text.Substring(8,4)=="qt  ")return "mov";
                if(Regex.IsMatch(text.Substring(8,4),@"^(?:iso.|mp4.|avc1|M4V |MSNV|dash)$"))return "mp4";
            }
        }
        return null;
    }
    static string Error(string code,string kind){
        switch(code){
            case "size":return kind=="video"?"视频超过 128 MB":"图片超过 24 MB";
            case "format":return "文件格式不支持";
            case "restricted":return "页面限制保存";
            case "short":return "文件未传完";
            default:return "站点不允许直连或资源已失效";
        }
    }
    static async void Release(CoreWebView2 core,string group,string handle){
        try{
            if(handle!="")await core.CallDevToolsProtocolMethodAsync("Runtime.callFunctionOn",
                Json.Serialize(new {objectId=handle,functionDeclaration="function(){this.stop()}"}));
        }catch{}
        try{await core.CallDevToolsProtocolMethodAsync("Runtime.releaseObjectGroup",Json.Serialize(new {objectGroup=group}));}catch{}
    }
    async Task TransferTo(Scan s,Asset asset,FileStream output,CancellationToken cancel,Action<string> progress){
        int limit=asset.Kind=="video"?MaxVideo:MaxImage;
        using(var deadline=CancellationTokenSource.CreateLinkedTokenSource(cancel)){
            deadline.CancelAfter(TimeSpan.FromMinutes(3));
            var timeout=Task.Delay(Timeout.Infinite,deadline.Token);
            string group=Guid.NewGuid().ToString("N"),handle="";
            try{
                if(asset.Kind=="image"){
                    var cached=await Cached(s,asset.Url,timeout);
                    if(cached!=""){
                        var bytes=Convert.FromBase64String(cached);
                        await output.WriteAsync(bytes,0,bytes.Length,cancel);
                        return;
                    }
                }
                string args=Json.Serialize(new {url=asset.Url,kind=asset.Kind,limit=limit});
                handle=Text(await Evaluate(s,"("+Transfer+"\n)("+args+")",timeout,group),"objectId");
                if(handle.Length==0)throw new InvalidOperationException();
                var next=new {objectId=handle,functionDeclaration="function(){return this.next()}",awaitPromise=true,returnByValue=true};
                long last=0;
                for(;;){
                    cancel.ThrowIfCancellationRequested();
                    var response=(Obj)(await Call(s,"Runtime.callFunctionOn",next,timeout))["result"];
                    var value=(Obj)response["value"];
                    if(value.ContainsKey("error")){
                        throw new InvalidDataException(Error(Text(value,"error"),asset.Kind));
                    }
                    if(value.ContainsKey("size")){
                        if(Number(value,"size")!=output.Length)throw new InvalidDataException(Error("short",asset.Kind));
                        return;
                    }
                    var block=Convert.FromBase64String(Text(value,"chunk"));
                    if(block.Length==0 || block.Length>262144 || output.Length+block.Length>limit)
                        throw new InvalidDataException(Error("size",asset.Kind));
                    await output.WriteAsync(block,0,block.Length,cancel);
                    if(output.Length-last>=1024*1024){
                        last=output.Length;
                        int total=Number(value,"expected");
                        progress(total>0?Math.Min(99,100*last/total)+"%":(last/1048576)+" MB");
                    }
                }
            }catch(OperationCanceledException){
                cancel.ThrowIfCancellationRequested();
                throw new TimeoutException();
            }finally{
                deadline.Cancel();
                if(handle!="")Release(s.Core,group,handle);
            }
        }
    }
    static string Commit(string file,string folder,string stem,string ext){
        for(int i=0;i<10000;i++){
            string name=stem+(i==0?"":" ("+i+")")+"."+ext;
            var path=Path.Combine(folder,name);
            if(File.Exists(path)||Directory.Exists(path))continue;
            try{File.Move(file,path);return name;}
            catch(IOException){if(!File.Exists(path))throw;}
        }
        throw new IOException();
    }
    async Task<string> SaveOne(Scan s,Asset asset,string folder,CancellationToken cancel,Action<string> progress){
        string temp=Path.Combine(folder,".zz-"+Guid.NewGuid().ToString("N")+".part");
        bool created=false;
        try{
            string ext;
            using(var output=new FileStream(temp,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None,65536,true)){
                created=true;
                await TransferTo(s,asset,output,cancel,progress);
                cancel.ThrowIfCancellationRequested();
                ext=Extension(output,asset.Kind);
                if(ext==null)throw new InvalidDataException(Error("format",asset.Kind));
            }
            Check(s);
            cancel.ThrowIfCancellationRequested();
            return Commit(temp,folder,asset.Name,ext);
        }finally{if(created && File.Exists(temp))File.Delete(temp);}
    }
#if SHELL_TEST
    internal static string FixtureFolder;
#else
    sealed class PickerOwner:System.Windows.Forms.IWin32Window {
        public IntPtr Handle {get; private set;}
        public PickerOwner(Window owner){Handle=new System.Windows.Interop.WindowInteropHelper(owner).Handle;}
    }
#endif
    static string ChooseFolder(Window owner){
#if SHELL_TEST
        return FixtureFolder;
#else
        using(var picker=new System.Windows.Forms.FolderBrowserDialog()){
            picker.Description="选择素材保存位置";
            picker.ShowNewFolderButton=true;
            return picker.ShowDialog(new PickerOwner(owner))==System.Windows.Forms.DialogResult.OK?picker.SelectedPath:null;
        }
#endif
    }
    async Task<object> Save(Window owner,Scan s,List<Asset> selected,Action<string> progress){
        var files=new List<object>();
        using(var session=new CancellationTokenSource()){
            if(s.Saving!=null)throw new InvalidDataException("请等待当前下载结束");
            s.Saving=session;
            try{
                string folder=ChooseFolder(owner);
                if(String.IsNullOrEmpty(folder))return new {cancelled=true,files=files};
                Check(s);
                // Recheck the current DOM, e.g. when a player or account changed without navigation.
                var data=(Obj)(await Evaluate(s,Probe,Task.Delay(6000)))["value"];
                if(!data.ContainsKey("items"))throw new InvalidDataException("请等待网页加载并完成登录");
                var present=new HashSet<string>();
                foreach(Obj item in (IList)data["items"])present.Add(Text(item,"kind")+"|"+Text(item,"url"));
                foreach(var item in selected){
                    if(session.IsCancellationRequested)break;
                    var label="正在保存 "+(files.Count+1)+" / "+selected.Count;
                    progress(label);
                    string error=null,name=item.Name;
                    try{
                        Check(s);
                        if(!present.Contains(item.Kind+"|"+item.Url))throw new InvalidDataException("资源已变化，请刷新");
                        name=await SaveOne(s,item,folder,session.Token,step=>progress(label+" · "+step));
                    }catch(OperationCanceledException){break;}
                    catch(InvalidDataException ex){error=ex.Message;}
                    catch(UnauthorizedAccessException){error="没有目录写入权限";}
                    catch(IOException){error="文件写入失败，请检查目录或磁盘空间";}
                    catch(TimeoutException){error="下载超时";}
                    catch{error="无法保存，请刷新重试";}
                    if(session.IsCancellationRequested)break;
                    Check(s);
                    files.Add(new {key=item.Key,name=name,error=error});
                }
                return new {folder=folder,files=files,cancelled=session.IsCancellationRequested};
            }finally{s.Saving=null;}
        }
    }
    internal async Task<object> Run(Window owner,Embedded browser,Obj data,Action<string> progress){
        try{
            string action=Text(data,"action"),id=Text(data,"id"),url=Text(data,"url"),profile=Text(data,"profile");
            var s=current;
            if(action=="scan"){
                long revision=browser.ToolRevision;
                var core=browser.ToolPage(id,revision);
                if(core==null || Web(url)==null || core.Source!=url || !BrowserProfile.Matches(core,profile))
                    throw new InvalidDataException(Changed);
                Stop();
                current=s=new Scan{Id=id,Url=url,Profile=profile,Revision=revision,Core=core,Browser=browser};
                return await Index(s);
            }
            if(s==null || s.Id!=id || s.Url!=url || s.Profile!=profile || s.Token!=Text(data,"token"))
                throw new InvalidDataException(Changed);
            if(action=="cancel"){
                if(s.Saving!=null)s.Saving.Cancel();
                return new {cancelled=true};
            }
            Check(s);
            var keys=data.ContainsKey("keys")?data["keys"] as IList:null;
            if(keys==null || keys.Count<1 || keys.Count>50)throw new InvalidDataException("每次请选择 1 至 50 项");
            var selected=new List<Asset>();
            foreach(object key in keys){
                Asset item;
                if(!(key is string) || !s.Items.TryGetValue((string)key,out item) || selected.Contains(item))
                    throw new InvalidDataException("资源不在当前列表中");
                selected.Add(item);
            }
            if(action=="preview" && selected.Count==1)return new {preview=await Thumbnail(s,selected[0])};
            if(action=="save")return await Save(owner,s,selected,progress);
            throw new InvalidDataException("不支持的资源操作");
        }catch(InvalidDataException){throw;}
        catch(TimeoutException){throw new Exception("网页响应超时，请刷新重试");}
        catch{throw new Exception("资源读取未完成，请检查网页或保存位置");}
    }
}
