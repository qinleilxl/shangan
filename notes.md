[在线练习](https://shangan.qinleilxl.com) · [Android 1.2.7 安装包](https://github.com/qinleilxl/shangan/releases/download/android-v1.2.7/ShanganPad-1.2.7.apk) · [iPad 2.4.4 工程](https://github.com/qinleilxl/shangan/releases/download/android-v1.2.7/Shangan-iPad-2.4.4.zip) · [离线网页版](https://github.com/qinleilxl/shangan/releases/download/android-v1.2.7/Shangan-Web.zip)

## 滑动切题

- 在题面上单指左滑到下一题，右滑回上一题。看到提示后继续滑动，进度环填满就切题，提前松手会回弹。首尾题提示边界，一次手势只切一题。
- 用笔书写、纵向滚动和在申论输入框内移动光标时可以继续原操作。开启手指书写后，切回浏览模式即可滑动切题。
- Android 在切题成功时请求系统触觉反馈，振感取决于设备和设置。iPad 使用动画和文字反馈。
- 已回归测试切题后返回、退出后续答、更新和重新导入题库时的答案与平板笔迹保存。

## 安装与更新

- **Android 1.2.7（11）** 支持同签名覆盖安装。请保留应用和本机数据。
- **iPad 2.4.4（39）** 下载源码包，解压后用 Xcode 打开 `iPad/Shangan.xcodeproj`，按[说明](https://github.com/qinleilxl/shangan/blob/android-v1.2.7/iPad/README.md)自行签名。TestFlight 可用版本以测试页为准。
- **离线网页** 解压后保留两个文件，在原浏览器和原文件位置打开 `index.html`。
- **题库** 沿用 2027 版 `cc907d26ce`，共 2,448 套、96,654 题次。已导入这个版本的用户无需再下载。[完整题库](https://github.com/qinleilxl/shangan/releases/download/android-v1.2.7/Shangan.bank) · [导入指南](https://github.com/qinleilxl/shangan/blob/android-v1.2.7/docs/BANK.md) · [来源与收录说明](https://github.com/qinleilxl/shangan/releases/tag/bank-2027-cc907d26ce)
- 各文件的 SHA-256 校验值见附件 [SHA256SUMS.txt](https://github.com/qinleilxl/shangan/releases/download/android-v1.2.7/SHA256SUMS.txt)。
