; Per-user Windows x64 setup. Fixture builds keep shortcuts under their root and skip registry changes.
Unicode true
RequestExecutionLevel user
ManifestDPIAware true
ManifestSupportedOS all
SetCompressor /SOLID lzma
CRCCheck force
AllowSkipFiles off
Name "Zz Open"
OutFile "${APP_OUTPUT}"
VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey /LANG=2052 ProductName "Zz Open"
VIAddVersionKey /LANG=2052 FileDescription "Zz 工作台安装程序"
VIAddVersionKey /LANG=2052 FileVersion "${APP_VERSION}"
VIAddVersionKey /LANG=2052 ProductVersion "${APP_VERSION}"
VIAddVersionKey /LANG=2052 LegalCopyright "Zz Open"
!include MUI2.nsh
!include LogicLib.nsh
!include x64.nsh
!include WinVer.nsh
!include Win\COM.nsh
!include WordFunc.nsh
!define PRODUCT "ZzOpen.Native"
!define UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT}"
!define WV2 "SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
!ifdef FIXTURE_ROOT
  !define MENU_DIR "${FIXTURE_ROOT}\Menu"
  !define DESK_DIR "${FIXTURE_ROOT}\Desktop"
  !define BASE "${FIXTURE_ROOT}\Programs\ZzOpen"
  !define LOCK "Local\ZzOpenInstallerFixtureOnly"
!else
  !define MENU_DIR "$SMPROGRAMS"
  !define DESK_DIR "$DESKTOP"
  !define BASE "$LOCALAPPDATA\Programs\ZzOpen"
  !define LOCK "Local\ZzOpenNativeShell"
!endif
InstallDir "${BASE}"
Var Pending
Var Backup
Var Guard

!define MUI_WELCOMEPAGE_TITLE "安装 Zz Open ${APP_VERSION}"
!define MUI_WELCOMEPAGE_TEXT "仅为当前 Windows 用户安装。$\r$\n$\r$\n应用位置$\r$\n$INSTDIR$\r$\n$\r$\n安装前请先退出工作台。重新安装会保留当前工作区。"
!define MUI_COMPONENTSPAGE_TEXT_TOP "选择需要的快捷方式。安装后请从开始菜单或桌面打开 Zz Open。"
!define MUI_COMPONENTSPAGE_NODESC
!define MUI_FINISHPAGE_TEXT "请从开始菜单或桌面打开 Zz Open。$\r$\n$\r$\n无需 Zz 账号，首次打开网站时请分别登录。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "将移除 Zz 程序和快捷方式。浏览器环境、直播记录、截图和旧版资料会保留在此电脑上。"
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

!macro Halt Reason
  MessageBox MB_ICONSTOP|MB_OK "${Reason}" /SD IDOK
  SetErrorLevel 2
  Abort
!macroend
!macro Lock
  SetShellVarContext current
  System::Call 'kernel32::CreateMutexW(p 0, i 0, w "${LOCK}") p .r0 ?e'
  Pop $1
  StrCpy $Guard $0
  ${If} $Guard == 0
  ${OrIf} $1 == 183
    !insertmacro Halt "请先退出 Zz，再重新运行安装或卸载程序。"
  ${EndIf}
!macroend
Function .onInit
  !insertmacro Lock
  StrCpy $INSTDIR "${BASE}"
  StrCpy $Pending "$INSTDIR.pending"
  StrCpy $Backup "$INSTDIR.previous"
  ${IfNot} ${IsNativeAMD64}
    !insertmacro Halt "此版本需要 Windows x64 电脑。"
  ${EndIf}
  ${IfNot} ${AtLeastWin10}
    !insertmacro Halt "请使用 Windows 10 或 Windows 11。"
  ${EndIf}
  SetRegView 64
  ReadRegDWORD $0 HKLM "SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full" "Release"
  ${If} $0 < 528040
    MessageBox MB_ICONEXCLAMATION|MB_YESNO "需要 .NET Framework 4.8 或更高版本。现在打开微软官方下载页吗？安装后重新运行本程序。" /SD IDNO IDNO +2
    ExecShell "open" "https://dotnet.microsoft.com/zh-cn/download/dotnet-framework/net48"
    SetErrorLevel 3
    Abort
  ${EndIf}
  SetRegView 32
  ReadRegStr $0 HKLM "${WV2}" "pv"
  ReadRegStr $1 HKCU "${WV2}" "pv"
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    ${If} $1 == ""
    ${OrIf} $1 == "0.0.0.0"
      MessageBox MB_ICONEXCLAMATION|MB_YESNO "需要 Microsoft Edge WebView2 运行时。现在打开微软官方下载页吗？请选择常青版 x64，安装后重新运行本程序。" /SD IDNO IDNO +2
      ExecShell "open" "https://developer.microsoft.com/zh-cn/microsoft-edge/webview2/"
      SetErrorLevel 4
      Abort
    ${EndIf}
  ${EndIf}
  SetRegView 64
