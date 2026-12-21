using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using Microsoft.Win32;

// Called only by the local workbench WebView. No destination path is accepted from JS.
internal static class PriceExport {
    public static async Task<string> Save(Window owner,string suggested,string png,string audit){
        if(String.IsNullOrEmpty(png)||png.Length>33554432||audit==null||audit.Length>65536)
            throw new InvalidDataException("导出文件大小超出限制");
        var safe=new string((suggested??"").Where(c=>!Path.GetInvalidFileNameChars().Contains(c)).Take(90).ToArray());
        string name=Path.GetFileNameWithoutExtension(safe).Trim();
        if(String.IsNullOrEmpty(name))name="商品图";
        var bytes=Convert.FromBase64String(png);
        if(bytes.Length<32||!bytes.Take(8).SequenceEqual(new byte[]{137,80,78,71,13,10,26,10}))
            throw new InvalidDataException("图片格式校验失败");
        string target;
#if SHELL_TEST
        if(Environment.GetEnvironmentVariable("BOLE_TEST_SUITE")=="price"){
            target=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"price-output.png");
        }else
#endif
        {
            var dialog=new SaveFileDialog{Title="另存改价后的商品图",AddExtension=true,DefaultExt=".png",Filter="PNG 图片 (*.png)|*.png",FileName=name+"-改价.png",OverwritePrompt=false};
            if(dialog.ShowDialog(owner)!=true)return null;
            target=dialog.FileName;
        }
        await Task.Run(()=>Write(target,bytes,audit));
        return Path.GetFileName(target);
    }
    static void Write(string target,byte[] bytes,string audit){
        string log=target+".audit.json";
        if(!String.Equals(Path.GetExtension(target),".png",StringComparison.OrdinalIgnoreCase))throw new IOException("请保存为 .png 图片");
        if(File.Exists(target)||File.Exists(log))throw new IOException("图片或校验记录已存在，请换一个文件名");
        bool imageCreated=false,logCreated=false;
        try{
            using(var output=new FileStream(target,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                imageCreated=true;
                output.Write(bytes,0,bytes.Length);
                if(audit.Length>0){
                    using(var sidecar=new FileStream(log,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                        logCreated=true;
                        var json=Encoding.UTF8.GetBytes(audit);
                        sidecar.Write(json,0,json.Length);
                    }
                }
            }
        } catch{
            if(logCreated)File.Delete(log);
            if(imageCreated)File.Delete(target);
            throw;
        }
    }
}