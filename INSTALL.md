# 给 Agent 的安装说明

为当前 Windows 用户安装侧栏分组，设置原有 Orca 图标。**保留正在运行的 Orca，由用户自己重启。**

1. 确认系统是 Windows x64，且存在 `%LOCALAPPDATA%\Programs\orca\Orca.exe`。如果找不到，请先核实[安装路径](docs/guide.md#第一次启动)，不要改动快捷方式。
2. 下载 [README 推荐的完整 ZIP 和校验文件](README.md#方式一-下载-zip)。文件名以 `-portable-with-node-x64.zip` 和 `.zip.sha256` 结尾，可能是[测试版](https://github.com/kkfor30/kk-orca-bot-sidebar/releases)。[核对 SHA-256](docs/guide.md#核对下载文件)，不一致就停止。
3. 完整解压到新目录，进入含 `OrcaGroups.exe` 的文件夹。在 PowerShell 运行包内安装命令，无需另装 Node.js、Git 或 Orca 插件。

```powershell
.\runtime\node.exe .\installer\zip.cjs install
```

安装器会备份并设置标准快捷方式，保留自定义入口。若文件被占用，请用户保存任务并完全退出 Orca 后再试。

**安装后**检查命令退出码，核对桌面、开始菜单和任务栏快捷方式。告诉用户安装版本，以及哪些图标已指向 `%LOCALAPPDATA%\kk-orca-bot-sidebar\app\OrcaGroups.exe`。若没有可用图标，请说明原因。

提示用户从系统托盘完全退出 Orca，再点已确认的图标。左侧 Bots 下出现「按分类」「按设备」即生效。

[恢复原图标](docs/guide.md#zip-设置和恢复原图标) · [看不到分组](docs/guide.md#看不到分组时)
