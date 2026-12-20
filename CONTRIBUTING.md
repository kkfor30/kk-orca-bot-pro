# 参与开发

需要 Windows、Node.js 22+ 和系统自带的 .NET Framework C# 编译器，没有 npm 依赖。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\build-windows.ps1
node --test
```

产物在 `release`。测试只使用临时目录和模拟的 Orca，不会动真实快捷方式。想看真实效果，运行 `Try-Isolated.ps1`，它使用独立资料。不要直接运行 `launch.cjs`。

| 位置 | 内容 |
| --- | --- |
| `src/folders.js` `src/model.js` | 在 Orca 文件夹和本工具的布局之间转换，纯函数 |
| `src/renderer.js` `src/manager.js` | 左栏按钮和管理面板 |
| `src/compatibility.js` | 识别 Orca 的左栏结构 |
| `src/StartOrca.cs` `launch.cjs` `src/sidebar.cjs` | 启动 Orca、建立管道、注入界面 |
| `src/updates.cjs` `installer/` | 更新和安装 |

更新包的文件清单在 `src/updates.cjs`。已安装的旧版会按同一份清单校验，增删文件会让它们无法更新。

## 提交改动

从 `main` 建分支，在 Pull Request 里写明现象、做法和验证结果。改动界面时附上演示数据的截图，并写明 Windows 和 Orca 版本。改动左栏识别条件时，确认识别失败会保留原列表。不要提交真实会话、设备名、令牌或用户资料。

请遵守[社区约定](CODE_OF_CONDUCT.md)，安全问题走[私密报告](SECURITY.md#私密报告)。

## 发布

标签用 `v<版本>`。把同一次构建的 ZIP、`kk-orca-bot-pro-<版本>-update.json.gz` 和各自的 `.sha256` 一起上传，缺少更新包时旧版不会提示更新。带运行时的 ZIP 用 `-WithRuntime` 构建，PATH 最前面须是 Node.js 官方发行包的目录，里面有 `node.exe` 和 `LICENSE`。
