using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Obj=System.Collections.Generic.Dictionary<string,object>;

// A local plugin supplies data only. Neither an executable module nor script text
// is accepted by the bridge, and reading never wakes or navigates another tab.
internal static class PageTool {
    const string Selector=@"\A[.#]?[A-Za-z_][A-Za-z0-9_-]*(?: [.#]?[A-Za-z_][A-Za-z0-9_-]*){0,5}\z";
    static string Text(Obj data,string key){
        object value;
        return data!=null&&data.TryGetValue(key,out value)?value as string??"":"";
    }
    static List<object> Fields(Obj data){
        object raw;
        var rows=data.TryGetValue("fields",out raw)?raw as IList:null;
        if(rows==null || rows.Count<1 || rows.Count>12)throw new Exception("请选择 1～12 个读取字段");
        var fields=new List<object>();
        foreach(var item in rows){
            var row=item as Obj;
            string type=Text(row,"type"),value=Text(row,"value");
            if(value.Length>100 || Regex.IsMatch(value,@"[\p{Cc}\u2028\u2029]") ||
               !(type=="title" && value=="" || type=="after" && !String.IsNullOrWhiteSpace(value) ||
                 type=="selector" && Regex.IsMatch(value,Selector)))
                throw new Exception("请检查插件的读取字段或选择器");
            fields.Add(new {type=type,value=value});
        }
        return fields;
    }
    const string Reader=@"((origin,fields)=>{
        const b=document.body;
        if(!b || location.origin!==origin || document.readyState!=='complete' ||
           document.visibilityState!=='visible' || innerWidth<2 || innerHeight<2)return null;
        const visible=e=>e&&e.getClientRects().length>0&&
            (!e.checkVisibility||e.checkVisibility({opacityProperty:true,visibilityProperty:true,contentVisibilityAuto:true}));
        if([...document.querySelectorAll('input[type=password]')].some(visible))return null;
        const skip='script,style,noscript,template,iframe,object,embed,form,input,textarea,select,option,[contenteditable],[role=textbox],[hidden],[aria-hidden=true]';
        // Only rendered text nodes; never values, attributes, markup, or frame contents.
        function textOf(root,limit){
            const walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),range=document.createRange();
            let lines=[],count=0,size=0,node;
            while((node=walk.nextNode()) && ++count<=10000 && size<limit){
                const el=node.parentElement,part=node.data.slice(0,limit-size).trim();
                if(!part || !el || el.closest(skip) || !visible(el))continue;
                range.selectNodeContents(node);
                if(!range.getClientRects().length)continue;
                lines.push(part);
                size+=part.length;
            }
            return lines.join('\n');
        }
        let body;
        return fields.map(({type,value})=>{
            if(type==='title')return document.title.trim().slice(0,512);
            if(type==='selector'){
                for(const el of b.querySelectorAll(value)){
                    if(!visible(el)||el.closest(skip))continue;
                    const text=textOf(el,512).replace(/\s+/g,' ').trim();
                    if(text)return text.slice(0,512);
                }
                return '';
            }
            if(body===undefined)body=textOf(b,125000);
            const pos=body.indexOf(value);
            return pos<0?'':body.slice(pos+value.length).replace(/^[\s:：]+/,'').split(/[\r\n]/,1)[0].trim().slice(0,512);
        });
    })";
    public static async Task<object> Run(Embedded business,Obj data){
        string id=Text(data,"id"),profile=Text(data,"profile"),url=Text(data,"url"),
               origin=Text(data,"origin"),kind=Text(data,"kind");
        Uri address;
        if((kind!="read" && kind!="screenshot") || !Uri.TryCreate(url,UriKind.Absolute,out address) ||
           (address.Scheme!="http" && address.Scheme!="https") || address.UserInfo.Length!=0 ||
           origin!=address.GetLeftPart(UriPartial.Authority))
            throw new Exception("当前网站与插件授权不符");
        long revision=business.ToolRevision;
        var core=business.ToolPage(id,revision);
        Action check=delegate {
            if(core==null || business.ToolPage(id,revision)!=core || core.Source!=url || !BrowserProfile.Matches(core,profile))
                throw new Exception("网页未就绪或环境已切换，请重新选择网页");
        };
        check();
        var fields=kind=="read"?Fields(data):new List<object>();
        var json=new JavaScriptSerializer();
        var script=Reader+"("+json.Serialize(origin)+","+json.Serialize(fields)+")";
        var raw=await Timed(core.ExecuteScriptAsync(script));
        check();
        var result=json.Deserialize<string[]>(raw);
        if(result==null || result.Length!=fields.Count || Array.Exists(result,x=>x==null || x.Length>512))
            throw new Exception("页面未就绪，请先完成登录并等待加载");
        if(kind=="read")return result;
        var image=await Timed(Capture(core));
        check();
        return image;
    }
    static async Task<string> Capture(CoreWebView2 core){
        using(var stream=new MemoryStream()){
            await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,stream);
            if(stream.Length<100 || stream.Length>8*1024*1024)throw new Exception("截图为空或超过 8 MB，请调整窗口后重试");
            return "data:image/png;base64,"+Convert.ToBase64String(stream.GetBuffer(),0,(int)stream.Length);
        }
    }
    static async Task<T> Timed<T>(Task<T> task){
        if(await Task.WhenAny(task,Task.Delay(4000))==task)return await task;
        var observer=task.ContinueWith(t=>GC.KeepAlive(t.Exception),TaskContinuationOptions.OnlyOnFaulted);
        throw new TimeoutException("网页响应超时，请稍后重试");
    }
}
