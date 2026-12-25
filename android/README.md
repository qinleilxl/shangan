# 上岸手记 · Android 平板

**[下载完整离线题库](https://github.com/qinleilxl/shangan/releases/download/bank-2027-cc907d26ce/Shangan.bank)** · [导入、更新与来源说明](../docs/BANK.md) · [逐卷来源表](https://github.com/qinleilxl/shangan/releases/download/bank-2027-cc907d26ce/Shangan-Papers.csv)

**[下载 Android 平板版 1.2.10](https://github.com/qinleilxl/shangan/releases/download/android-v1.2.10/ShanganPad-1.2.10.apk)** · [版本说明与 SHA-256 校验值](https://github.com/qinleilxl/shangan/releases/tag/android-v1.2.10)

适用于 Android 8.0 及以上平板。需要启用系统 WebView。已在 Android 11 自带的 WebView 83 上验证离线首次启动和题库导入。安装包不依赖 Google Play 服务或品牌手写笔 SDK。首次打开点「导入离线题库」，在系统文件选择器中选择已下载的 `Shangan.bank`。校验通过后可断网刷题，题目和已收录配图均在本机读取。以后在侧栏点「更新题库」即可更换文件。登录和云同步需要网络。已安装同签名旧版时，直接覆盖安装以保留本机记录。

导入后在侧栏点「重新联网」即可使用在线题库。点「本机练习」切回，原文件和游客记录会保留。

[离线使用与题库更新](../README.md#离线练习) · 已在 Android 14 平板模拟器飞行模式下验证首次启动、用笔划线、手指选答和重启续答。

发布版与本地调试版使用不同的签名，不能相互覆盖安装。换版本前请先确认答卷和笔迹都已同步。卸载会清除未同步的本地记录。

<img src="./Preview.png" width="720" alt="Android 14 平板模拟器中的原创体验题，手写笔在 A 下划线，手指选择了 C">

## 先检查这支笔

1. 进入「手写体验」，点工具栏右侧的纸张图标，打开「纸张与手势」。
2. 在「笔和手指识别检测」蓝框内先用笔尖轻点一次，抬起后再用手指轻点一次。再次轻点可重新检测。
3. 关闭面板，用笔在选项上画线，再用手指选答案。换笔、换设备或升级系统后可以重测。

| 检测结果 | 使用方式 |
| --- | --- |
| 笔尖显示手写笔，手指显示手指 | 保持默认设置。笔可在文字和选项上写，手指可点选、滚动。 |
| 两次都显示手指，或笔显示未知触点 | 点「开启兼容书写」。用左侧手掌按钮切换书写和点选。也可在「纸张与手势」开启「允许手指书写」。 |
| 笔尖显示笔尾橡皮、鼠标，或未收到输入 | 先确认使用笔尖，检查配对和系统笔设置。若系统可传递普通点击，可尝试兼容书写。应用无法恢复系统未发送的输入。 |

[查看 Android 14 模拟器检测截图](./InputCheck.png)。截图中笔和手指由模拟器注入，不能代表某个品牌的实测结果。

[原生输入层](./app/src/main/java/com/qinleilxl/shangan/TabletView.java)按每个触点的工具类型和 ID 跟踪笔尖、笔尾和手指，采集历史坐标和压力。笔接管纸面时取消未完成的触控，系统撤销误触时丢弃相应笔画。一个设备可以同时报告多种输入，单凭设备来源无法区分笔和手指，见 [Android 输入设备说明](https://developer.android.com/reference/android/view/InputDevice#SOURCE_STYLUS) 和 [Android 手写笔事件处理](https://developer.android.com/develop/ui/views/touch-and-input/stylus-input/advanced-stylus-features)。

兼容模式能让普通触点书写。若系统把笔尖和手指报告成相同的触点，应用无法可靠地自动分开两者或完全排除掌根。压感、侧键、笔尾和系统防误触均取决于平板、固件与笔的组合。仅支持能安装此 APK 的 Android 环境。

## 从旧版升级

1.2.7 支持单指左右滑动切题。提示出现后继续滑动即可切题，提前松开会回弹。首尾题不会循环跳转。兼容书写开启时，点手掌切回浏览模式再滑动。只有成功切题才请求系统触觉反馈，实际振感取决于硬件和系统的触摸反馈设置。

同签名旧版可直接覆盖安装。保留应用数据，已导入的同版本题库无需重新下载。

1.2.5 按 iPad 版调整学习侧栏、首页、真题与模考、答题栏、选项和手写工具栏。窄屏点左上角展开侧栏，导入和更新题库也在这里。交卷前点弹窗外部或按系统返回键可继续答题。随机组卷仍可展开设置地区、题量与时长。可覆盖安装同签名旧版。

1.2.5 也包含 1.2.4 的触控修复。触摸选项、工具栏或弹窗按钮时不再额外显示橙色轮廓，外接键盘仍有蓝色焦点提示。旧版 WebView 下的按钮间距也已修复。

1.2.3 修复了部分 Android 平板点选答案时，蓝色圆角边框外多出一圈直角细框的问题。使用外接键盘时，按 Tab 仍会显示焦点提示。已安装同签名 1.2.2 的用户可以直接覆盖安装，无需重新导入题库。

若 1.2.0 或 1.2.1 停留在「正在打开上岸手记」，直接覆盖安装 1.2.10，无需卸载、清除数据或重下题库。首次打开可在断网状态下选择「体验手写」或「导入离线题库」。若仍无法启动，点「重新打开」，并在反馈中附上设备型号、系统版本和页面显示的 WebView 版本。

## 答题与手写

- 从 1.2.9 起，专项练习支持按考点筛题。数量关系可直接选行程、工程、概率等题型，其他模块可在题型下继续选考点。
- 点首页右上角同步按钮旁的图标选择应用外观，也可在答题时从「纸张与手势」切换。默认跟随系统，也可固定浅色或深色。夜间切换界面外观时，纸色、题图、答案解析和笔迹保持原色。
- 在「纸张与手势」中选择题目排版。「舒适」随窗口大小调整字号，横屏宽窗口在右侧留出演算区，竖屏和窄窗口在下方留白。「大字」再放大 3 个 CSS 像素。换行变化会影响旧批注的位置，可切回「原版」并使用原来的屏幕方向查看。
- 纸色默认纯白，可换成米黄、豆绿、雾蓝或浅灰，搭配空白、点阵、横线或方格。纸色、纹理、排版和外观保存在本机。
- 侧栏提供每日一练、专项、快速解题方法、真题、模考、错题、收藏和学习记录。日常模考退到后台暂停，严格模考持续计时。
- 点已选笔具可调整钢笔、圆珠笔、铅笔、画笔、荧光笔或蜡笔。荧光笔在文字下层。停笔规整后，保持接触并绕支点拖动可缩放、旋转图形。
- 橡皮擦可选精细、标准和整笔。支持的设备可按住笔侧键再落笔临时擦除，或使用笔尾。双指双击撤销，三指双击重做。系统占用手势时可用工具栏按钮。
- Android 原生层负责输入、生命周期和系统返回。界面和笔迹由 APK 内置的 WebView 页面绘制，复用了 iPad 的工具图标、题目区域和笔迹协议。字体、换行、手写延迟及跨区域标注在不同屏幕上可能有差异。
- 选择在线练习时连接 [iPad 同一演示站点](https://shangan-chongqing-study.qinleilxl.chatgpt.site)。游客记录在当前 App 内保存。登录后可合并本机记录。切换设备前，确认答卷和笔迹分别同步成功。卸载或清除应用数据会丢失未同步的记录。
- 如需更换服务，在 [styles.xml](./app/src/main/res/values/styles.xml) 中修改 `origin` 并重新编译。使用自己控制的 HTTPS 根地址，不带尾斜杠。接口、账号和登录回跳需符合 [iPad 站点约定](../iPad/README.md#改用自己的后端)。更换站点不会迁移原站点的数据。

## 构建和安装

在项目根目录操作。需要同级的 `sites/shangan` 和 `iPad/Shangan` 源码、Node.js 24、JDK 17、Android SDK Platform 35、Build Tools 35.0.0、Platform Tools、Bash 和 zip。脚本默认查找 macOS 的 `~/Library/Android/sdk`，其他位置可设置 `ANDROID_HOME`。

```sh
npm ci
bash android/tools/build.sh
adb install -r android/ShanganPad-debug.apk
```

脚本直接用 Android SDK 编译、对齐、签名并验证 APK。本机调试密钥位于 `android/build/debug.keystore`。请保留密钥以便覆盖安装，勿发布密钥。

自行构建非调试版时，将 `SHANGAN_KEYSTORE` 指向自己的单密钥 PKCS12 文件，将 `SHANGAN_PASSWORD_FILE` 指向对应口令文件，均使用仓库外的绝对路径。执行 `bash android/tools/build.sh release`。请妥善保管并离线备份签名材料，后续更新需要沿用同一密钥。

也可用 Android Studio 打开 `android/` 或执行 `android/gradlew -p android :app:assembleDebug`，需要能访问 Google Maven 并在构建环境中找到 Node。Gradle 的调试签名可能不同，遇到签名不匹配时请用原密钥重新构建，避免卸载导致本地记录丢失。

## 验证范围

- 本次直接 SDK 构建通过 APK 签名验证。Android 14 平板模拟器通过宿主机网络代理访问演示站点，游客模式下已验证取题、用笔划线、手指选答、旋转、退出、强制停止后续答。APK 不含代理设置。Gradle 构建因本机连接 Google Maven 时 TLS 失败，尚未独立验证。
- 原生输入测试在模拟器中注入混合触点、触点索引变化、设备来源与工具类型不一致、压力变化、误触取消、侧键、笔尾、识别检测和兼容书写。浏览器回归用本地 Worker、内存数据和模拟登录。尚未用真实账号验证 Android 与 iPad 互相续答。
- 品牌真机验收需记录平板型号、系统版本、WebView 版本和笔型号。分别验证先放掌根再落笔、先落笔再放掌根、书写时抬起掌根。确认纸面不滚动、没有多余长线、选项不被误选，抬笔后手指能滚动与点选。再核对轻重笔、可用的侧键与笔尾、横竖屏、重启后续答。普通电容笔另测兼容模式下的书写与点选切换。当前没有品牌真机通过记录。

在项目根目录执行以下回归。浏览器测试使用已安装的 Chrome，请先按 [Sites 说明](../sites/shangan/README.md#准备测试数据)准备本机 `data/site-seed` 和 Worker 依赖。原生输入测试会安装调试 APK 及测试包，最后一行请换成专用、全新的 API 30 或 34 横屏平板模拟器序列号。

```sh
node_modules/.bin/tsc -p android
node android/tests/ink.mjs
npm --prefix sites/shangan run build
node android/tools/bundle.mjs
node android/tests/startup.mjs
node android/tests/browser.mjs
node android/tests/browser.mjs --legacy
node android/tests/browser.mjs --layout
node android/tests/browser.mjs --legacy --layout
bash android/tools/test-input.sh emulator-5554
```

`--legacy` 模拟触控后出现默认焦点框、Flex 布局忽略间距的旧版 WebView。两组浏览器测试都会检查触控、键盘切换以及交卷弹窗的间距。
