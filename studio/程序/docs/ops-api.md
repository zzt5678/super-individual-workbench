# 服务端结构与运维接口（维护者用）

本页写给维护者和下一轮做设置界面、模型配置、访问令牌、网关的人。业务命令字段见 `src/domain.mjs` 的 `change()`，旧接口说明见 [contracts.md](contracts.md)。

## 1. 文件分工

| 文件 | 负责 |
|---|---|
| `src/server.mjs` | 监听、来源校验、身份识别、路由表、页面与静态资源、后台任务（备份、清理、定期复盘） |
| `src/http.mjs` | 路由表 `router()`、`respond()`（ETag/304、gzip）、读请求体、Cookie、内网地址判断 |
| `src/access.mjs` | 身份：安装密钥、本机会话、手机设备；一次性打开码、配对码；`installKey()` |
| `src/store.mjs` | 唯一的数据库连接、表注册、快照读取、**唯一写入口** `commit()` / `apply()`、命令日志、设置表 |
| `src/backup.mjs` | 自动备份、保留策略、恢复、导入导出文件、上传备份 |
| `src/datadir.mjs` | 默认数据位置、从旧目录迁移 |
| `src/attachments.mjs` | 附件引用判断与孤儿回收 |
| `src/logger.mjs` | 按天滚动的结构化日志 |
| `src/receipt-host.mjs` | 员工填写端（独立端口，只有 `/`、`/card`、`/submit`） |
| `src/local.mjs` | 双击版启动器：`start` / `stop` / `status` / `run` |

## 2. 数据位置

- 默认：macOS `~/Library/Application Support/StudioWorkbench`，Windows `%APPDATA%\StudioWorkbench`，Linux `${XDG_DATA_HOME:-~/.local/share}/studio-workbench`。环境变量 `STUDIO_DATA` 覆盖。双击版和受控工作站版默认用同一个位置。`local.mjs` 的第 3 个参数也可以指定目录。
- 目录内容：`studio.sqlite`（WAL）、`install.key`（0600，安装级密钥，重启不变）、`backups/`、`logs/`、`runtime/`（启动器下载的 Node）、`migration.json`（迁移标记）、`migration-failed.json`（上次从旧目录复制失败的记录：旧目录、时间、原因）。
- 首次启动且新位置没有数据库时，从程序旁的旧目录（`studio/本机数据`、`studio/studio-skills-data`，取最近写过的一个）**复制**过来：先在 `backups/` 留一份 `pre-migrate` 副本，再复制并校验，写 `migration.json`，在旧目录留一份「已迁移到新位置.txt」。旧目录不删。设置了 `STUDIO_DATA` 或显式目录时不迁移。
- 校验分两级（`datadir.mjs` 的 `integrity` / `checkCopy`）：数据库本身坏了（`quick_check` 不过、某个空间的快照读不出或修订号对不上）才算失败；业务引用对不上（比如封面图片缺失）只记成 `warn` 写进 `migration.json`，照样搬过来。
- 复制失败（DAT-4）：删掉没复制完的新库，写 `migration-failed.json`；双击版照常启动（先用空库），设置的「数据与备份」里提示「旧数据还没搬过来，旧文件夹在…」。下次启动时，只要新库还没人用过（每个空间都是修订号 0、命令日志为空），就把这个空库改名另存为 `studio.sqlite.empty-<时间>`（不删）再复制一次；新库里已经记过东西就不再覆盖，提示一直留着。受控工作站版（`server.mjs`）复制失败直接报错退出，同样留下标记。

## 3. 身份与范围

| 身份 | 怎么来 | 在哪儿有效 | 范围 |
|---|---|---|---|
| `key` | `Authorization: Bearer <install.key 或 STUDIO_KEY>` | 只在本机监听（127.0.0.1） | `business`、`admin` |
| `session` | 启动器申请一次性打开码 → 浏览器打开 `/__enter?code=` → HttpOnly、SameSite=Strict 的 `sw_session` Cookie（30 天，滚动续期，库里只存哈希，重启不失效） | 只在本机监听，且仅双击版 | `business`、`admin` |
| `device` | 手机打开 `/pair` 填 8 位配对码 → `sw_device` Cookie（400 天，库里只存哈希） | 只在同一网络监听，且仅双击版 | `business` |
| `token`（预留） | 下一轮实现：在 `access.resolver(fn)` 注册解析函数 | 自定 | 自定，比如 `read`、`propose` |

