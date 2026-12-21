<p align="center">
  <img src="assets/readme/hero.svg" width="100%" alt="kk OrcaBot Pro，给 Windows 版 Orca 的 Bots 左栏补上置顶、隐藏和按设备查看。">
</p>

<p align="center">
  <a href="https://github.com/kkfor30/kk-orca-bot-pro/releases/download/v1.0.0-beta.6/kk-orca-bot-pro-windows-1.0.0-beta.6-with-node-x64.zip"><strong>下载 x64 ZIP</strong></a> &nbsp;·&nbsp; <a href="#安装">安装</a> &nbsp;·&nbsp; <a href="docs/guide.md">使用指南</a> &nbsp;·&nbsp; <a href="CHANGELOG.md">版本记录</a>
</p>

Windows 版 [Orca](https://orca.dev/) 1.4.315 起自带 Bot 文件夹。**kk OrcaBot Pro** 在它上面补了四件事：

- **置顶**：把常用的 Bot 和群聊收进排在最前的「置顶」文件夹。
- **隐藏**：暂时不用的从左栏消失，随时能放回原来的位置。
- **按设备**：连着几台电脑时，按电脑查看，原来的文件夹不受影响。
- **管理面板**：搜索、多选，一次移动或隐藏一批，还能备份布局。

<p align="center">
  <img src="docs/folder.png" width="366" align="top" alt="按文件夹显示。置顶文件夹在最上面，已隐藏的条目不再出现，「管理」旁显示隐藏了几个。">
  &nbsp;
  <img src="docs/device.png" width="366" align="top" alt="按设备显示。置顶仍在最上面，其余按 desk、lab、studio 三台电脑排列。">
</p>

<p align="center">
  <img src="docs/manager.png" width="100%" alt="管理面板。左侧是文件夹和已隐藏的条目，右侧已勾选三项，可以一起移动或隐藏。">
</p>

<p align="center"><sub>截图使用 Orca 预设头像和虚构数据。</sub></p>

## 安装

需要 Windows 和 Orca 1.4.315 或更新版本。沿用原来的账号、Bot 和会话。

1. [下载 ZIP](https://github.com/kkfor30/kk-orca-bot-pro/releases/download/v1.0.0-beta.6/kk-orca-bot-pro-windows-1.0.0-beta.6-with-node-x64.zip)（[SHA-256](https://github.com/kkfor30/kk-orca-bot-pro/releases/download/v1.0.0-beta.6/kk-orca-bot-pro-windows-1.0.0-beta.6-with-node-x64.zip.sha256)），完整解压。
2. 保存任务，从系统托盘完全退出 Orca，双击 **`OrcaGroups.exe`**。
3. 询问「以后点原来的 Orca 图标，也要显示左栏工具吗？」时选 **「是」**。以后照常点原图标。

Bots 上方出现 **「按文件夹」「按设备」** 就生效了。

<details>
<summary>用 npx 安装，或让 Agent 安装</summary>

已有 Node.js 22+ 和 Git 时，在 PowerShell 运行下面的命令，再完全退出并重开 Orca。

```powershell
npx.cmd --yes github:kkfor30/kk-orca-bot-pro install
```

也可以把下面这段话发给 Codex、Claude Code 等能操作电脑的 Agent。

```text
帮我检查本机环境，没问题就安装 Orca 左栏工具。
https://github.com/kkfor30/kk-orca-bot-pro/blob/main/INSTALL.md
```

</details>

**更新**：有新版时左栏会提示，点「更新」，再重启 Orca。从旧名 kk-orca-bot-sidebar 升级，需要[手动装一次](docs/guide.md#更新)。
**卸载**：完全退出 Orca，双击解压目录里的 `Restore-Shortcuts.cmd`，图标会还原，文件夹保留。

更多做法见[使用指南](docs/guide.md)：[便携使用](docs/guide.md#zip) · [独立资料试用](docs/guide.md#用独立资料试用) · [备份和换机](docs/guide.md#备份和换机) · [看不到左栏工具](docs/guide.md#看不到左栏工具时)

## 使用前请了解

- 这是社区工具，不是 Orca 官方功能。已在 **Windows 11 x64 · Orca 1.4.315** 上测试，Windows 10 尚未实机验证。
- 启动器通过私有管道打开官方 Orca，能读取和操作 Orca 窗口。它不修改安装文件，不开放网络端口，也不上传会话。[权限与安全](SECURITY.md)
- 启动器没有签名，Windows 11 的「智能应用控制」可能会拦截。
- Orca 更新后由安装程序打开的那一次不带本工具，完全退出再从图标打开即可。左栏结构变化、无法识别时，本工具会自动暂停，保留原列表。

## 致谢

基于 Weilanx 的 [orca-bot-groups](https://github.com/Azure12355/orca-bot-groups/tree/93fc5b6c49366ed4a9d867d3cc70aff526b2d990) 开发，示例头像来自 [Orca](https://github.com/stablyai/orca/tree/b425117e29095cd3fb13772dc1e19c3e37f32526/src/shared/bot-mascots)。

[MIT 许可](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md) · [参与开发](CONTRIBUTING.md) · [反馈问题](https://github.com/kkfor30/kk-orca-bot-pro/issues/new/choose)
