# Orca Bot Groups for Windows

把常用的 Bot 和群聊置顶，在同一个 Bots 左栏里切换「按分类」和「按设备」。分类、顺序和隐藏状态保存在本机，原来的对话仍在 Orca 里打开。

**Windows 社区扩展 · 测试版**　已在 Orca 1.4.313 测试。需要先安装 Orca。扩展通过配套入口启动官方客户端，不替换官方程序或更新器。

| 按分类 | 按设备 |
| :---: | :---: |
| <img src="docs/category.png" width="330" alt="Bots 顶部显示两个置顶项，下方按自定义分类排列"> | <img src="docs/device.png" width="330" alt="同一批置顶项，下方按设备名排列"> |

*图中使用虚构的 Bot、群聊和设备名，分组控件由当前版本渲染。首次使用从「未分组」开始。*

## 快速开始

1. 在仓库的 [Releases](https://github.com/kkfor30/orca-bot-groups-windows/releases) 或本地构建的 `release` 目录里选包。**Windows x64 用户优先选择名称以 `portable-with-node-x64.zip` 结尾的文件**。这是独立版，已包含 Node.js，无需在 Orca 里安装插件。
2. 将整个 ZIP 解压到自己有写入权限的文件夹。请保留目录结构。预览版的启动器未签名，可按[校验步骤](docs/guide.md#核对下载文件)核对下载文件。
3. [先用独立资料试用](#用独立资料试用)，或保存任务、从托盘完全退出 Orca，再双击解压目录中的 `OrcaGroups.exe`。**直接双击会使用日常 Orca 资料。**
4. 等待 Bots 列表出现，点「＋」建立分类。把鼠标移到条目上，点图钉置顶，拖动六点手柄换组。

每次需要分组时，都从配套入口打开。可为它创建桌面快捷方式。从官方入口直接启动时使用原生列表。扩展不会接管已运行的 Orca。

## 选哪个包

| 文件名后缀 | 启动入口 | 适用场景 |
| --- | --- | --- |
| `portable-with-node-x64.zip` | `OrcaGroups.exe` | Windows x64，解压即可用 |
| `portable.zip` | `OrcaGroups.exe` | 已有 Windows Node.js 22 或更高版本 |
| `plugin-preview-with-node-x64.zip` | `OrcaGroupsPlugin.exe` | Windows x64，需要在 Orca 中开关分组、查看状态 |
| `plugin-preview.zip` | `OrcaGroupsPlugin.exe` | 需要插件开关，已安装 Node.js 22 或更高版本 |
| `source.zip` | 自行编译 | 审阅源码、运行测试或参与开发 |

插件版需要从配套入口启动，再在同一个 Orca 窗口中进入「设置 → 插件 → 添加插件 → 从文件夹」，选解压目录中的 `plugin` 并启用。插件使用当前用户权限运行。插件和启动器要来自同一版本。仅安装插件无法接入正在运行的客户端。一次只选择一种入口。

## 用独立资料试用

从开始菜单打开 PowerShell，切换到解压目录后运行下面的脚本。它会自动选择包内的启动器。

```powershell
.\Try-Isolated.ps1
```

第一次会在解压目录下创建 `isolated-data`，后续运行脚本会复用这份测试资料。确认测试窗口里没有日常项目和会话，再添加示例 Bot 试用。若看到日常数据，请退出测试窗口并核对启动入口。不要把测试资料连同程序目录一起分享。

脚本单独指定 Orca、Codex 和 Claude 的资料路径。测试实例仍使用本机安装的 Orca 和当前 Windows 用户权限。不要在其中登录工作账号、导入日常凭据或执行官方更新。非默认安装路径及脚本运行说明见[使用指南](docs/guide.md)。

## 整理左栏

- **置顶**　Bot 和群聊共用「已置顶」区，原组不重复显示。按分类查看时可拖动置顶项排序。取消置顶后回到所属分类。
- **分类**　拖动分类标题改变顺序。管理面板支持搜索、改名、改颜色、批量移动、隐藏与撤销。删除分类时，成员回到「未分组」。
- **设备**　按 Orca 提供的设备标识归类，切换视图保留自定义分类。设备分组只影响显示，任务和文件留在原设备。
- **备份**　在「管理分类 → 备份」导出或导入布局。备份包括分类、颜色、条目标识、顺序、置顶、折叠和隐藏状态。请自行保管。不同设备不自动同步。

<details>
<summary>查看管理分类面板</summary>

![按设备排序的管理面板，行末可置顶和隐藏](docs/manager.png)

</details>

## 权限、升级和卸载

启动器通过 Windows 匿名管道使用 Chromium 开发者工具协议（CDP），在本次启动的工作台窗口中运行分组脚本。它能读取和操作界面，不新增 TCP 调试监听。停用插件会撤下界面，完全退出 Orca 后管道关闭。

每个窗口加载时检查列表结构和显示结果。遇到无法识别的布局，会暂停分组并保留原界面。官方更新后仍可能需要适配，建议更新前导出备份。启动器和控制器若同时意外结束，Orca 也可能退出。详见[权限与故障恢复](SECURITY.md)。

卸载时如使用插件版，先停用并移除插件。保存任务并完全退出 Orca，再删除解压目录和自行建立的快捷方式。日常 Orca 资料中的分类和会话会保留。独立试用的 `isolated-data` 随解压目录一起删除，若要保留请先移出。

[常见问题与升级步骤](docs/guide.md) · [版本记录](CHANGELOG.md) · [参与开发](CONTRIBUTING.md)

## 许可和来源

基于 [Weilanx 的 orca-bot-groups 指定提交](https://github.com/Azure12355/orca-bot-groups/tree/93fc5b6c49366ed4a9d867d3cc70aff526b2d990) 的 MIT 代码。Windows 启动器和进程通信由本项目实现。保留原作者版权声明。参见 [MIT 许可](LICENSE) 和 [第三方声明](THIRD_PARTY_NOTICES.md)。
