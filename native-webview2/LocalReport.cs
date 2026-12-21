using System;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using System.Windows;
using Microsoft.Win32;

internal static class LocalReport {
    // Only the app UI can ask. Paths and file names do not come from a web page.
    public static async Task<string> Save(Window owner,string kind,string format,string text){
        string label=null;
        if(kind=="page-tool" && format=="boleplugin" && text!=null && Encoding.UTF8.GetByteCount(text)<=65536)
            label="Zz 网页插件";
        else if(kind=="workspace-template" && format=="bolegroup" && text!=null && Encoding.UTF8.GetByteCount(text)<=262144)
            label="Zz 岗位模板";
        else throw new Exception("不支持的导出类型");
        if(String.IsNullOrWhiteSpace(text)||text.Length>4000000)throw new Exception("报表为空或内容过大");
        string ext="."+format;
        string file;
#if SHELL_TEST
        file=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,Guid.NewGuid().ToString("N")+"-"+kind+ext);
#else
        var picker=new SaveFileDialog{
            Title="导出"+label, DefaultExt=ext, AddExtension=true,OverwritePrompt=false,
            FileName=label+"-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+ext,
            Filter=format.ToUpperInvariant()+" (*"+ext+")|*"+ext
        };
        if(picker.ShowDialog(owner)!=true)return null;
        file=picker.FileName;
#endif
        if(!String.Equals(Path.GetExtension(file),ext,StringComparison.OrdinalIgnoreCase))throw new IOException("文件名应以 "+ext+" 结尾");
        await Task.Run(()=>{
            if(File.Exists(file))throw new IOException("文件已存在，请换一个名称");
            using(var output=new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None))
            using(var writer=new StreamWriter(output,new UTF8Encoding(format=="csv"))){writer.Write(text);}
        });
        return Path.GetFileName(file);
    }
}
