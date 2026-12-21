# 使用指南

## 左栏

本工具用的就是 Orca 自带的 Bot 文件夹。改名、换图标或颜色、排序、删除，请右键左栏的文件夹。下面是本工具补上的部分。

- **置顶**。悬停时点头像左上角的图钉，条目会移进「📌 置顶」文件夹，新置顶的排在最前。再点一下回到原来的位置。未分组条目也会排在「置顶」下方。Orca 选了自动排序时，「置顶」里也按自动排序。
- **隐藏**。悬停时点右侧的隐藏图标，条目会从左栏消失，约 6 秒内可直接点「撤销」。「管理」旁的数字是隐藏了几个，点它可以查看和恢复，放回原来的位置。隐藏的条目有未读时数字上有圆点，等你处理时下面会出现提示。隐藏不会停止任务和通知，Orca 的搜索仍能找到。
- **按设备**。按 Bot 和群聊所在的电脑显示，同名设备会加编号。原来的文件夹会保留，切回「按文件夹」、退出或停用本工具时自动还原。期间的置顶和隐藏也会保留。
- **管理**。可搜索名称或设备，勾选多项后一起移动、隐藏或恢复，也能新建文件夹并直接移入。改动可点「撤销」或按 Ctrl + Z。面板里的排序不影响左栏。

「置顶」和「🙈 已隐藏」是普通的 Orca 文件夹，用 Orca 自带的多选和「移动到文件夹」放进去，效果一样。本工具运行时左栏不显示「已隐藏」，停用或不启动时，它会收起排在最后，条目不会丢。

v1.0.0-beta.1 及更早版本的分类存在本工具自己的记录里。升级后左栏会提示「原来的分组可以转成 Orca 文件夹」，点「转换」即可，原记录保留不动。

## 备份和换机

在「管理 → 备份」导出 JSON，再到新电脑的同一菜单导入。文件只含文件夹、顺序、置顶和隐藏设置，不含 Bot 名称和会话。

导入前会显示匹配数量。换机后，只有唯一对应的条目才会自动匹配，其余保留在记录里。导入会替换当前布局，可撤销。布局只存在本机，不会自动同步。

## 安装与恢复

### ZIP

从托盘完全退出 Orca，解压后双击 `OrcaGroups.exe`，按提示选择。

| 选择 | 以后从哪里启动 |
| --- | --- |
| 是 | 安装到 `%LOCALAPPDATA%\kk-orca-bot-sidebar\app`，以后照常点桌面、开始菜单或任务栏的 Orca 图标。之后可删除解压目录。 |
| 否 | 保留原图标，每次从解压目录的 `OrcaGroups.exe` 启动。 |
| 取消 | 本次不启动，下次再问。 |

想改选择，双击 `Setup-Shortcuts.cmd`。想还原图标并卸载，完全退出 Orca 后双击 `Restore-Shortcuts.cmd`。解压目录已删除时，重新下载解压即可。

### npx

需要 Node.js 22+ 和 Git。

```powershell
# 安装。加 --dry-run 只预览，不改动
npx.cmd --yes github:kkfor30/kk-orca-bot-pro install

# 查看状态、更新、卸载
npx.cmd --yes github:kkfor30/kk-orca-bot-pro status
npx.cmd --yes github:kkfor30/kk-orca-bot-pro update
npx.cmd --yes github:kkfor30/kk-orca-bot-pro uninstall
```

没装 Git 时，把 `github:kkfor30/kk-orca-bot-pro` 换成 `https://codeload.github.com/kkfor30/kk-orca-bot-pro/tar.gz/refs/heads/main`。安装时会用 Windows 自带的 .NET Framework 编译启动器，缺少该组件请改用 ZIP。

### 哪些图标会改

只改当前用户指向默认安装位置、且不带参数的标准 Orca 快捷方式。改之前会备份，卸载时按原文件还原。自定义快捷方式和你后来改过的入口都会保留。没有可用入口时，会在桌面新建 `Orca Sidebar.lnk`。

任务栏只处理已固定的图标。如果点开仍是原来的左栏，取消固定后，从桌面图标重新固定。

ZIP 和 npx 共用安装记录 `%LOCALAPPDATA%\kk-orca-bot-sidebar\install.json`，卸载前请保留。卸载不影响 Orca、账号、会话和文件夹。

### Orca 不在默认位置

默认使用 `%LOCALAPPDATA%\Programs\orca\Orca.exe`。装在别处时，在解压目录打开 PowerShell，改成自己的路径再启动。

```powershell
$env:ORCA_GROUPS_EXE = 'D:\Apps\Orca\Orca.exe'
.\OrcaGroups.exe
```

### 用独立资料试用

不想动日常账号和会话时，先从托盘完全退出 Orca，再在解压目录运行下面的命令。测试资料存在 `isolated-data`，可重复使用。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Try-Isolated.ps1
```

## 更新

启动后会查询一次 GitHub Releases，之后每 12 小时查一次。有新版时左栏会提示，点 **更新** 才下载，重启 Orca 后生效。测试版能收到后续测试版和正式版，正式版只收正式版。

项目原名 kk-orca-bot-sidebar，从 1.0.0-beta.5 起改名。v1.0.0-beta.1 及更早版本收不到改名后的更新，请完全退出 Orca，下载新版 ZIP，完整解压后双击 `OrcaGroups.exe` 选「是」，或运行一次上面的 npx 安装命令。原来的布局会保留，安装目录仍用旧名。

新版保存在启动器旁的 `.sidebar-updates`。新版损坏或自检失败时，会自动改用上一份可用版本。想手动回退，完全退出 Orca 后，把对应的 `v版本号` 文件夹移走。

不想联网检查，在 PowerShell 里设置 `$env:KK_SIDEBAR_NO_UPDATE='1'` 后再启动。这样也不会使用已下载的新版。

## 核对下载文件

把 ZIP 和同名的 `.zip.sha256` 下载到同一目录，改好文件名后运行。

```powershell
$file = 'kk-orca-bot-pro-windows-1.0.0-beta.6-with-node-x64.zip'
$expected = ((Get-Content -LiteralPath "$file.sha256" -Raw) -split '\s+')[0]
if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $expected) { throw 'SHA-256 mismatch' }
'OK'
```

## 看不到左栏工具时

Bots 上方没有「按文件夹」「按设备」时，按下表检查。

| 现象 | 处理 |
| --- | --- |
| 启动后还是原来的左栏 | 等 Bot 列表加载完，并清空搜索。仍没有时，从托盘完全退出，再点已设置的图标。 |
| Orca 自动更新、开机启动或点链接打开后没有 | 这些方式会绕过本工具。完全退出后从图标重新打开。 |
| 提示需要 Orca 1.4.315 | 更新 Orca。旧版没有自带的 Bot 文件夹。 |
| 更新 Orca 后消失 | 左栏结构可能有变，本工具已暂停，原列表不受影响。请看启动器目录里的 `last-start.log`，并[反馈问题](https://github.com/kkfor30/kk-orca-bot-pro/issues/new/choose)。 |
| 显示「远程设备」，没有名字 | 启动后会多次查询名称，请稍等。一直没有时，确认该设备已在 Orca 里连接。 |
| Windows 11「智能应用控制」拦截 | 启动器没有签名，系统也不支持单独放行。请继续从官方入口使用 Orca。 |

反馈时只提供版本、步骤和脱敏后的状态。不要附上完整日志、布局备份、会话或凭据。