Cookie 身份的额外要求（防跨站）：请求必须带 `X-Studio-Local: owner-ui`，`Sec-Fetch-Site` 为空或 `same-origin`，非 GET 请求的 `Origin` 必须与本站完全一致。来源校验在身份之前执行：本机监听只认 `127.0.0.1:端口`（受控版另认 `localhost` 和 `STUDIO_ORIGIN`），同一网络监听只认本机自己的内网 IP 作为 Host（挡 DNS 重绑定），对端必须是内网地址。`OPTIONS` 跨源预检直接 403。

**新增身份的做法**：在 `access.mjs` 写解析函数 `(req,{via})=>({kind:'token',id,label,scopes:['read']})|null`，用 `access.resolver(fn)` 注册；路由用 `need:'read'` 之类声明范围。`label` 会写进命令日志的 `via` 字段，不要放密钥。

## 4. 路由表

所有路由在 `server.mjs` 里用一行注册：

```js
routes.add('GET','/api/v1/things/:id',{need:'business',space:true},ctx=>ctx.send(200,{...}))
```

- `need`：需要的范围，默认 `business`；运维路由用 `admin`。
- `space:true`：要求 `X-Studio-Space: demo|private`，放在 `ctx.space`。
- `ctx`：`req res url params identity space via day ownerDay() send(status,data,opts) json(limit) body(limit)`。`send` 的 `opts` 可设 `mime`、`etag`（true 按内容算，或给定字符串）、`cache`、`headers`。JSON 和文本超过 1 KB 且客户端接受时自动 gzip。
- 出错：`ensure()` 或 `fail(status,'中文说明')` 抛出的业务错误原样给用户（默认 400）；JSON 解析失败给 400「请求内容格式不对」；其他异常给 500「工作台内部出错，已记下（编号 E-XXXXXX）。可以在设置里导出诊断包发给维护人。」，堆栈只写日志，响应带 `ref`。数据库忙给 503「数据库正忙，请几秒后再试」。
- 路径参数只接受 `[A-Za-z0-9_-][A-Za-z0-9_.-]*`。同一方法和路径不能注册两次。

## 5. 新增一张表

```js
store.table({name:'model_audit',kind:'meta',sql:'CREATE TABLE IF NOT EXISTS model_audit(id TEXT PRIMARY KEY,at INTEGER NOT NULL,...)',columns:{extra_col:'TEXT'},after:['CREATE INDEX IF NOT EXISTS ...']})
```

- `kind:'content'`：业务数据，恢复备份时会被备份里的内容替换（目前是 `snapshots`、`files`）。`kind:'meta'`：属于这台安装（`journal`、`settings`、`sessions`、`devices`、`reply_tokens`），恢复时保留。
- `columns`：以后新增的列，启动时缺哪列补哪列（`ALTER TABLE ADD COLUMN`），老库自动升级。
- **密钥不要进任何表**（表会随备份走）。模型密钥这类东西放数据目录下 0600 的独立文件，参考 `installKey()`。
- 简单键值用 `store.setting(key, 默认值)` / `store.setSetting(key, 值)`（JSON，值为 null 即删除）。已用的键：`lan.enabled`、`backup.extraDir`、`backup.last`、`watch.dirs`（聊天记录文件夹，见下）。

## 6. 写入与命令日志

- 唯一写入口：`store.commit(space, from, next, {actor, via, command, extra, conflict})`。在一个事务里先写 `journal`，再执行 `extra(db)`（比如插附件、删链接），最后按 `rev` 条件更新快照。正在恢复备份时会拒绝写入（「正在恢复备份，请稍等几秒再保存」）。
- 业务命令用 `store.apply(space, command, {rev, on, actor, via, prepare, cid})`：总是在**最新状态**上执行 `change()`。客户端 `rev` 落后时直接重放；领域校验失败算冲突（错误对象带 `conflict:true`）。两个例外：
  - 整条记录一起写的编辑命令（`EDITS`：`project`、`staff`、`memory-edit`，按 `id`）从旧 `rev` 提交时，如果命令日志里这个 `rev` 之后有同类命令改过同一条记录，就算冲突（DAT-5），旧表单不会悄悄盖掉另一台设备刚改的内容。新增类命令照常重放。
  - `cid`（8–64 位字母、数字和 `_-`）是页面给每次保存的编号，记在 `journal.cid`。同一个 `cid` 再来一次直接返回当前状态和 `duplicate:true`，不再执行（DAT-7）；页面在超时或连接断开后重发同一条命令时沿用同一个编号。
