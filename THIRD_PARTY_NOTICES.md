# 第三方许可与改动

分组模型、渲染层交互及部分测试源于 [Azure12355/orca-bot-groups](https://github.com/Azure12355/orca-bot-groups/tree/93fc5b6c49366ed4a9d867d3cc70aff526b2d990)，固定使用提交 `93fc5b6c49366ed4a9d867d3cc70aff526b2d990` 的 MIT 版本。

Copyright (c) 2026 Weilanx。原许可全文保存在 [LICENSE](LICENSE) 中，构建时也会写入界面脚本开头。

本项目重新实现 Windows 启动器和进程通信，增加了置顶、按设备分组和布局备份，修改了分类管理、拖放、隐藏与恢复、离线排序、头像边框和兼容检查。上游其他提交的授权需按各自文件核对。

## Orca 预设头像

README 头图和示例截图使用了 [Orca 的 Bot 预设头像](https://github.com/stablyai/orca/tree/b425117e29095cd3fb13772dc1e19c3e37f32526/src/shared/bot-mascots)（A1、G1、I1、J1、K2、M1、O1、Q1、R3）。头图为排版调整了 SVG 标识符和显示尺寸，群聊采用成员头像拼图。示例中的名称、设备和对话均为虚构。

Copyright (c) 2026 Lovecast Inc.

头像适用 [Orca 的 MIT 许可](https://github.com/stablyai/orca/blob/b425117e29095cd3fb13772dc1e19c3e37f32526/LICENSE)。除版权行外，条款与随附的 [MIT 许可全文](LICENSE) 相同。本项目由社区独立维护。

## 运行环境

Orca 需单独安装，压缩包不含官方客户端或用户资料。文件名包含 `-with-node-` 的包附带 [Node.js](https://nodejs.org/) 及其原始许可，见 `runtime/LICENSE`。其余包不附带 Node.js。
