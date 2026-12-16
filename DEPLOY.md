# 私有部署与数据迁移

## 使用范围

本文适用于独立的 Node.js 和 SQLite 网页版。要让 iPad App 连接自己的站点，请先部署 [Sites Worker](./sites/shangan/README.md)，再按 [iPad 连接配置](./iPad/README.md#修改-ipad-连接的站点) 修改 `Service.origin` 并重新编译。下面的 Node.js 服务不能直接作为 iPad 的后端。

当前方案适合个人备考、在自己的手机和电脑之间同步进度。一个 Node 实例服务同源前端和 API。只读题库可替换，账号、会话、每位学习者的记录存放在独立持久卷。换镜像不会重置进度。

[kaogong-shuati 的使用说明](https://github.com/ERRRC/kaogong-shuati#readme) 和 [xingcezhenti 的许可](https://github.com/ERRRC/xingcezhenti/blob/main/LICENSE) 列出了相关资料的使用范围。资料仅供个人学习，请勿公开题库或共享账号。镜像构建不读取本机题库、账号、学习记录或备份。

| 运行方式 | 监听与认证 | 存储 |
| --- | --- | --- |
| 本机默认模式 | 仅 127.0.0.1，单人免登录，拒绝代理转发头 | `data/study.db` 或 `STUDY_DB` |
| 私有部署 | 生产构建、HTTPS 同源入口、管理员用终端创建账号 | `STATE_DIR/accounts.db` 和 `STATE_DIR/users/<UUID>.db` |

## 上线选型与容量

首版面向自己跨设备使用，建议将应用放在一台带持久磁盘的主机上，入口使用 HTTPS，题库按版本只读挂载。部署前逐一核对 [历史配图](https://github.com/czywork/xingceshuati)、[补充卷和参考作答](https://github.com/ProfessorZhi/gwy-zhenti) 与两份主来源的使用条件。

| 考量 | 当前做法和取舍 |
| --- | --- |
| 响应速度 | Caddy 压缩网页及接口响应。应用启动时加载题目索引，实际题干和解析按练习读取。正文关键词搜索会扫描题库，用户增多后宜建立支持中文的专用检索索引。 |
| 存储 | 本版题库约 288 MiB，两个题图目录合计约 759 MiB。只需挂载这三项，原始数据压缩包和导入缓存留在受控构建环境。另留旧版回滚、学习记录与备份空间。 |
| 内存 | macOS、Node 23.11 本机查询首页和目录后，单进程 RSS 约 149 MiB。这是空闲快照，无法代表容器峰值。密码校验、读卷、构建和代理都需要额外内存。 |
| 计算与费用 | 个人使用可先以 1–2 vCPU、2 GiB 内存和至少 10 GiB 可用磁盘作为试运行起点，构建和导入尽量在本机完成。该数值是容量预算，尚未经过线上压测。无需另购托管数据库、缓存或对象存储。 |
| 可用性 | 单机停机会短暂中断访问。维护前错开模考时间，保留可恢复的异机备份。若需要多实例或自动故障切换，先迁移账号和进度库，再调整应用副本数。 |
| 运行环境 | 纯静态托管无法运行鉴权、计时和判分接口。临时文件系统会在实例回收时丢失本地写入。使用容器平台时须确认支持持久磁盘、单实例写入及受保护的题图挂载。 |

上线验收时从另一台设备实际登录，开始一次限时模考，切换设备续答，交卷后检查报告和错题。备份后重启容器，再确认历史记录仍在。题库替换和应用升级都应保留前一版本供回滚。

## 启动私有站点

1. 在自己控制的单台主机准备 Docker Compose 和 HTTPS 反向代理。使用本机磁盘持久卷。为站点准备独立域名，将 DNS 指向该主机，防火墙只对外放行 HTTPS 等必要端口。反向代理需处理证书签发与续期。请勿将容器内的应用端口直接暴露给外部网络。
2. 在服务端项目目录准备有使用权的题库。可在自己的受控环境按项目说明运行 `npm run setup`，也可经受保护的通道放入同一版本的以下文件。运行容器的 UID 1000 需要读权限。SQLite 题库必须完成导入并关闭写连接，不能遗漏未合并的 WAL。

   - `data/bank.db`
   - `data/tarzan-img/`
   - `data/xingce/90-图片/`，含题目图和公式图

3. 在项目根目录的 `.env` 中填入实际域名。不要加路径。下方的端口只绑定在宿主机环回地址，可以更换。

   ```dotenv
   PUBLIC_ORIGIN=https://study.example.com
   APP_PORT=4321
   ```

4. 校验配置，构建镜像，创建个人账号。密码在终端输入，不放进参数、环境变量或镜像。若需保留原有本机进度，先看下文的迁移步骤，再进行首次登录。

   ```sh
   docker compose config --quiet
   docker compose build app
   docker compose run --rm app node scripts/account.mjs create learner
   docker compose up -d
   docker compose ps
   ```

5. 将 [Caddyfile.example](./Caddyfile.example) 中的域名和端口替换成实际值，合并到宿主机的 Caddy 配置。运行 `caddy validate --config /etc/caddy/Caddyfile` 检查，再按本机服务管理方式加载。保持原始 Host，由受信任代理覆盖 X-Forwarded-Proto 和 X-Real-IP。示例按 [Caddy 默认转发行为](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#defaults) 设计，适用于 Caddy 直接终止 HTTPS，再通过环回地址访问容器。使用其他反代或上游 CDN 时需单独核对可信代理链，禁止缓存认证、API、试题和题图响应。

6. 用未登录浏览器检查 `/auth/me` 返回 `{"private":true,"user":null}`，`/api/papers` 和任一 `/tarzan-img/文件名.png` 均返回 401。登录后应能读取试卷、打开题图并保存作答。退出后刷新，原会话应无法再读取数据。跨设备同步使用同一账号。请避免多端同时修改同一张答卷。

仅使用 Node 运行时，需先运行 `npm ci` 和 `npm run build`。在进程管理器中设置 `APP_MODE=private`、`PUBLIC_ORIGIN`、`STATE_DIR`，随后运行 `node server.mjs`。创建账号和备份时也应使用相同的 `STATE_DIR`。直接启动 Node 不会自动加载 Compose 的 `.env`。非容器部署默认只监听环回地址。私有模式禁止开发服务器。

## 账号和会话

```sh
docker compose exec app node scripts/account.mjs passwd learner
docker compose exec app node scripts/account.mjs revoke learner
docker compose exec app node scripts/account.mjs disable learner
docker compose exec app node scripts/account.mjs enable learner
```

以上是独立操作，分别用于改密、撤销所有会话、停用和恢复。改密和启停账号也会撤销该用户所有已有会话。停用保留记录。没有在线注册入口。账号限 2 至 40 个汉字、英文字母、数字、点、横线或下划线，忽略英文大小写。密码长度 12 至 256 位。

每个账号使用随机盐和 [scrypt](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt) 派生密码摘要，参数为 N=32768、r=8、p=3。随机会话令牌只在浏览器的 Secure、HttpOnly、SameSite=Strict Cookie 中保存明文，服务端只保存摘要。会话最迟 7 天过期。登录尝试受账号、来源和全局频率限制，单进程至多同时执行两次密码校验。计数器在进程重启后清空，外部入口也可启用代理限速。

## 把本机进度带到私有账号

先关闭答题页面，确保待保存的作答已同步。本机运行以下命令生成独立快照，命令会输出路径。请勿直接复制正在使用的 SQLite 主文件。

```sh
node scripts/backup.mjs --local
```

将快照经受保护的通道传到服务器，例如放在 `backups/source.db`，只授予应用用户所需读权限。创建账号后、首次登录前执行下列命令。迁移只接受含学习表的自有快照，遇到已有目标库时会拒绝覆盖。迁移完成后妥善保管或移走临时副本。

```sh
docker compose run --rm -v "$PWD/backups/source.db:/incoming.db:ro" app \
  node scripts/backup.mjs --import-local learner /incoming.db
```

## 一致性备份与恢复

选择空闲时段运行备份，期间暂停答题和账号变更。脚本短暂获取写锁，从 SQLite 提取已提交的记录，包括 WAL 中的数据。它会移除备份内的登录令牌，逐库执行完整性检查，并在成功后生成 `manifest.json`。带 `.incomplete` 后缀的目录不可用于恢复。

```sh
docker compose exec app node scripts/backup.mjs
mkdir -p backups
docker compose cp app:/app/state/backups/替换为输出目录名 ./backups/
```

持久卷内的备份仍与服务在同一磁盘。请将完整快照加密并保存到独立受控位置，限制访问，定期演练恢复。快照含密码摘要和个人学习记录，不含题库。需单独保存获准使用的对应题库版本及应用版本，保持题目 ID 稳定。不要在有数据的环境执行删除卷的命令。

恢复时保留原卷，在新 Compose 项目中建立全新数据卷。把导出的目录改名或复制为 `backups/restore`，确认其中包含 `accounts.db`、`users/` 和 `manifest.json` 且容器用户可读。下面的复制只写空目标。完成后登录并核对历史记录，如果需要回滚，先停新实例，再启动原项目。

```sh
docker compose stop app
docker compose -p shangan-restore run --rm --build -v "$PWD/backups/restore:/snapshot:ro" app \
  node -e 'const fs=require("node:fs"); const names=JSON.parse(fs.readFileSync("/snapshot/manifest.json")).files; if(!names.includes("accounts.db")||names.some(n=>! /^(accounts\.db|users\/[a-f0-9-]{36}\.db)$/.test(n)||fs.existsSync("/app/state/"+n)))throw Error("请检查快照和目标卷"); for(const n of names) fs.copyFileSync("/snapshot/"+n,"/app/state/"+n,fs.constants.COPYFILE_EXCL)'
docker compose -p shangan-restore up -d
```

## 扩展边界

- 当前以单实例、少量可信账号为目标。SQLite 运行在本机磁盘，题库索引在进程内复用，独立学习库按账号打开。不要用共享网络文件系统承载 WAL，也不要直接启动多个写入副本。
- 扩展前先核实内容授权和个人信息处理范围。多实例时可将账号、会话、练习、答题明细和统计迁至 PostgreSQL，所有学习数据查询约束用户 ID，对交卷做事务和幂等控制。登录限流需使用各实例共享的存储。题图可迁至私有对象存储，通过鉴权代理或短期签名 URL 读取。
- 更新题库时先在隔离目录导入并审计，保留旧版。切换后重建容器，使文件绑定和内存索引同时更新。未本地化的少数来源图片可能需要浏览器访问来源站点，离线或严格隔离环境应先核对覆盖报告。
