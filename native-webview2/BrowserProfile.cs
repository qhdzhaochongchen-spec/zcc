using System;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Web.WebView2.Core;

internal static class BrowserProfile {
    internal static string Name(string profile){
        using(var hash=SHA256.Create())
            return "Zz"+BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(profile)),0,16).Replace("-","");
    }
    internal static bool Matches(CoreWebView2 core,string profile){
        return core!=null && !string.IsNullOrEmpty(profile) &&
            String.Equals(core.Profile.ProfileName,Name(profile),StringComparison.OrdinalIgnoreCase);
    }
}
