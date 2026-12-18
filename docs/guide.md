# 使用指南

## 命令行安装与卸载

Windows 版 Orca 安装在默认位置时，可用 Node.js 22+ 和 Git 从 GitHub 直接安装。下面的命令按需选用。PowerShell 如果限制了 `npx.ps1`，可将开头的 `npx` 换成 `npx.cmd`。

```powershell
# 预览将接入哪些快捷方式，不改动 Orca 或快捷方式
npx --yes github:kkfor30/kk-orca-bot-sidebar install --dry-run

# 安装，或在官方更新重建快捷方式后重新接入
npx --yes github:kkfor30/kk-orca-bot-sidebar install

# 查看 npx 安装状态、版本和快捷方式目标
npx --yes github:kkfor30/kk-orca-bot-sidebar status

# 从仓库默认分支更新启动器和侧栏，保留现有入口
npx --yes github:kkfor30/kk-orca-bot-sidebar update

# 卸载并恢复仍由本工具管理的入口
npx --yes github:kkfor30/kk-orca-bot-sidebar uninstall
```

没装 Git 时，可以让 npx 直接读取 GitHub 的源码压缩包。把最后的 `install` 换成上面的其他命令也可以。

```powershell
npx --yes https://codeload.github.com/kkfor30/kk-orca-bot-sidebar/tar.gz/refs/heads/main install
```

安装后保存任务并从托盘完全退出 Orca，再从已接入的入口打开。更新和卸载前请先完全退出。安装器不会结束进程，也不会接入已打开的窗口。

- 只处理当前用户的普通 `Orca.lnk`。缺少桌面或开始菜单快捷方式时会补建。保留自定义目标和带启动参数的快捷方式。没有可用入口时会尝试创建桌面的 `Orca Sidebar.lnk`。
- 任务栏只处理已经固定的标准快捷方式。Windows 可能缓存固定项。如果仍打开原生列表，可取消固定，再从已接入的桌面快捷方式重新固定。
- 启动器位于 `%LOCALAPPDATA%\kk-orca-bot-sidebar\app`，日常启动需要系统 PATH 中的 Node.js 22+。`install.json` 保存原快捷方式及校验信息，请保留到卸载完成。更新和卸载会保留你后来修改过的快捷方式。
- 卸载会移除自动创建且未改动的快捷方式，按原文件还原接管的入口，保留账号、会话、分组布局和使用日志。ZIP 版和其他自定义启动器需单独管理。
- 安装或更新时，安装器使用 Windows 自带的 .NET Framework 编译器。若电脑缺少该组件、无法访问 GitHub 仓库，或 Orca 使用自定义安装位置，请用 [ZIP 版](../README.md#下载-zip)。

## 核对下载文件

先确认来源。下载同名 ZIP 和 `.zip.sha256` 到同一目录，打开 PowerShell，将下方的文件名改成实际下载的文件名。

```powershell
$file = 'orca-bot-groups-windows-0.5.0-beta.7-portable-with-node-x64.zip'
$expected = ((Get-Content -LiteralPath "$file.sha256" -Raw) -split '\s+')[0]
if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $expected) {
    throw 'SHA-256 mismatch'
}
'OK'
```

哈希一致表示文件与校验清单相符。Windows 启动器没有代码签名。对来源有疑问时可以[从源码构建](../CONTRIBUTING.md)。

## 第一次启动

先在 Windows 上安装 Orca。启动器默认寻找 `%LOCALAPPDATA%\Programs\orca\Orca.exe`。如果安装位置不同，在解压目录的 PowerShell 中运行以下命令，把路径换成自己的安装位置。

```powershell
$env:ORCA_GROUPS_EXE = 'D:\Apps\Orca\Orca.exe'
.\Try-Isolated.ps1
```

该路径设置只影响当前终端和它随后启动的程序。试用脚本把测试资料放在解压目录下的 `isolated-data`。如果 Windows 限制脚本运行，请按设备管理要求处理。双击 EXE 会使用日常资料。插件版还需要在测试窗口里添加解压目录中的 `plugin` 文件夹。

要使用已有 Bot 时，正常退出测试窗口和日常 Orca。确认托盘中也已退出。默认安装位置可直接使用对应的 EXE。非默认安装位置请在设置好路径的同一个 PowerShell 窗口运行 `.\OrcaGroups.exe` 或 `.\OrcaGroupsPlugin.exe`。

## 分类与置顶

- **分类**。在「按分类」视图拖动分类标题，或聚焦标题后按 Alt + ↑ / ↓。点「…」可改名、排序或删除。在管理面板可编辑颜色。未归类的成员显示在末尾。
- **成员**。按住头像左侧的六点手柄拖动。单击手柄可在管理面板定位条目。折叠标题旁的小圆点代表组内有未读或待处理提醒。
- **置顶**。图钉可在侧栏悬停时或管理面板行尾点击。新置顶项排在最前。置顶期间可在管理面板调整归属，取消置顶时会回到调整后的分类。置顶区为空时自动收起。
- **设备**。设备视图按名称排列。相同设备名会附加编号。分类内的手动顺序会保留，需要拖动请切回「按分类」。设备是否出现在列表中取决于 Orca 当前提供的可见成员。
- **管理面板**。按类别、名称或设备搜索。支持按分类、设备、名称、提醒优先和原生顺序查看。排序仅影响面板。勾选多项可批量移动、隐藏和恢复。面板内可点「撤销」或按 Ctrl + Z 回退上一步。
- **隐藏**。隐藏只改变分组视图，不会停止任务或通知。原生搜索期间暂停分组，可能搜到隐藏项。退出搜索后恢复。可在「管理分类 → 已隐藏」找回成员。

## 换机、升级和卸载

1. 从「管理分类 → 备份」导出 JSON。导入时先核对匹配数量。完整标识优先，换机后仅在两边的 UUID 都唯一时自动重新关联，未匹配条目保留。恢复备份会替换当前布局，可在同一面板中撤销。
2. 先退出 Orca，再把新版解压到新的目录。插件版请同时更新配套插件。使用同一份日常 Orca 资料时，启动器会继续使用已有布局。独立试用资料需单独保存。不同设备之间不会自动同步，同一份资料请避免在两个窗口同时编辑。
3. 停用插件版可以撤下分组。卸载插件版时先在 Orca 的已安装插件中移除插件。两种版本都要在完全退出后再删除解压目录。保留日常资料即可保留分类，原生会话和账号不受卸载影响。

## 看不到分组时

| 现象 | 先检查什么 |
| --- | --- |
| 双击后仍是原生列表 | 等待 Bot 加载，清空原生搜索，并检查是否已从托盘退出旧实例。更新、开机启动和链接唤起可能绕过配套入口。 |
| 只有插件状态，左栏没变化 | 确认使用 `OrcaGroupsPlugin.exe`，插件安装在同一份资料中且版本一致。 |
| 设备名称不全 | 设备名称由本机 Orca CLI 提供。读取失败时显示设备类型，配对别名变更后下次启动更新。 |
| 官方升级后分组暂停 | 检查「管理分类 → 备份」中的兼容信息。若面板不可见，查看解压目录中的 `last-start.log`。确认界面正常后再整理分类，保留旧布局。 |
| 应用内重启后没有窗口 | 等约 10 秒。若仍未恢复，从正确入口重新打开。不要强制结束运行中的启动器或控制器。 |

报告问题时请只提供版本、包名、最小复现步骤和脱敏的状态信息。不要附上完整日志、布局备份、真实对话或凭据。详见[权限与故障恢复](../SECURITY.md)。