- `actor` 取值：`owner`、`staff:<姓名>`、`ai:<模型或用途>`（平台 AI）、`agent:<助手名>`（经「连接我的 AI」接入的外部助手）、`import`、`system`。`via` 是身份标签（如 `本机`、`设备:老板的手机`、`密钥`、`receipt`、`restore`）。
- 绕过 `commit()` 的旧写法（`practice-api.mjs` 的模型运行）由数据库触发器补记为 `system/direct`，服务端随后用 `store.claim()` 改成 `ai:<模型>`。新代码一律走 `commit()`。
- 表结构：`journal(seq, space, rev, at 毫秒, actor, via, type, command JSON, cid)`，`(space, rev)` 唯一。附件只记 id，超过 1 MB 的命令只记类型。
- 快照瘦身（SRV-4，`store.mjs` 的 `COMPACT`）：每次 `commit()` 都只留最近 300 条变更说明、200 条已处理的待确认（更早的移到 `archive(space, kind, id, at, data)` 表，去重键留在 `inboxSeen`，最多 5000 个）、撤回记录合计不超过 256 KB（最新一条总保留）。快照超过 8 MB 时日志里每小时记一次 `snapshot-size`，`ops/status` 与诊断包里能看到各空间大小。
- 自检：启动时、恢复备份后、导入后都跑一遍 `verify.mjs` 的 `auditDatabase`，结果在 `ops/status.check`（`{ok, at, reason, error?}`），失败会记 `self-check` 警告。
- 压测（`node scripts/bench-state.mjs 10000`，2026-12-20 在开发机上）：1 万件事的快照约 4 MB（gzip 87 KB），读一次约 17 ms，存一条命令约 114 ms，算增量约 37 ms，自检约 17 ms；整份回应约 4 MB，增量回应约 1.2 KB。

## 7. 接口一览

请求头约定同 [contracts.md](contracts.md)：`X-Studio-Space`、`X-Studio-Time-Zone`。下表「范围」是需要的身份范围。

### 业务（business）

| 方法 路径 | 请求 | 成功响应 | 常见错误 |
|---|---|---|---|
| GET /api/v1/revision | — | `{rev, day}` | |
| GET /api/v1/state | 可带 `If-None-Match` | `{state, day, receiver, models, review, reviewBlocked, brand}`，带 ETag，可 304 | |
| GET /api/v1/brand | — | `{name, logo, accent}`（所名、标志、主色；全安装一份） | |
| POST /api/v1/change | `{rev, command, cid?}`；可带 `X-Studio-Delta: 1` | `{state, day, rev, replayed, duplicate?}`；`duplicate:true` 表示这个 `cid` 已经执行过，这次没有再执行；`replayed:true` 表示服务端在最新状态上重放了这条命令。带 `X-Studio-Delta: 1` 且没有重放时改回 `{day, rev, replayed:false, base, delta}`（格式见 `src/delta.mjs`），页面只在自己的 `rev===base` 时套用，否则重新取整份。业务错误可带 `field`（对应的填写项名） | 400 业务原因；409 `{error:'这条记录刚被改过，没能保存：<原因>。你填的内容还在，核对后再保存即可。', state, day}`；409「模型正在处理当前版本，请稍后再保存」 |
| POST /api/v1/files | 二进制，≤100 MB；页面带 `X-File-Name`（URI 编码的文件名） | 201 `{id}`；同一空间内容相同则 `{id, reused:true}` | 413「内容超过限制」、400「空文件」；带文件名时按 `attachments.mjs` 的 `UPLOAD` 统一检查类型和文件头：「这种文件不能存进来（支持 …）」「附件内容和文件类型不一致，请重新导出后再交」 |
| GET /api/v1/files/:id | 可带 `If-None-Match` | 二进制，`ETag:"<id>"`，`Cache-Control: private, max-age=31536000, immutable` | 404「原件不存在」 |
| DELETE /api/v1/files/:id | — | `{deleted}` | 409「这份文件还在使用中，请先在资料或工作里把它移除」 |
| GET /api/v1/journal?limit=50&before=<seq> | — | `{items:[{seq, rev, at ISO, actor, via, type, command}]}`，按时间倒序，limit ≤ 200 | |
| POST /api/v1/receipt-link | `{id}` | `{url, external, lan}`；每次生成新链接，旧链接在交回前仍有效 | 400「填写页尚未就绪，可下载独立页」 |
| POST /api/v1/session/end | — | `{ended:true}`，清掉本机会话 Cookie | |
| POST /api/v1/run · exam · digest · extract · draft | 见 skill-contracts.md | 不变 | draft 不再比较 rev（它不写数据），总是用最新的任务内容；必须带与任务书一致的 `preview` |

