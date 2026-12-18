# 第三方许可与改动

分组模型、渲染层交互及部分测试源于 [Azure12355/orca-bot-groups](https://github.com/Azure12355/orca-bot-groups/tree/93fc5b6c49366ed4a9d867d3cc70aff526b2d990)，固定使用提交 `93fc5b6c49366ed4a9d867d3cc70aff526b2d990` 的 MIT 版本。

Copyright (c) 2026 Weilanx。原许可全文保存在 [LICENSE](LICENSE) 中，构建时也会写入界面脚本开头。

本项目重新实现 Windows 启动器和进程通信，增加了置顶、按设备分组和布局备份，修改了分类管理、拖放、隐藏与恢复、离线排序、头像边框和兼容检查。上游其他提交的授权需按各自文件核对。

Orca 是独立安装的第三方程序，压缩包不包含 Orca、官方图标或用户资料。文件名包含 `-with-node-` 的包附带 [Node.js](https://nodejs.org/) 及其原始许可，见 `runtime/LICENSE`。其余包不附带 Node.js。
