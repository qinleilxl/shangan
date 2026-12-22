**上岸手记 2.4.4（40）从 iPadOS 16.0 起支持安装。** 使用 iPad 第 9 代的用户，请在「设置 → 通用 → 关于本机」确认系统版本。

- **通过 TestFlight 安装**　用 iPad 打开[公开测试链接](https://testflight.apple.com/join/X85dnRyP)。iPadOS 16 需要构建 40 或更新版本。若页面仍显示 37 或 39，请等新构建通过外测审核再安装。更新时无需删除旧版或重新导入题库。
- **自行编译**　下载 [Xcode 工程](https://github.com/qinleilxl/shangan/releases/download/ipad-v2.4.4-40/Shangan-iPad-2.4.4-40.zip)，解压后打开 `iPad/Shangan.xcodeproj`，按[安装指南](https://github.com/qinleilxl/shangan/blob/ipad-v2.4.4-40/iPad/README.md)选择开发团队和应用标识。附件是源码，需自行签名。
- **离线练习**　沿用原有的 [2027 版离线题库](https://github.com/qinleilxl/shangan/releases/tag/bank-2027-cc907d26ce)，题库格式与笔迹存储方式保持不变。

这次为 iPadOS 16 适配了画笔和地区选择弹窗、错题本加载提示、离线题库读取。欢迎在「体验手写」中试用选项书写、撤销重做和滑动切题。如有异常，请通过 TestFlight 反馈机型、系统版本和复现步骤。

[Android 1.2.7 与离线网页版下载](https://github.com/qinleilxl/shangan/releases/tag/android-v1.2.7)
