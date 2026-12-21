param([switch]$Test,[switch]$Shell,[switch]$Stage)
$ErrorActionPreference='Stop'
if(!$Shell){throw 'Use -Shell'}
$root=Split-Path $PSScriptRoot -Parent
$ver='1.0.4370.26'
$cache=New-Item -ItemType Directory -Force -Path (Join-Path $root '.test-runs/webview2-sdk')
$zip=Join-Path $cache.FullName 'sdk.zip'
if(!(Test-Path -LiteralPath $zip)){
  Invoke-WebRequest -Uri "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$ver/microsoft.web.webview2.$ver.nupkg" -OutFile $zip
}
if((Get-FileHash $zip).Hash -ne '1C0DACAC84B70109B3FD42F90C53A0BA942ABC3A87590D7A4E0CCD86E4A06CF4'){throw 'Unexpected SDK hash'}
$dest=if($Test){'.test-runs/shell-check'}elseif($Stage){'.test-runs/shell-stage'}else{'release/Zz'}
$out=(New-Item -ItemType Directory -Force -Path (Join-Path $root $dest)).FullName
Add-Type -AssemblyName System.IO.Compression.FileSystem
$z=[IO.Compression.ZipFile]::OpenRead($zip)
try{
  foreach($n in @('lib/net462/Microsoft.Web.WebView2.Core.dll','lib/net462/Microsoft.Web.WebView2.Wpf.dll','runtimes/win-x64/native/WebView2Loader.dll','LICENSE.txt','NOTICE.txt')){
    $file=Join-Path $out (Split-Path $n -Leaf)
    [IO.Compression.ZipFileExtensions]::ExtractToFile($z.GetEntry($n),$file,$true)
    if($file.EndsWith('.dll') -and (Get-AuthenticodeSignature $file).Status -ne 'Valid'){throw "Invalid signature $n"}
  }
}finally{$z.Dispose()}
$fx="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
$exe=if($Shell){Join-Path $out 'Zz.exe'}else{Join-Path $out 'Zz-WebView2.exe'}
$cs=@('/nologo','/optimize+','/platform:x64','/codepage:65001',"/out:$exe","/win32manifest:$PSScriptRoot\native.manifest",'/r:System.Xaml.dll','/r:System.Web.Extensions.dll')
foreach($n in 'WindowsBase','PresentationCore','PresentationFramework'){$cs+="/r:$fx\WPF\$n.dll"}
foreach($n in 'Core','Wpf'){$cs+="/r:$out\Microsoft.Web.WebView2.$n.dll"}
if($Shell){
  & node "$PSScriptRoot\shell\build.mjs" $out $(if($Test){'test'}else{'release'})
  if($LASTEXITCODE){throw 'Shell UI build failed'}
  $cs+='/r:System.Management.dll'
  $cs+=@('/r:System.Windows.Forms.dll',"/resource:$PSScriptRoot\resource-probe.js,resource-probe.js","/resource:$PSScriptRoot\resource-transfer.js,resource-transfer.js")
  $cs+=@('/r:System.Security.dll','/r:System.Net.Http.dll')
  foreach($n in 'UIAutomationClient','UIAutomationTypes'){$cs+="/r:$fx\WPF\$n.dll"}
  $cs+='/target:winexe'
  $cs+="$PSScriptRoot\ResourceDownloads.cs"
  $cs+=@("$PSScriptRoot\BrowserProfile.cs","$PSScriptRoot\PageTool.cs","$PSScriptRoot\PriceExport.cs","$PSScriptRoot\LocalReport.cs","$PSScriptRoot\Embedded.cs","$PSScriptRoot\Shell.cs")
}
& "$fx\csc.exe" @cs
if($LASTEXITCODE){throw 'Build failed'}
if($Test){ & node "$root/tests/check.mjs"; if($LASTEXITCODE){throw 'Tests failed'} }
Write-Output $exe