FunctionEnd

; Reject junctions before touching any managed file, including upgrade backups.
!macro CheckFolder Folder
  System::Call 'kernel32::GetFileAttributesW(w "${Folder}") i .r0'
  ${If} $0 != -1
    IntOp $1 $0 & 0x400
    ${If} $1 != 0
      !insertmacro Halt "安装目录含链接，已停止。请联系管理员检查 ${Folder}。"
    ${EndIf}
  ${EndIf}
!macroend
!macro CheckOwned Path
  !insertmacro CheckFolder "${Path}"
  !insertmacro CheckFolder "${Path}\ui"
  !insertmacro CheckFolder "${Path}\ui\assets"
  !insertmacro CheckFolder "${Path}\install.ini"
  ReadINIStr $2 "${Path}\install.ini" "Install" "Product"
  ${If} $2 != "${PRODUCT}"
    !insertmacro Halt "无法确认目录归属，已保留原文件。请联系管理员检查 ${Path}。"
  ${EndIf}
!macroend
; No recursive removal or access to browser profiles.
!macro RemoveProgram Path
  !insertmacro CheckOwned "${Path}"
  Delete "${Path}\Zz.exe"
  Delete "${Path}\WebView2Loader.dll"
  Delete "${Path}\Microsoft.Web.WebView2.Core.dll"
  Delete "${Path}\Microsoft.Web.WebView2.Wpf.dll"
  Delete "${Path}\LICENSE.txt"
  Delete "${Path}\NOTICE.txt"
  Delete "${Path}\pngjs-LICENSE.txt"
  Delete "${Path}\ui\index.html"
  Delete "${Path}\ui\lab.html"
  Delete "${Path}\ui\assets\zz-*.svg"
  Delete "${Path}\ui\assets\codec.worker-*.js"
  Delete "${Path}\ui\assets\index-*.js"
  Delete "${Path}\ui\assets\index-*.css"
  Delete "${Path}\ui\assets\main-*.js"
  Delete "${Path}\ui\assets\PriceStudio-*.js"
  Delete "${Path}\ui\assets\PriceStudio-*.css"
  RMDir "${Path}\ui\assets"
  RMDir "${Path}\ui"
  Delete "${Path}\Uninstall.exe"
  Delete "${Path}\install.ini"
  RMDir "${Path}"
!macroend