平台 AI（`/api/v1/ai/*`）见 [ai.md](ai.md)；外部 AI 接入（`/mcp`、`/api/v1/tools/*`、`/api/v1/openapi.json`、`/api/v1/gateway/*`）见 [gateway.md](gateway.md)。

常用命令里的附件写法（`POST /api/v1/change` 的 `command`）：先 `POST /api/v1/files` 上传（带 `X-File-Name`），拿到 `blob_…` 编号，再写进命令。
- 交回一件任务 `{type:'o-result', id:<任务 id>, body:'交回了什么', file:'blob_…', filename:'平面图.pdf'}`：一次一个文件；写成 `files` 会被拒绝（「o-result 的附件写 file … 不认 files」）。派活单的交回用 `d-record {id, text, files:[{id:'blob_…', name:'文件名'}]}`。
- 登记资料 `{type:'asset', …, file:'blob_…', filename:'旧餐桌.obj'}`：带了 `file` 就必须写带扩展名的 `filename`，否则 400 并标 `field:'filename'`（没有扩展名的文件取出来认不出类型，本机软件也打不开）。

接入「我的 AI」的管理接口（admin）：`GET/POST /api/v1/gateway/tokens` 列出、新建连接（新建要带 `X-Studio-Space`，请求 `{name, scope:'read'|'propose'|'process', projects?, vision?, files?}`，回应里的 `token` 只出现这一次）；`POST /api/v1/gateway/tokens/:id/flags {scope?, vision?, files?}` 改范围和开关；`POST …/:id/disable`、`…/enable`、`…/remove` 停用、恢复、删除；`GET /api/v1/gateway/audit` 看调用记录。命令行接入（`src/mcp-stdio.mjs`）读两个环境变量：`STUDIO_TOKEN`（连接令牌，也可以用 `--token-file`）和 `STUDIO_URL`（默认 `http://127.0.0.1:4179/mcp`，工作台换了端口时要改）。细节见 [gateway.md](gateway.md)。

### 运维（admin，只有本机会话或安装密钥）

