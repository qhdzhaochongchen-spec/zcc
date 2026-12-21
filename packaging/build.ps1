#Requires -Version 5.1
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$Source,
  [Parameter(Mandatory)][string]$Output,
  [ValidatePattern('^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$')][string]$Version,
  [string]$Compiler=(Join-Path ${env:ProgramFiles(x86)} 'NSIS\makensis.exe'),
  [string]$FixtureRoot
)
$ErrorActionPreference='Stop'
$program=Get-Item -LiteralPath (Join-Path $Source 'Zz.exe')
$stamp=$program.VersionInfo
$actual=[Reflection.AssemblyName]::GetAssemblyName($program.FullName).Version.ToString(3)
if($actual -cne $stamp.FileVersion -or $actual -cne $stamp.ProductVersion -or $stamp.ProductName -cne 'Zz'){
  throw 'Inconsistent Zz.exe version metadata'
}
if(!$Version){$Version=$actual}
if(!$FixtureRoot -and $Version -cne $actual){throw "Installer version mismatch: $Version vs $actual"}
$versionNumber=[version]$Version
if([Math]::Max($versionNumber.Major,[Math]::Max($versionNumber.Minor,$versionNumber.Build)) -gt 65535){throw 'Invalid Windows version'}
$src=(Get-Item -LiteralPath $Source).FullName.TrimEnd('\')
$compilerPath=(Get-Item -LiteralPath $Compiler).FullName
$settings=@('/V2','/NOCONFIG','/INPUTCHARSET','UTF8',"/DAPP_VERSION=$Version")
if($FixtureRoot){
  $fixture=(Get-Item -LiteralPath $FixtureRoot).FullName
  if(-not $fixture.StartsWith((Join-Path $PSScriptRoot '.tests\'),[StringComparison]::OrdinalIgnoreCase)){ throw 'Unexpected fixture directory' }
  $settings+="/DFIXTURE_ROOT=$fixture"
}
$target=[IO.Path]::GetFullPath($ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Output)).TrimEnd('\')
if(($target+'\').StartsWith(($src+'\'),[StringComparison]::OrdinalIgnoreCase)){throw 'Output must be outside Source'}
if("$src$target$FixtureRoot" -match '[\r\n!"$]'){throw 'Invalid build path'}
# Accept only production files, including hashed Vite assets. Never package settings or data.
$expected=@(
 'Zz.exe','LICENSE.txt','Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.Wpf.dll','NOTICE.txt',
 'pngjs-LICENSE.txt','WebView2Loader.dll',
 'ui\index.html','ui\lab.html'
)
$files=@()
foreach($sub in @('','ui','ui\assets')){
  $folder=if($sub){Join-Path $src $sub}else{$src}
  if((Get-Item -LiteralPath $folder).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Directory link rejected'}
  foreach($item in Get-ChildItem -LiteralPath $folder -Force){
    $rel=$item.FullName.Substring($src.Length+1)
    if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw "Link rejected: $rel"}
    if($item.PSIsContainer -and ($rel -in 'ui','ui\assets')){continue}
    if($item.PSIsContainer -or !(($rel -in $expected) -or ($rel -cmatch '^ui\\assets\\(?:zz-[\w-]{8}\.svg|(?:index|PriceStudio)-[\w-]{8}\.css|(?:codec\.worker|index|PriceStudio|main)-[\w-]{8}\.js)$'))){
      throw "Unexpected release item: $rel"
    }
    if(!$item.Length){throw "Empty release item: $rel"}
    $files+=$rel
  }
}
foreach($required in $expected){if($required -notin $files){throw "Missing release item: $required"}}
foreach($mask in 'zz-*.svg','index-*.js','index-*.css','PriceStudio-*.js','PriceStudio-*.css','codec.worker-*.js','main-*.js'){
  if(!($files -like "ui\assets\$mask")){throw "Missing asset $mask"}
}
if($files.Count -ne 17){throw "Unexpected build contents: $($files.Count) files"}
[void][IO.Directory]::CreateDirectory($target)
$name=if($FixtureRoot){"Fixture-$Version.exe"}else{"ZzOpen-Setup-$Version-x64.exe"}
$installer=Join-Path $target $name
if(Test-Path -LiteralPath $installer){throw "Output exists: $installer"}
$settings+="/DAPP_OUTPUT=$installer"
# NSIS reads a fixed list of individually validated files. No recursive wildcards.
$listFile=Join-Path $target ('inputs-'+[Guid]::NewGuid().ToString('N')+'.nsh')
$lines=foreach($sub in @('','ui','ui\assets')){
  if($sub){'SetOutPath "$Pending\'+$sub+'"'}else{'SetOutPath "$Pending"'}
  foreach($rel in $files){
    if([IO.Path]::GetDirectoryName($rel) -eq $sub){'File "'+$src+'\'+$rel+'"'}
  }
}
try{
  [IO.File]::WriteAllLines($listFile,[string[]]$lines,[Text.UTF8Encoding]::new($true))
  $settings+="/DINPUT_LIST=$listFile"
  & $compilerPath @settings (Join-Path $PSScriptRoot 'ZzOpen.nsi') | Out-Host
  if($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $installer)){throw 'NSIS build failed'}
  Get-FileHash -LiteralPath $installer -Algorithm SHA256
} finally {
  if(Test-Path -LiteralPath $listFile){Remove-Item -LiteralPath $listFile -Force}
}
