# 参与开发

使用 Windows、Node.js 22 或更新版本和本机的 .NET Framework C# 编译器。按下方命令构建和测试。不需要下载 npm 依赖。

发布时将同一次构建的 `kk-orca-bot-sidebar-<版本>-update.json.gz` 及其 `.sha256` 与 ZIP 一起上传到 GitHub Release，标签使用 `v<版本>`。没有可校验的专用更新包时，旧客户端不会提示。更新包格式 1 的文件清单在 `src/updates.cjs`，由独立版、npx 和更新构建共用。修改清单时要考虑初装启动器的兼容性。

## 构建与验证

```powershell
node build.cjs
node --test
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\build-windows.ps1
```

构建产物写入 `release`。在已有 Orca 的 Windows 上，可以用 `.\OrcaGroups.exe --check` 及 `.\OrcaGroupsPlugin.exe --check` 做依赖和匿名管道自检，使用 `Start-Process -Wait -PassThru` 检查退出码是否为 0。自检不启动 Orca。真实试用请运行 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Try-Isolated.ps1`，若要验证插件开关可加 `-Plugin`。请勿直接运行 `launch.cjs`。

需要附带运行时时，用来自 Node.js 官方 Windows 发行包且经过校验的 `node.exe` 和同目录 `LICENSE`，将其目录放在本次 PowerShell 进程 PATH 的最前面，给上面的构建命令加 `-WithRuntime`。脚本会按该运行时架构命名压缩包，并为每个包生成 SHA-256 校验文件。

## 提交改动

GitHub 的 npx 入口是 `installer/cli.cjs`，项目保留 `private: true`，无需发布到 npm。可用 `node installer/cli.cjs install --dry-run` 预览。安装器测试在临时目录创建空的模拟客户端和真实 Windows 快捷方式，只对临时目录执行安装、升级、卸载和回滚。快捷方式由 `installer/Shortcuts.cs` 调用 Windows 的 Unicode 接口处理。新增启动器依赖时同步更新 `installer/build.cjs` 与 `build-windows.ps1` 的文件列表。

请从 main 创建工作分支，提交 Pull Request 时附上复现方式和验证结果。分组与排序逻辑位于 `src/model.js`，界面位于 `src/renderer.js` 和 `src/manager.js`，启动与插件控制逻辑在 `src/StartOrca.cs`、`launch.cjs` 和 `plugin/`。修改原生界面识别条件时，同时检查不兼容时是否能恢复原界面。

提交包含界面调整时，请使用测试资料验证新建、折叠、跨组拖动、改名、重开恢复、搜索和不兼容时退回原界面。附上 Windows、Node.js、Orca 版本并说明有无使用其他左栏工具。请勿提供真实会话、设备名、令牌或用户数据目录。

请遵守[社区约定](CODE_OF_CONDUCT.md)，安全问题按[私密报告流程](SECURITY.md)处理。