| 方法 路径 | 请求 | 成功响应 | 常见错误 |
|---|---|---|---|
| GET /api/v1/ops/status | — | `{version, mode, dataDir, lastBackup, backupDir, extraBackupDir, lan, devices, migration, migrationFailed, check, snapshot:{demo:{bytes, warn, limit, archived}, private:{…}}}` | |
| POST /api/v1/brand | `{name ≤40, logo: data:image/png·jpeg·webp·svg+xml;base64 ≤300 KB, accent:'#rrggbb'}` | `{name, logo, accent}`；全空则清除 | 400「这个颜色太浅，文字会看不清，换深一点的颜色」「标志请用 300 KB 以内的 PNG、JPG、WebP 或 SVG」 |
| GET /api/v1/ops/backups | — | `{items:[{name, at, reason, size, where:'main'或'extra'}], last, dir, extraDir, policy:{days:14, weeks:8}, check, migrationFailed}`。`last` 成功时是 `{name, at, ok:true, warn?}`（整条覆盖）；失败时是 `{name?, at?（上一份成功的）, ok:false, failedAt, why}`。`check` 是自检结果 `{ok, at, reason, error?}`；`migrationFailed` 见第 2 节，没有时为 null。设置页据此提示：最近一次失败、超过 48 小时没有新备份、自检没过、旧数据没搬过来 | |
| POST /api/v1/ops/backups | — | 201 `{item:{name, reason, at, size, files, mirrored, warn?}}` | 400「备份没有完成，原数据没有改动」 |
| POST /api/v1/ops/backups/restore | `{name}` | `{restored, safety, revs:{demo, private}}`；先自动做一份 `pre-restore` 备份；恢复后所有员工填写链接作废 | 400「找不到这份备份」「备份名称不对」、校验失败原因；「模型正在处理，请稍后再恢复」 |
| GET /api/v1/ops/backups/:name | — | 备份文件下载（单个 .sqlite，含附件） | |
| POST /api/v1/ops/backups/upload | 二进制 .sqlite（流式写盘，≤8 GB） | 201 `{item}`（reason 为 `uploaded`，之后可用 restore 恢复） | 400「这个文件不是完整的工作台备份：<原因>」 |
| POST /api/v1/ops/backups/settings | `{extraDir:'/完整/路径' 或 ''}` | `{extraDir}`；设了以后每份备份再复制一份过去，同样按保留策略清理 | 400「请填写完整的文件夹路径」「这个文件夹不能写入，请换一个」「这是默认备份位置，请另选一个文件夹」 |
| POST /api/v1/ops/import | 需 `X-Studio-Space`；正文是之前「导出」得到的 JSON（≤64 MB） | `{space, rev, missingFiles, safety}`；先做 `pre-import` 备份；导出文件不含原件，`missingFiles` 是这台电脑上找不到的原件数。这些引用在导入时换成占位（DAT-2，`backup.mjs` 的 `withoutMissingFiles`）：头像、封面、资料预览清空，资料原件清空并标 `missingFile:true`（文件名保留），回单里缺的附件从列表去掉，所以导入后的数据能通过自检，之后的备份照常 | 400「这不是工作台导出的文件」及校验原因 |
| POST /api/v1/ops/files/sweep | — | `{removed, bytes}` | |
| GET /api/v1/ops/lan | — | `{available, enabled, port, urls, pairUrl, pairing, receipt}` | |
| POST /api/v1/ops/lan | `{enabled:true/false}` | 同上；设置会保存，重启后保持 | 400「这台电脑现在没有连上局域网，连上 Wi-Fi 或网线后再打开」「手机访问用的端口被占用，请重启电脑后再试」「这个版本不支持同一网络访问」 |
| POST /api/v1/ops/devices/pair | — | `{code:'8 位数字', expiresAt, ...lan}`；10 分钟有效、只能用一次、输错 5 次作废；同时只有一个有效码 | 400「请先打开「同一网络的手机访问」」 |
| GET /api/v1/ops/devices | — | `{items:[{id, name, createdAt, lastSeenAt, lastIp, disabled}]}` | |
| POST /api/v1/ops/devices/:id/disable · enable · remove | — | `{items}`；停用立即生效 | 400「找不到这台设备」 |
| GET /api/v1/watch | — | `{dirs:[{id, path, label, on, lastScan, files, pending, skipped:[{rel, why}]（最多 20 条）, skippedCount, settling, truncated?, error?}]}`。`files` 是能读的文件数，`pending` 是有新内容在等整理的，`settling` 是正在写、下次再看的 | |
| POST /api/v1/watch | `{path, label?, dryRun?}` | `dryRun:true`：只检查、扫一遍、不保存，回应 `{dir, dryRun:true}`，`dir` 字段同上、`id` 为空；否则 201，保存并立即扫一次，回应 `{dir, dirs}` | 400 `{error, field:'path'}`：见 import.md 第 10.1 节的表 |
| POST /api/v1/watch/scan | — | 现在读一次（全部打开的文件夹），`{dirs}`；内置 AI / 先不用 AI 方式下接着把新内容读进来 | |
| POST /api/v1/watch/:id | `{label?, on?}` | `{dir, dirs}` | 404「找不到这个文件夹，请刷新」 |
| POST /api/v1/watch/:id/remove | — | `{dirs}`；这个文件夹的状态记录一起删掉，已经读进来的批次不动 | 404 |
| GET /api/v1/ops/diagnostics | — | `studio-diagnostics.zip`：`info.json`（版本、系统、表行数、数据核对的计数、备份列表、设备数量）+ 近 14 天日志；不含业务正文、密钥、Cookie | |

