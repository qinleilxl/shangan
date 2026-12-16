# 上岸手记 · 离线题库使用指南

**[下载完整题库 Shangan.bank（约 480 MiB）](https://github.com/qinleilxl/shangan/releases/download/android-v1.2.5/Shangan.bank)**　·　[查看发布页](https://github.com/qinleilxl/shangan/releases/tag/android-v1.2.5)　·　[逐卷查来源](https://github.com/qinleilxl/shangan/releases/download/android-v1.2.5/Shangan-Papers.csv)　·　[署名与原许可](https://github.com/qinleilxl/shangan/releases/download/android-v1.2.5/Shangan-Sources.txt)

使用时只需下载对应客户端和同一份 `Shangan.bank`。把题库文件保存在设备上，**不用解压，直接在客户端里导入**。说明、来源表和许可文件供查阅，不必导入。

## 这份文件有什么用

题库版本 `af22a1b039` 包含当前收录的全部 **2,439 套试卷、95,918 题次**，以及已收录的材料、答案、解析、题图和公式。行测 727 套、申论 930 套、职测 73 套、综应 709 套。同一道题出现在多套试卷中会分别计次。收录范围以逐卷来源表为准，部分年份及地区有缺卷，部分试卷是节选或回忆版。

题库与客户端分开更新。文件不含账号、作答、收藏或手写笔迹，不能用来备份或迁移进度。导入后，本机练习不需要登录、VPN 或连接在线站点。登录和云同步需要联网，早年少量未收录的外链图片可能在断网时无法显示。

## 首次使用

如果设备访问 GitHub 困难，可以在能下载的电脑上一次下载好文件，再用数据线、U 盘或隔空投送传到设备。请确认文件已保存到本机，云盘占位文件需要先下载。平板已登录时，先切回「本机练习」。

### Android 平板

1. 安装 [ShanganPad-1.2.5.apk](https://github.com/qinleilxl/shangan/releases/download/android-v1.2.5/ShanganPad-1.2.5.apk)。需 Android 8.0 或更高版本，并启用系统 WebView。如果旧版卡在「正在打开上岸手记」，直接覆盖安装同签名的 1.2.5 即可，请勿卸载或清除应用数据。
2. 把 `Shangan.bank` 放到平板的「下载」文件夹。打开上岸手记，点「导入离线题库」，在文件选择器中选中它。
3. 保持应用在前台，等待校验和保存完成。进入学习首页后，可在侧栏查看题次和版本。窄屏请点左上角展开侧栏。用「手写体验」检查笔尖和手指，系统无法区分时可切换到兼容书写模式。

### iPad

1. 在 Mac 上按 [Xcode 安装指南](https://github.com/qinleilxl/shangan/blob/main/iPad/README.md)编译并安装到 iPad。需要 iPadOS 17 或更高版本。
2. 把单独下载的 `Shangan.bank` 保存到「文件 → 我的 iPad」。在上岸手记点「导入离线题库」，选中该文件，等待导入完成。侧栏会显示题库版本。

### 电脑离线网页

1. 解压 [Shangan-Web.zip](https://github.com/qinleilxl/shangan/releases/download/android-v1.2.5/Shangan-Web.zip)，保留整个文件夹，用新版 Chrome 或 Edge 打开其中的 `index.html`。无需启动服务器。
2. 在首页或「我的学习」点「导入离线题库」，选择 `Shangan.bank`。导入后请继续用同一浏览器、同一用户配置和文件位置打开。避免使用无痕窗口。

**检查是否成功**　看到「本机题库」和 95,918 题次后，可断网打开一套试卷，做一题，选择「保存并退出」，再打开「继续答题」检查进度。

## 切换在线与本机题库

Android 1.2.5、iPad 2.4.1 和[在线网页](https://shangan.qinleilxl.com)支持保留本机文件，同时使用在线题库。已导入版本 `af22a1b039` 的用户无需重复下载或导入。

- **使用在线题库**　保存当前作答后，在 Android 或 iPad 的侧栏点「重新联网」。游客看到「在线题库 · 本机题库已保留」后，即可使用在线题库。点「本机练习」切回。
- **在线网页**　打开「我的学习」选择「导入离线题库」。导入完成后，在首页或「我的学习」切换。单独下载的 `Shangan-Web.zip` 只在本机使用，不连接在线服务。浏览器会按站点分别保存记录。
- **保留进度**　同一客户端的游客记录由两种模式共用。登录后进入账号空间，选「暂不合并」可保留独立的本机记录。确认合并成功后，已合并记录会从游客区移出。云端答卷需要联网，不能靠导入文件迁移。
- **网络不稳定**　游客无法获取在线目录或题目时会优先尝试已有的本机题库。引用不同版本题目的答卷需要有相应的原题才能继续。

## 更新和恢复

更新前保留上一份 `.bank` 文件，并为新文件和临时副本留出空间。等当前作答保存后再操作。

| 设备 | 更新入口 |
| --- | --- |
| Android 平板 | 侧栏 → 更新题库 → 选择新版文件 → 确认导入 |
| iPad | 侧栏 → 更新题库 → 选择新题库 → 选择新版文件 |
| 电脑离线网页 | 首页或我的学习 → 导入离线题库 → 选择新版文件 |

更新会替换整份题库，无需重装客户端。内容版本相同就无需重复导入。已有答卷、收藏和笔迹单独保存在本机。新库缺少原题时，可重新导入旧文件继续。卸载应用、清空应用或浏览器数据、更换应用标识可能导致记录丢失。

**导入失败时**　检查扩展名是否为 `.bank`、文件是否下载完整、剩余空间是否充足。校验出错请重新下载或传输，不要清除应用数据。本版文件为 503,542,292 字节，SHA-256 为 `b29adaeb31c013832755f2e2ab80cd0d87071019c9dc329cebcfbf05e1b26d67`。

## 题库来源与署名

- [ERRRC/kaogong-shuati](https://github.com/ERRRC/kaogong-shuati/tree/12cf8e73be8fd18f615782e7a5748b0ca7f39ce2)　基础试卷、试题、分类索引、材料和配图，题库内容来自粉笔等来源方。
- [ERRRC/xingcezhenti](https://github.com/ERRRC/xingcezhenti/tree/3016728e6f8e07e335904b849435f2f116893e48)　近期行测题目与答案核对、题图和公式。整理、编排及配图本地化 © 2026 ERRRC。
- [czywork/xingceshuati](https://github.com/czywork/xingceshuati/tree/e5b6000d88016d7cc84043ecb3e05f01fdf6fd31)　历史行测配图与公式补充。该项目注明上游为 ERRRC/xingcezhenti。
- [ProfessorZhi/gwy-zhenti](https://github.com/ProfessorZhi/gwy-zhenti/tree/9ebfb7ca9ec8473391445bde3758945d8b3337a8)　部分地区行测卷、申论材料与参考作答。按原卷标注保留粉笔等来源信息，详见逐卷索引。

部分题图和公式按原题链接从 fb.fenbike.cn、fb.fbstatic.cn 补齐。补充卷沿用原文中的来源标注，详见 [ProfessorZhi 的资料来源说明](https://github.com/ProfessorZhi/gwy-zhenti/blob/9ebfb7ca9ec8473391445bde3758945d8b3337a8/docs/SOURCES.md)。

**[逐卷来源表](https://github.com/qinleilxl/shangan/releases/download/android-v1.2.5/Shangan-Papers.csv)** 覆盖 2,439 套试卷。用 Excel 或 WPS 搜索卷名或筛选年份、地区和科目，查看基础整理项目、固定版本链接和卷号。能核对到补充文档的 328 套另附原文链接。共用题图、公式和答案核对按项目列出，空白栏表示没有能确认的单卷补充信息。

**[署名与原许可](https://github.com/qinleilxl/shangan/releases/download/android-v1.2.5/Shangan-Sources.txt)** 收录各项目的贡献说明、原始链接及上游版权与许可文本。`Shangan.bank` 文件头也保留了四个项目的名称、固定版本链接和贡献说明。

题干、选项、材料、答案、解析、配图和整理成果的权利归原作者、原出版方、来源机构及相应整理者。仅供个人学习备考，请保留来源标注，未经授权请勿商用或再次分发。第三方参考作答不代表官方答案。
