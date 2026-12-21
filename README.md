# Zz Open 0.7.22

一个面向 Windows 的多账号工作台。用工作组组织常用页面，每个账号环境保留自己的登录状态。桌面宿主使用 C#、WPF 和 WebView2，界面使用 Vue 与 TypeScript。

这份源码来自 Zz 0.7.22 的原生工作台。公开仓库保留 Windows 原生宿主、账号环境、工作组、标签页、插件中心和通用网页工具，方便社区在现有工作台里继续增加浏览器工具与直播工具。

截图中的业务菜单（数据看板、自动讲解、预热／开价、快捷上下架、超级福袋、数据采集、下播截图、违规巡检、评论分析和视频号商品）不在公开源码中。

## 在另一台电脑上构建

使用 Windows 10 或 11 x64，安装 .NET Framework 4.8、Edge WebView2 Runtime、Node.js 24 和 pnpm。离线界面测试还需要默认路径下的 Edge 或 Chrome。开发验证使用 pnpm 11.25.0。

解压到独立目录，建议使用较短的路径，例如 `C:\Dev\ZzOpen`。在含有 package.json 的目录打开 PowerShell，依次执行以下命令。

```powershell
pnpm.cmd install --frozen-lockfile --ignore-scripts
pnpm.cmd run check
.\native-webview2\build.ps1 -Shell -Test
.\native-webview2\build.ps1 -Shell
.\release\Zz\Zz.exe
```

初次安装依赖和下载 WebView2 SDK 需要网络。构建脚本从 NuGet 获取 1.0.4370.26，校验摘要与原生库签名，缓存到 `.test-runs/webview2-sdk/sdk.zip`。测试使用本地模拟页，界面截图在「验收」目录。运行时保留整个 `release\Zz` 文件夹。

如需生成当前 Windows 用户的安装程序，先安装 NSIS 3，再执行以下命令。编译器在其他位置时可加 `-Compiler` 指定 makensis.exe 的完整路径。

```powershell
.\packaging\build.ps1 -Source .\release\Zz -Output .\release\setup -Version 0.7.22
```

输出文件为 `release\setup\ZzOpen-Setup-0.7.22-x64.exe`，未签名。脚本会拒绝覆盖同名文件。默认安装位置为 `%LOCALAPPDATA%\Programs\ZzOpen`。应用数据保存在 `%LOCALAPPDATA%\ZzOpen\Data\OpenWorkspace-v1`，卸载保留该目录。

## 首次使用

1. 打开工作组首页，创建账号环境或使用示例环境。同一账号的多个页面可放入同一环境，多个账号各用不同环境。各业务网站首次使用时自行登录。
2. 新建工作组并选择启动页。临时页面按需加入工作组。可编辑标签组名称、颜色、备注与顺序，用「复用上次」恢复上次的页面。
3. 在所选环境打开普通网页，按需要保存为工作组或工作区。每个账号环境有独立的浏览器用户目录。
4. 在「工具 → 我的插件」可新建或导入 `.boleplugin`。示例 [页面标题插件](examples/page-title.boleplugin) 展示了受限的网页读取权限。源码中的 `plugins/` 是内置演示模块。

## 本机运行范围

无需员工登录。公开版不包含云仓库、员工更新、业务账号、登录状态或客户数据。设置保存在本机，页面工具需要用户自行登录目标网站。独立构建使用通用账号名和 Zz 图形标识。

插件只能通过声明的网页权限访问当前网页，不能直接读取文件、Cookie 或浏览器调试端口。详见 [SCOPE.md](SCOPE.md)。