### 页面与启动器（不在 /api 下）

| 路径 | 说明 |
|---|---|
| GET /__studio | 健康检查（仅双击版本机）：`{app:'studio-owner', mode:'loopback', version, instance, build}` |
| POST /__enter-code | 仅双击版本机，需 Bearer 安装密钥且不能带 Origin：`{url}` 一次性打开链接，2 分钟有效 |
| GET /__enter?code= | 换取会话 Cookie 后 303 到 `/`；用过或过期给「这个打开链接已经用过了」页面 |
| POST /__close | 需 Bearer 安装密钥，关闭服务 |
| GET /pair · POST /pair | 手机配对页；POST `{code, name}`，成功 `{paired:true, id}` 并下发设备 Cookie；错误「配对码不对，请核对电脑上显示的 8 位数字」「配对码已过期，请在电脑上重新生成」「输错次数太多，这个配对码已作废，请在电脑上重新生成」 |
| GET / | 双击版没有会话时显示「请从「打开设计所工作台」进入」；同一网络没有设备 Cookie 时 303 到 `/pair`。页面带 ETag、`Cache-Control: no-cache`、gzip |
| GET /assets/*.png | ETag + `Cache-Control: private, max-age=86400` |
| GET /manifest.webmanifest | 添加到主屏幕的清单（不需要登录；有会话或设备 Cookie 时名字用所名）。页面用 `crossorigin="use-credentials"` 引用，CSP `manifest-src 'self'` |
| GET /icon-180.png · /icon-512.png | 主屏幕图标，底色跟主色；不需要登录 |

页面脚本策略（SRV-12）：首页、配对页、员工填写页的 CSP 只列出页面自带脚本的 `sha256-` 摘要（由 `pwa.mjs` 的 `scriptHashes` 在读取页面时算出），不再有 `script-src 'unsafe-inline'`；接口回应 `script-src 'none'`。单文件版在 meta 里带同样的策略（`manifest-src data:`、`connect-src 'none'`）。

### 给设置界面的建议文案

「数据与备份」：上次备份时间、备份列表、[立即备份] [恢复这一份] [从文件恢复] [导入之前导出的文件] [另存一份到…]。「手机」：[同一网络的手机访问] 开关、[生成数字]（显示手机要打开的地址和 8 位数字）、已连接的手机列表与 [停用] [删除]。「遇到问题」：[导出诊断包]。

### 聊天记录文件夹（`src/watch.mjs`）

只读：扫描和读文件都不写、不移动、不改名、不删除外部文件夹里的任何东西，测试对整个文件夹前后做快照（清单、大小、修改时间、内容哈希）逐一比对。表 `watch_files` 登记为 `content`：和它指向的聊天导入表一起备份、一起恢复（恢复到旧备份后，那之后读过的文件会按新内容再读一次，消息去重保证不重复入库）；文件夹设置 `watch.dirs` 在设置表里，恢复时保留。上面这组接口都是 `admin`：连接我的 AI 的令牌一律 403，AI 不能让工作台去读别的目录。后台：启动后扫一次（设过文件夹时），之后每 10 分钟一次（`unref`）。环境变量 `STUDIO_WATCH_SETTLE`（秒，默认 20）：修改时间离现在不到这么久的文件当作还在写，下次再读；测试里设 0。`app({home})` 可以指定「用户主目录」（只用于检查，默认 `os.homedir()`）。行为细节见 [import.md](import.md) 第 10 节。

## 8. 备份

- 时机：服务启动时（`startup`）、距上次成功备份满 24 小时（`daily`，每小时检查一次）、恢复前（`pre-restore`）、导入前（`pre-import`）、迁移前（`pre-migrate`）、手动（`manual`）。
- 方式：SQLite 在线备份接口（服务继续写入也安全）→ 临时文件 → 转成单文件模式 → 先查数据库本身（`integrity`：一致性、每个空间的快照能读、修订号一致），不过就算备份失败；再用 `verify.mjs` 的 `verifyCopy()` 核对业务引用和附件，不过只记 `warn`（备份照样保留，日志记 `backup-check`），因为有一处引用对不上的备份也远比没有备份好。恢复备份同样只要求数据库本身完好 → 改名到位 → 可选复制到另设的备份文件夹。
- 文件名：`studio-YYYYMMDD-HHMMSS-<原因>-xxxx.sqlite`，只有这种名字会被列出、清理或恢复。
- 保留：近 24 小时最多 12 份全留；近 14 天每天最新一份；最近 8 周每周最新一份。两个位置各自清理。
- 附件清理在每次自动备份之后进行，所以被清理的孤儿附件在备份里还能找回。

## 9. 附件回收

孤儿 = 这个空间的快照（含历史和撤销记录）里没有出现它的 id，且上传已超过 7 天。老版本留下的附件在升级后重新计 7 天。来源包括：上传后保存失败、撤回交付、重复上传。重复内容在上传时直接复用同一个 id。

## 10. 日志与诊断

`logs/studio-YYYY-MM-DD.log`，每行一个 JSON；单个文件超过 5 MB 换到 `-1.log`；保留 14 天。记录：启动、写请求和出错或较慢的读请求（方法、路径不含查询串、状态、耗时、空间、身份类型）、备份、恢复、迁移、配对、内部错误堆栈。不记请求正文、Cookie、配对码、密钥。启动器把后台进程的输出写到 `logs/launcher.log`。

## 11. 启动器

`node src/local.mjs start [数据目录|-] [端口]`：

1. 探测 `/__studio`，超时会按 1.5 秒、4 秒、8 秒重试，仍不响应算「慢」，提示「工作台已经在运行，但暂时没有响应」，**不会**当成端口被占。
2. 实例标识 = 数据目录 + 端口（与程序文件夹无关）。同一数据目录但程序已更新或移动（`build` 不同）时，用安装密钥关掉旧进程再启动新版。旧版本（1.2）的进程用旧目录里的 `.stop-端口` 密钥关闭。
3. 启动成功后申请一次性打开链接，**只把链接打印到标准输出最后一行**，`.command` / `.bat` 用它打开浏览器。
4. 双击版默认端口：管理 4179，员工填写 4181，同一网络访问 4182（管理端口 + 3）。

`stop` 只需要数据目录里的安装密钥，所以程序文件夹移动后照样能关。

## 12. 同一网络的手机访问

默认关闭。打开后：管理端在 `0.0.0.0:4182` 再开一个监听（只接受内网地址、Host 必须是本机内网 IP），员工填写端改为监听所有网卡，生成的填写链接用本机内网 IP，同一 Wi-Fi 下员工手机可以直接打开。关闭后两者都回到只在本机。手机配对后不需要再输入任何东西，电脑重启、服务重启都不影响；在设置里停用即刻失效。

## 13. 安装脚本

- macOS：`打开设计所工作台.command`、`关闭本机服务.command`，共用 `程序/scripts/node-runtime.zsh`。依次找：数据目录 `runtime/` 里的 Node、PATH、Homebrew、`/usr/local/bin`、ChatGPT 自带的 Node（仅作最后备选）。都没有时说明情况并询问，同意后下载 `v24.24.0` 官方包，按脚本里写死的 SHA-256 核对，依次尝试 nodejs.org、npmmirror、腾讯云镜像（2026-12-20 实际核对三处可下载且校验值一致）。只写数据目录，不需要管理员密码。
- Windows：`打开设计所工作台.bat`、`关闭本机服务.bat` 调用 `程序/scripts/windows/studio.ps1`（UTF-8 带 BOM，用 `-ExecutionPolicy Bypass` 仅对本次进程生效）。逻辑与 macOS 相同，数据在 `%APPDATA%\StudioWorkbench`。**没有在 Windows 实机上运行过。**
- 升级 Node 版本时，同时改两个脚本里的版本号和 SHA-256（取自对应版本的 `SHASUMS256.txt`）。
