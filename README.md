<p align="center">
  <img src="assets/readme/hero.svg" width="100%" alt="kk-orca-bot-sidebar，为 Windows 版 Orca 的 Bot 和群聊添加分组和置顶。常用的置顶，其余的分组。">
</p>

<p align="center">
  <a href="https://github.com/kkfor30/kk-orca-bot-sidebar/releases/download/v1.0.0-beta.1/orca-bot-groups-windows-1.0.0-beta.1-portable-with-node-x64.zip"><strong>下载 x64 ZIP</strong></a> &nbsp;·&nbsp; <a href="#快速开始">安装步骤</a> &nbsp;·&nbsp; <a href="#方式二-用-npx-安装">npx 安装</a> &nbsp;·&nbsp; <a href="#方式三-让-agent-安装">让 Agent 安装</a>
</p>

**kk-orca-bot-sidebar** 给 Windows 版 [Orca](https://orca.dev/) 的左栏加上了分组和置顶。

把「选题会」和负责校对、配图的 Bot 放进「每周专栏」，再把群聊置顶。收起专栏或切到「按设备」，群聊都留在最上面。

<p align="center">
  <a href="docs/category.png"><img src="assets/readme/view-category.png" width="366" align="top" alt="按项目分。项目协作组里有项目讨论组和交付检查 Bot，需求梳理和选题会已置顶。"></a>
  &nbsp;
  <a href="docs/device.png"><img src="assets/readme/view-device.png" width="366" align="top" alt="按设备找。同样两个入口保持置顶，下方按照 desk、lab、studio 三台电脑排列。"></a>
</p>

<p align="center"><sub>点击查看侧栏原图。截图使用 Orca 预设头像和示例数据。</sub></p>

## 批量整理 Bot 和群聊

打开「管理分类」，按名称或设备搜索，勾选多项就能一起换组或隐藏。右上角的「备份」可导出或恢复整套布局。

<p align="center">
  <a href="docs/manager.png"><img src="docs/manager.png" width="100%" alt="管理分类面板按设备排列，左侧是分类和已隐藏的条目，右侧可换组、置顶或隐藏，右上角可备份布局。"></a>
</p>

<p align="center"><sub><a href="docs/manager.png">放大查看面板</a> · 面板排序不会改变左栏顺序。</sub></p>

## 快速开始

先装好 [Windows 版 Orca](https://orca.dev/)。下面三种方式任选一种，安装的都是**独立版**，沿用原来的账号、Bot 和会话。[与插件版有什么区别？](#独立版和插件版怎么选)

### 方式一 下载 ZIP

1. [下载 Windows x64 完整包](https://github.com/kkfor30/kk-orca-bot-sidebar/releases/download/v1.0.0-beta.1/orca-bot-groups-windows-1.0.0-beta.1-portable-with-node-x64.zip)，完整解压。无需另装 Node.js 或插件。
2. 保存任务，从系统托盘完全退出 Orca，双击解压目录里的 **`OrcaGroups.exe`**。
3. 看到「以后点原来的 Orca 图标，也要显示分组吗？」选 **「是」**。Orca 会自动打开，以后照常点原图标。

选「否」可用便携模式，每次从解压目录启动。[还原图标](docs/guide.md#zip-设置和恢复原图标) · [SHA-256](https://github.com/kkfor30/kk-orca-bot-sidebar/releases/download/v1.0.0-beta.1/orca-bot-groups-windows-1.0.0-beta.1-portable-with-node-x64.zip.sha256) · [校验方法](docs/guide.md#核对下载文件)

### 方式二 用 npx 安装

如果已装好 Node.js 22+ 和 Git，在 PowerShell 运行以下命令。

```powershell
npx.cmd --yes github:kkfor30/kk-orca-bot-sidebar install
```

安装后从托盘完全退出 Orca，再点命令提示已设置的图标。[无 Git 安装、更新和卸载](docs/guide.md#命令行安装与卸载)

### 方式三 让 Agent 安装

把下面这段话发给能操作你电脑的 Agent，例如 Codex 或 Claude Code。

```text
帮我检查本机环境，没问题就安装 Orca 侧栏分组。
https://github.com/kkfor30/kk-orca-bot-sidebar/blob/main/INSTALL.md
```

装好后，从托盘完全退出 Orca，再点原图标。左侧 Bots 下出现 **「按分类」「按设备」** 就生效了。[查看安装说明](INSTALL.md)

### 以后怎么更新

独立版会自动检查更新。点 **「更新」** 才下载，下次完全退出并重开 Orca 后生效。[旧版升级和回退](docs/guide.md#侧栏更新)

### 用独立资料试用

<details>
<summary>不加载日常账号和会话，先用测试资料体验分组</summary>

从开始菜单打开 PowerShell，进入解压目录，运行下面的命令。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Try-Isolated.ps1
```

脚本会在解压目录创建并复用 `isolated-data`。确认窗口里没有日常项目和会话，再添加测试 Bot。试用窗口仍共享官方程序和 Windows 用户权限，请勿在其中导入日常凭据或更新客户端。

</details>

### 独立版和插件版怎么选

两版都有分组、置顶和设备视图，都通过启动器打开已有的 Orca。

- **独立版（推荐）** 可沿用原图标，自动检查更新，点击后才下载。
- **插件预览版** 可在 Orca 设置中开关分组，异常时状态栏会提示原因。需要另装插件，每次从 `OrcaGroupsPlugin.exe` 启动，手动更新插件和启动器。

<details>
<summary>下载精简包、插件版或源码</summary>

| 版本 | Windows x64，内含 Node.js | 已有 Node.js 22+ |
| --- | --- | --- |
| 独立版 | [下载 ZIP](https://github.com/kkfor30/kk-orca-bot-sidebar/releases/download/v1.0.0-beta.1/orca-bot-groups-windows-1.0.0-beta.1-portable-with-node-x64.zip) | [下载精简包](https://github.com/kkfor30/kk-orca-bot-sidebar/releases/download/v1.0.0-beta.1/orca-bot-groups-windows-1.0.0-beta.1-portable.zip) |
| 插件版 | [下载 ZIP](https://github.com/kkfor30/kk-orca-bot-sidebar/releases/download/v1.0.0-beta.1/orca-bot-groups-windows-1.0.0-beta.1-plugin-preview-with-node-x64.zip) | [下载精简包](https://github.com/kkfor30/kk-orca-bot-sidebar/releases/download/v1.0.0-beta.1/orca-bot-groups-windows-1.0.0-beta.1-plugin-preview.zip) |

首次使用插件预览版时，从 `OrcaGroupsPlugin.exe` 启动，在「设置 → 插件 → 添加插件 → 从文件夹」中选择包内的 `plugin` 目录并启用。仅安装插件无法给已打开的窗口添加分组。

[下载测试版源码](https://github.com/kkfor30/kk-orca-bot-sidebar/releases/download/v1.0.0-beta.1/orca-bot-groups-windows-1.0.0-beta.1-source.zip) · [构建说明](CONTRIBUTING.md) · [全部版本与校验文件](https://github.com/kkfor30/kk-orca-bot-sidebar/releases)

</details>

## 整理侧栏

| 想做什么 | 在哪里操作 |
| --- | --- |
| 把常用群聊留在顶部 | 悬停后点图钉。置顶项只显示一次，再点一下会回到所属分类。 |
| 调整顺序 | 切回「按分类」，拖动分类标题或条目旁的手柄。置顶区可以单独排序。 |
| 找某台电脑上的 Bot | 点「按设备」。切回「按分类」时，手动排好的顺序会保留。 |
| 收起暂时不看的 Bot | 悬停后点右侧的隐藏图标，点错了可马上撤销。一次收起多个，在「管理分类」中多选。任务和通知会继续，成员可从「已隐藏」恢复。 |
| 换分类的颜色，加 emoji | 新建时或点分类的「…」选颜色。emoji 直接写进名称，可按 `Win + .` 输入。 |
| 换电脑或重装 | 在「管理分类 → 备份」导出布局，再到新电脑导入。布局保存在本机，不会自动同步。 |

## 兼容性与权限

启动器未签名。已在 **Windows 11 x64 · Orca 1.4.313** 上测试，Windows 10 22H2 尚未实机验证。Windows 11 的「智能应用控制」[可能拦截启动器](docs/guide.md#看不到分组时)。每次加载都会检查左栏结构和显示效果。识别失败时暂停分组，保留原生列表。官方升级前建议先导出布局。

启动器通过 Windows 匿名管道使用 Chromium 开发者工具协议（CDP），能读取和操作本次启动的窗口。它不修改官方安装文件，也不新增 TCP 调试监听。停用插件会移除分组界面，完全退出 Orca 后管道才会关闭。若启动器与控制器同时意外结束，Orca 也可能退出。

[使用指南](docs/guide.md) · [看不到分组](docs/guide.md#看不到分组时) · [升级与卸载](docs/guide.md#换机升级和卸载) · [权限与故障恢复](SECURITY.md) · [版本记录](CHANGELOG.md)

## 开源与致谢

基于 Weilanx 的 [orca-bot-groups](https://github.com/Azure12355/orca-bot-groups/tree/93fc5b6c49366ed4a9d867d3cc70aff526b2d990) 开发。本项目实现了 Windows 启动器和进程通信，增加了置顶、设备视图和布局备份。示例头像来自 [Orca 的 Bot 头像库](https://github.com/stablyai/orca/tree/b425117e29095cd3fb13772dc1e19c3e37f32526/src/shared/bot-mascots)。

[MIT 许可](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md) · [参与开发](CONTRIBUTING.md) · [反馈问题](https://github.com/kkfor30/kk-orca-bot-sidebar/issues/new/choose)
