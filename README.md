# 上岸手记

[网页版演示](https://shangan.qinleilxl.com) · [下载 Android 1.2.17 APK](https://github.com/qinleilxl/shangan/releases/download/android-v1.2.17/ShanganPad-1.2.17.apk) · [iPad 加入 TestFlight](https://testflight.apple.com/join/X85dnRyP) · [下载 iPad 2.4.8（45）Xcode 工程](https://github.com/qinleilxl/shangan/releases/download/android-v1.2.14/Shangan-iPad-2.4.8-45.zip) · [下载源码 ZIP](https://github.com/qinleilxl/shangan/archive/refs/heads/main.zip) · [个人部署](./DEPLOY.md)

上岸手记是一套公考练习工具。可以在电脑上按考点刷题，在手机上继续模考，也可以在 Android 平板或 iPad 上用手写笔直接在题目上演算。支持行测、申论、职测和综应，默认备考地区为重庆，可在右上角切换。

**[仅供个人学习使用。](./LICENSE)**

![上岸手记重庆插画](./web/public/chongqing.webp)

## 专项练习与考点

行测六个模块共细分为 182 个考点。以重庆为例，数量关系的 420 道去重题可按 21 种题型单独练习。

Web、Android 和 iPad 共用一份考点索引。选择「数量关系」可直接练行程、工程、概率、几何等题型。其余模块先选题型，再选细分考点，例如「言语理解与表达 → 片段阅读 → 标题选择」或「资料分析 → 增长 → 增长量计算」。也可以保留「全部考点」或「本类全部」混合练习。

**资料分析**默认按篇练习。选择「全部考点」会按原卷顺序带上同一篇材料下的所有题。选择具体题型或细分考点后，保留完整材料，只练符合条件的题。材料和题目可分别滚动，宽屏左右排列，窄屏上下排列。同篇切题会保留材料的阅读位置。

**年份筛选**可以同时勾选多个具体年份。点「全部年份」「近三年」或「近五年」会清除具体年份，点具体年份会取消快捷范围。取消最后一个具体年份后恢复「全部年份」。近年从所选地区和科目最新收录的年份往前数，按连续自然年计算。

在专项练习中，勾选结果直接显示在年份框内，收起菜单时统一刷新。标题和筛选项固定在顶部，「开始练习」固定在底部，考点、题量和模式可以上下滚动。

「全部考点」下的资料分析显示可练的材料篇数，其余选项显示去重后的可练题量。切换地区或年份会重置考点。题型依据原卷标签、题干、选项和解析自动归类，跨考点题只取一个主要考点，可能存在误分。原卷题号、题目 ID 和练习记录保持不变。已导入题库的用户更新客户端即可使用本机细分筛选。

维护完整题库时，导入所有试卷后运行 `npm run bank:topics` 重建同题索引与考点索引，再运行 `node scripts/offline-web.mjs` 更新离线网页和 iPad 资源。用 `python3 scripts/topic-skills.py --check` 检查分类结果能否复现，`npm test` 验证题量与抽题。仅使用部分题库时可直接使用随源码提供的完整索引。

## 平板笔迹

[Android 1.2.17](https://github.com/qinleilxl/shangan/releases/tag/android-v1.2.17) 修复了 OPPO Pad（OPD2101）上三指双击无法重做笔迹的问题。可直接覆盖安装同签名旧版，无需重新导入题库。

点工具栏的垃圾桶可清空本题笔迹，误清时点撤销即可恢复。清空笔迹会保留答案、标记和其他题目的笔迹。Android 平板如果无法使用三指双击重做，可以用双指按住纸面 0.6 秒后松开，或点工具栏的重做按钮。

## 平板阅读设置

[Android 1.2.10 和 iPad 2.4.7（44）](https://github.com/qinleilxl/shangan/releases/tag/android-v1.2.10) 将「应用外观」从侧边栏移至首页右上角。点同步按钮旁的外观图标，可选择跟随系统、浅色或深色。答题时也可从「纸张与手势」切换。外观只改变应用界面，答题纸、题图、解析和手写笔迹保留原色。

在「纸张与手势」中，默认「舒适」会按屏幕宽度调整字号和题目区域。可选「大字」进一步放大，或选「原版」核对以前的批注。纸色与纹理可单独选择，设置保存在本机。

## 离线练习

**[下载完整离线题库 Shangan.bank（约 483 MiB）](https://github.com/qinleilxl/shangan/releases/download/bank-2027-cc907d26ce/Shangan.bank)** · [导入与更新指南](./docs/BANK.md) · [逐卷来源表](https://github.com/qinleilxl/shangan/releases/download/bank-2027-cc907d26ce/Shangan-Papers.csv) · [署名与原许可](https://github.com/qinleilxl/shangan/releases/download/bank-2027-cc907d26ce/Shangan-Sources.txt)

2027 年新增国考、浙江行测 6 套和广东申论主观题 3 套。另有国考、浙江申论 24 道回忆题供审题，材料不全，未列入整卷。[行测核对表](https://github.com/qinleilxl/shangan/releases/download/bank-2027-cc907d26ce/Shangan-2027-Review.csv) · [申论核对表](https://github.com/qinleilxl/shangan/releases/download/bank-2027-cc907d26ce/Shangan-2027-Shenlun.csv) · [申论审题册](https://github.com/qinleilxl/shangan/releases/download/bank-2027-cc907d26ce/Shangan-2027-Prompts.md)

当前收录 **2,448 套试卷、96,654 题次**。Android、iPad 和电脑离线网页共用同一份 `.bank`。准备好客户端和题库后，在客户端点「导入离线题库」，选择下载好的文件。无需解压题库，导入后可断网练习。

**[下载离线网页版](https://github.com/qinleilxl/shangan/releases/download/android-v1.2.14/Shangan-Web.zip)** · [版本说明与校验值](https://github.com/qinleilxl/shangan/releases/tag/android-v1.2.14)

- 电脑解压后用新版 Chrome 或 Edge 打开 `index.html`，无需启动服务器。也可将两个文件放在独立 HTTPS 域名根目录，成功打开一次并完成缓存后可以断网刷新。独立网页只在当前浏览器保存记录，不请求登录或云服务。请保留同一个浏览器、文件位置或站点地址。
- **Android 和 iPad** 首次启动时，点「导入离线题库」选择本人有权使用的 `Shangan.bank`，等待校验和保存。导入后直接在本机练习，无需登录。也可选「在线练习」，或用「体验手写」的两道独立示例测试手写笔。示例不计入练习记录。
- **更新题库** 在本机练习模式下，在 Android 和 iPad 侧栏点「更新题库」，选择新版 `.bank`。支持旧版无版本号文件。新题库显示内容版本号，相同版本无需重复导入。应用会逐段核对 SHA-256，校验和写入期间请保持应用打开并留出新文件所需空间。
- **保留记录** 题库和答卷分开保存。更新时保留答案、收藏和笔迹。题库缺少原题时，相应答卷暂时无法继续，可重新导回旧文件。请保留上一个版本，不要卸载应用或清除数据。旧版示例练习记录不会自动迁移到网页。
- **在线与本机** 在平板或在线网页点「重新联网」，可切换到在线题库并保留已导入的文件。点「本机练习」切回。游客读取在线题库失败时会尝试本机文件。登录后可选择是否合并游客记录。云端答卷需要网络。如果站点从未能打开，直接使用离线网页版。

[查看切换方法和回归测试](./docs/BANK-TESTS.md)

### 本机打包

如需在源码中重建本次更新，先下载 [2027 导入资料包](https://github.com/qinleilxl/shangan/releases/download/bank-2027-cc907d26ce/Shangan-2027-Import.zip)，核对 SHA-256 为 `d3013cd062dfde5aaaeb826906b30b9791f3ea42993562ab8c4f21d81f2105ea`，在干净的项目副本里将其中的 `xingce-2027` 和 `shenlun-2027` 两个目录解压到 `data/` 下。未放入补充资料时，`npm run setup` 只构建基础题库。普通用户直接导入完整的 `.bank` 即可。

直接使用上方的题库文件可跳过本节。自行打包时，先按本机运行说明执行 `npm run setup`，再用第一条命令从本机数据库和来源缓存构建题库、核对分段校验值并生成逐卷来源表和署名文件。更新题库请保留原题 ID，并在 `scripts/bank-credits.json` 同步更新来源版本和贡献说明。

```sh
npm run bank:export
node scripts/offline-web.mjs
```

独立题库为 `data/offline/Shangan.bank`，两个平板客户端和离线网页通用。第二条命令生成独立网页和 iPad 离线练习组件。Android 见 [构建与签名](./android/README.md)。请保留题库来源标注，未经授权请勿再次分发或商用。 只导入可信来源的文件，分段校验用于发现文件损坏。

## 选择使用方式

| 使用方式 | 从哪里开始 | 学习记录 |
| --- | --- | --- |
| 网页版 | 打开 [shangan.qinleilxl.com](https://shangan.qinleilxl.com)，无需登录即可练习 | 未登录保存在此浏览器，登录后按账号同步 |
| Android 平板应用 | [下载签名 APK](https://github.com/qinleilxl/shangan/releases/tag/android-v1.2.17)，安装后可在「手写体验」测试笔和手指 | 优先导入题库，未登录的记录只存本机 |
| iPad 原生应用 | 在 Mac 上用 [Xcode 编译并签名安装](./iPad/README.md#从-mac-安装到-ipad) | 优先导入题库，未登录的记录只存本机 |
| 本机网页 | 按下方步骤准备 Node.js、依赖和题库 | 默认保存在本机 SQLite 数据库 |

在网页版切换设备前，等页面显示「已同步到云端」。在平板应用中还要确认笔迹同步完成。使用同一账号登录后，选择「继续答题」即可恢复。网页只显示作答信息，手写笔迹在平板应用中查看。

**登录是可选的。** 游客可使用本机题库，答卷、错题、收藏及笔迹留在当前浏览器或 App 内。清除本地数据可能导致记录丢失。登录后可选择合并或暂不合并。合并保留已有云端记录，成功后已合并的内容会从游客区移出。跳过后可在「我的学习」或平板应用侧栏再次选择合并。

## 左右滑动切题

在触屏网页、Android 1.2.7 或 iPad 2.4.4 的题面上，单指左滑到下一题，右滑回上一题。看到提示后继续滑动，进度环填满就立即切题。提前松手会弹回原位。第一题和最后一题会提示边界，长滑一次也只切一题。

手写笔仍用于批注。用手指书写时，先切回浏览模式再滑动切题。在申论输入框内可以正常选字和移动光标。

## Android 平板手写

在 Android 8.0 及以上的平板上安装 APK，启用系统 WebView。1.2.7 在滑动切题成功时请求系统触觉反馈，振感取决于设备硬件与系统设置。同签名旧版可直接覆盖安装，保留本机数据。打开「手写体验 → 纸张与手势」，先用笔尖再用手指点检测区。系统能区分两者时，笔用于批注，手指用于点选和滚动。若两次都显示为手指，可开启兼容书写，用手掌按钮切换书写和点选。

[安装、手写笔检测与构建说明](./android/README.md) · [查看识别示例](./android/InputCheck.png)

## 自行安装 iPad 应用

[下载 iPad 2.4.8（45）Xcode 工程](https://github.com/qinleilxl/shangan/releases/download/android-v1.2.14/Shangan-iPad-2.4.8-45.zip)，解压后打开 `iPad/Shangan.xcodeproj`。从 2.4.4（40）起支持 iPadOS 16.0 及以上。使用 iPadOS 16 的用户请先确认 TestFlight 显示的是构建 40 或更新版本。

在 iPad 上安装 [TestFlight](https://apps.apple.com/app/testflight/id899247664)，然后用 Safari 打开[上岸手记公开测试链接](https://testflight.apple.com/join/X85dnRyP)，点「接受」并安装。无需输入兑换码。已经加入的用户直接在 TestFlight 中更新即可。

从 2.4.2 起，在线和离线练习都按作答次数分别保存笔迹。点「学习记录」复盘，或在「错题本」点开单题，可以查看原作答。点「历史笔迹」可切换记录。新练习默认隐藏以前的笔迹。

iPad App 选择在线练习时连接演示站点 `https://shangan-chongqing-study.qinleilxl.chatgpt.site`。要切换到自己的兼容 Sites 服务，请在 [Models.swift](./iPad/Shangan/Models.swift) 修改 `Service.origin` 为自己的 HTTPS 根地址并重新编译。参见 [配置示例与验证步骤](./iPad/README.md#修改-ipad-连接的站点)。

在 Mac 上解压[仓库源码](https://github.com/qinleilxl/shangan/archive/refs/heads/main.zip)，用 Xcode 打开 `iPad/Shangan.xcodeproj`，选择自己的 Team 和唯一的 Bundle Identifier，编译后安装到 iPad。仓库不提供 iPad 签名安装包。点「体验手写」可先试用两道原创题。

[查看手写、同步和安装说明](./iPad/README.md)

<img src="./iPad/Preview.png" width="720" alt="iPad 上的手写演算和荧光笔批注示例">

## 本机运行

准备 Node.js 22.13 或以上版本、Python 3.10 或以上版本以及 curl。源码不含题库数据、个人学习记录、签名证书或线上服务凭据。客户端可直接使用发布页提供的独立题库。请先阅读下方数据来源和使用范围。首次执行 setup 会连接第三方数据源，建议预留至少 4 GB 磁盘空间。

```sh
git clone https://github.com/qinleilxl/shangan.git
cd shangan
npm ci
npm run setup
npm run build
npm start
```

打开 [本机学习首页](http://127.0.0.1:4321/)。开发时可改用 `npm run dev`。默认仅监听本机，跨设备自托管请阅读[部署指南](./DEPLOY.md)。本机版的账号和数据与在线演示分开。

## 本机版快捷入口

- [每日一练](http://127.0.0.1:4321/#home) 优先抽取所选地区的近年行测题。右上角切换地区，可修改每日目标。
- [专项练习](http://127.0.0.1:4321/#topics) 支持六个行测模块、细分考点、年份、地区、题量及限时设置。
- [重庆真题](http://127.0.0.1:4321/#papers?region=重庆) 可以按科目、年份或标题筛选。在「近五年收录概览」中点选地区和年份可以直接查看对应试卷。
- [模拟考试](http://127.0.0.1:4321/#mock) 支持套卷和按模块比例随机组卷。限时套卷、随机组卷和限时专项默认使用日常模考，也可以选严格模考。空白退出不会出现在学习记录中。答案、题目标记或手写笔迹都能保留进度；从学习记录继续，回到上次题号。服务端自动判定到时交卷，拒绝追加答案。未交卷的计时答卷不下发答案和解析。
- 学习记录显示未交模考的模式、状态和剩余时间，可以确认放弃。同一套未交卷的试卷可以继续上次或确认重新开始。旧版本已建的限时卷沿用原截止时间，已交卷报告保留。
- [错题本](http://127.0.0.1:4321/#wrong)、[收藏](http://127.0.0.1:4321/#stars) 和 [学习记录](http://127.0.0.1:4321/#history) 可用于复盘。重做正确后，错题会从当前列表移除。客观题按题等权折算为百分制，主观题保存原文供自评。
- 申论及综应的识别材料可能有截断、合并或无法确定的序号。请留意页面上的「材料提醒」「序号待核」。网络异常时，退出前先确认作答已经保存。

## 题库导入统计示例

下表按包含 2027 补充资料的版本统计。一个题目在不同地区卷中出现多次按多个题次计算，不能将题次视为独立题数。重庆包括题名明确列有重庆的多地联考卷。

| 2022–2027 年 | 全国卷数 | 全国题次 | 重庆相关卷数 | 重庆相关题次 |
| --- | ---: | ---: | ---: | ---: |
| 行测 | 204 | 23,458 | 9 | 1,000 |
| 申论 | 352 | 1,321 | 18 | 68 |
| 职测 | 33 | 3,206 | 24 | 2,399 |
| 综应 | 269 | 1,088 | 123 | 662 |
| 合计 | 858 | 29,073 | 174 | 4,129 |

- 跨历年合计 2,448 套、96,654 题次、56,401 个题目标识，含国考、各省级地区和联考。不同来源可能给同一题不同标识。重庆历年合计 224 套、7,290 题次。
- 近五年合计 81 套节选，重庆相关的 174 套中含 62 套多地联考。重庆行测包括 5 套市考回忆卷，每套 120 题，另有 4 套选调卷。重庆 18 套申论的 68 题均有第三方参考作答，2025 年一卷材料 4 的末尾有截断提醒。
- 本库无法证明已覆盖所有真实考次。该时段暂缺西藏单独归档的卷，另有部分地区、年份、卷种缺卷。例如 2026 年北京、山东和江苏的行测卷尚未收录。是否节选按来源声明题数与可练题数比较，来源本身也可能未收全。
- 近五年的配图、公式均随本机题库读取。早年部分图片仍取自来源域名，可能失效。图片加载成功不能证明内容正确。全库有 87 题的参考答案与解析结论存在冲突，页面已标为「答案存疑」，按原来源答案计算练习分。
- 本地生成的审计报告 `data/coverage.json` 含按年、地区、科目的收录情况，另列隔离原因、外链图片和答案冲突。导入会隔离无材料、无题干、无可判分答案等问题题位。2025–2026 年参考库 72 套、8,418 题次按卷名、题号及答案逐题比对。比对只证明版本一致，无法认定为官方原卷或官方答案。

## 数据来源和使用说明

[ERRRC/kaogong-shuati](https://github.com/ERRRC/kaogong-shuati) 提供试题、分类索引、材料及配图。[ERRRC/xingcezhenti](https://github.com/ERRRC/xingcezhenti) 用于近期行测核对与图片补充。[czywork/xingceshuati](https://github.com/czywork/xingceshuati) 补充早期题图和公式。[ProfessorZhi/gwy-zhenti](https://github.com/ProfessorZhi/gwy-zhenti) 补充部分地区行测、申论与参考作答。基础题库内容来自粉笔等来源方。题图、公式与参考作答详见[来源说明及固定版本](./docs/BANK.md#题库来源与署名)。对无法核对题干或材料的补充答案，沿用原库内容。无可靠参考作答时保留自评。

资料仅供个人学习。请保留来源标注，遵守 [行测题库条款](https://github.com/ERRRC/xingcezhenti/blob/main/LICENSE) 及各来源的版权说明。未经授权请勿商用或再次分发题库、配图或解析。

首页采用 [重庆主题插画](./web/public/chongqing.webp)，[生成提示词](./ARTWORK.md) 随项目保存。

## 结构与验收

- `web/` 为 React、TypeScript 和 Vite 前端。浏览器只请求当前作答所需的题目，富文本执行白名单过滤。
- `server.mjs` 和 `lib/` 提供同源接口、计时判分、登录与数据隔离。只读题库为 `data/bank.db`，本地个人记录为 `data/study.db`。私有模式将账号与每位学习者的数据分别持久化。
- `npm run setup` 会复用已下载并通过校验的缓存，构建临时库并通过审计后替换题库。切换前请先备份学习记录，完成后重启服务。已有全部原始文件时可使用 `python3 scripts/import.py` 离线重建。
- `npm run audit:bank` 重新核验题库与本机来源缓存。只挂载运行所需文件的线上容器无须执行导入或审计。
- `npm test` 检查答题、计时、判分、数据隔离、备份和迁移。先导入题库以避免跳过依赖真实题目的用例。
- `npm run test:browser` 使用隔离数据库和已安装的 Chrome，检查不同宽度、无障碍规则、专项与套卷、续答、搜索及复盘。`npm run test:figures` 在生产构建上逐张解码近五年的试题图片。`npm run test:private` 使用本机临时 HTTPS 证书和两个测试账号检查隐私边界，需要 openssl。

- [Sites 版本](./sites/shangan/README.md)包含线上前端和 Worker 源码。使用单独的项目配置与存储绑定。