Section "Zz 工作台与开始菜单快捷方式" AppSection
  SectionIn RO
  !insertmacro CheckFolder "$INSTDIR"
  !insertmacro CheckFolder "$Backup"
  !insertmacro CheckFolder "$Pending"
  ; Recover an interrupted directory swap before validating the installed version.
  ${If} ${FileExists} "$Backup\*.*"
    ${IfNot} ${FileExists} "$INSTDIR\*.*"
      !insertmacro CheckOwned "$Backup"
      ClearErrors
      Rename "$Backup" "$INSTDIR"
      ${If} ${Errors}
        !insertmacro Halt "无法还原上次安装。原程序保存在 $Backup。"
      ${EndIf}
    ${Else}
      !insertmacro CheckOwned "$INSTDIR"
      !insertmacro RemoveProgram "$Backup"
    ${EndIf}
  ${EndIf}
  ${If} ${FileExists} "$INSTDIR\*.*"
    !insertmacro CheckOwned "$INSTDIR"
    ReadINIStr $0 "$INSTDIR\install.ini" "Install" "Version"
    ${VersionCompare} $0 "${APP_VERSION}" $1
    ${If} $1 == 1
      !insertmacro Halt "已安装较新的 Zz $0，请使用相同或更高版本。"
    ${EndIf}
  ${EndIf}
  ${If} ${FileExists} "$Pending\*.*"
    !insertmacro RemoveProgram "$Pending"
    ${If} ${FileExists} "$Pending\*.*"
      !insertmacro Halt "请先检查残留的临时目录 $Pending。"
    ${EndIf}
  ${EndIf}
  ClearErrors
  SetOutPath "$Pending"
  WriteINIStr "$Pending\install.ini" "Install" "Product" "${PRODUCT}"
  WriteINIStr "$Pending\install.ini" "Install" "Version" "${APP_VERSION}"
  !include "${INPUT_LIST}"
  WriteUninstaller "$Pending\Uninstall.exe"
  SetOutPath "$TEMP"
  ${If} ${Errors}
    !insertmacro Halt "暂存新程序失败，旧程序已保留。请检查可用空间和目录权限。"
  ${EndIf}
  !insertmacro CheckOwned "$Pending"
  ${If} ${FileExists} "$INSTDIR\*.*"
    ClearErrors
    Rename "$INSTDIR" "$Backup"
    ${If} ${Errors}
      !insertmacro Halt "无法更新原程序，请退出 Zz 并检查程序目录是否被占用。"
    ${EndIf}
  ${EndIf}
  ClearErrors
  Rename "$Pending" "$INSTDIR"
  ${If} ${Errors}
    ${If} ${FileExists} "$Backup\*.*"
      ClearErrors
      Rename "$Backup" "$INSTDIR"
      ${If} ${Errors}
        !insertmacro Halt "更新失败，原程序保存在 $Backup。"
      ${EndIf}
    ${EndIf}
    !insertmacro Halt "更新失败，未替换原程序。"
  ${EndIf}
  SetOutPath "$INSTDIR"
  !ifdef FIXTURE_ROOT
    CreateDirectory "${MENU_DIR}"
    CreateDirectory "${DESK_DIR}"
  !endif
  CreateShortcut "${MENU_DIR}\Zz Open.lnk" "$INSTDIR\Zz.exe" "" "$INSTDIR\Zz.exe" 0
  !ifndef FIXTURE_ROOT
    WriteRegStr HKCU "${UNINSTALL}" "DisplayName" "Zz Open"
    WriteRegStr HKCU "${UNINSTALL}" "DisplayVersion" "${APP_VERSION}"
    WriteRegStr HKCU "${UNINSTALL}" "DisplayIcon" "$INSTDIR\Zz.exe,0"
    WriteRegStr HKCU "${UNINSTALL}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${UNINSTALL}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegStr HKCU "${UNINSTALL}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
    WriteRegDWORD HKCU "${UNINSTALL}" "NoModify" 1
    WriteRegDWORD HKCU "${UNINSTALL}" "NoRepair" 1
  !endif
  ${If} ${FileExists} "$Backup\*.*"
    !insertmacro RemoveProgram "$Backup"
  ${EndIf}
SectionEnd

Section "创建桌面快捷方式" DesktopSection
  SetOutPath "$INSTDIR"
  CreateShortcut "${DESK_DIR}\Zz Open.lnk" "$INSTDIR\Zz.exe" "" "$INSTDIR\Zz.exe" 0
  WriteINIStr "$INSTDIR\install.ini" "Install" "Desktop" "1"
SectionEnd

Function un.onInit
  !insertmacro Lock
  SetRegView 64
  ${If} $INSTDIR != "${BASE}"
    !insertmacro Halt "请从系统的已安装应用中卸载 Zz。"
  ${EndIf}
  !insertmacro CheckOwned "$INSTDIR"
FunctionEnd
Section "Uninstall"
  SetOutPath "$TEMP"
  ReadINIStr $3 "$INSTDIR\install.ini" "Install" "Desktop"
  !insertmacro RemoveProgram "$INSTDIR"
  Delete "${MENU_DIR}\Zz Open.lnk"
  ${If} $3 == 1
    Delete "${DESK_DIR}\Zz Open.lnk"
  ${EndIf}
  !ifndef FIXTURE_ROOT
    DeleteRegKey HKCU "${UNINSTALL}"
  !endif
SectionEnd
