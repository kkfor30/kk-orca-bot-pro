# 给 Agent 的安装说明

为当前 Windows 用户安装本工具，并设置原有的 Orca 图标。**不要关闭正在运行的 Orca，由用户自己重启。**

1. 确认系统是 Windows x64，且 `%LOCALAPPDATA%\Programs\orca\Orca.exe` 为 1.4.315 或更新版本。找不到时先核实[安装位置](docs/guide.md#orca-不在默认位置)，不要改动快捷方式。
2. 从 [README](README.md#安装) 下载 ZIP 和同名的 `.zip.sha256`，[核对 SHA-256](docs/guide.md#核对下载文件)，不一致就停止。
3. 完整解压到新目录，在其中运行下面的命令。无需另装 Node.js、Git 或 Orca 插件。

```powershell
.\runtime\node.exe .\installer\zip.cjs install
```

提示文件被占用时，请用户保存任务、完全退出 Orca 后再试。

装好后检查退出码，告诉用户安装的版本，以及哪些图标已指向 `%LOCALAPPDATA%\kk-orca-bot-sidebar\app\OrcaGroups.exe`。没有可用图标时说明原因。

最后提示用户从系统托盘完全退出 Orca，再点图标打开。左侧 Bots 上方出现「按文件夹」「按设备」即生效。

[恢复原图标](docs/guide.md#zip) · [看不到左栏工具](docs/guide.md#看不到左栏工具时)
