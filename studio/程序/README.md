# 设计所工作台 · 技术说明

写给维护者和接手开发的人。老板看的说明在 [../使用说明.md](../使用说明.md)，带新老板上手的清单在 [docs/陪跑手册.md](docs/陪跑手册.md)。

## 1. 形态

1.4 新增「部署与授权」。本机管理员通过 `/api/v1/managed` 检查环境、预览方案、确认写入和管理两类授权。服务地址由分发包提供，客户不能在页面里更换。公开源码默认只提供本机方案。[发行方说明](../../operator/README.md) 包含服务边界、发卡、停用和重试规则。客户的设备凭据只存放在数据目录内的 `managed-device.pem`，激活状态在 `managed-state.local.json`，不随业务数据库备份。

- 零依赖：只用 Node.js 24 自带模块（含 `node:sqlite`）。没有包管理器、框架和打包器。
- 页面：`src/*.js`（全局作用域）与 `src/*.mjs`（前后端共用的纯函数，构建时剥掉 `import/export`）由 `build.mjs` 按清单顺序拼成一个 HTML；样式同理。新文件要加进 `build.mjs` 的清单。
- 唯一写入口：`src/domain.mjs` 的 `change(state, command, day, id)`。服务端每条已执行命令写进命令日志（谁、何时、什么命令）。内置 AI、我的 AI（外部助手）、聊天导入只往 `state.inbox`（待确认）里放提议，老板确认后才执行对应命令。
- 乐观并发：前端带 `rev` 提交，服务端在最新状态上重放；冲突时回 409 和最新状态。

## 2. 三种运行方式

| 方式 | 入口 | 说明 |
|---|---|---|
| 本机版（默认） | `studio/打开设计所工作台.command`（macOS）/ `.bat`（Windows，未实机验证），或 `node src/local.mjs start` | 管理端 `127.0.0.1:4179`，员工填写端 `127.0.0.1:4181`。启动器用安装密钥换一次性打开链接，浏览器拿到 HttpOnly 会话（30 天滚动）。可在设置里打开「同一网络的手机访问」（`4182`，8 位配对码逐台绑定）。AI 方式与内置 AI 的模型在设置「AI」里 |
| 受控工作站 | `node src/server.mjs`，配 `STUDIO_KEY`、`STUDIO_DATA`、`PORT`、可选 `STUDIO_STAFF_ORIGIN`（员工填写端公网地址）、`STUDIO_MODELS`（旧式模型配置，供严格核实与定期复盘）、`STUDIO_REVIEW_FILE` | 需要访问密钥登录。公网部署填写端见 [docs/deploy.md](docs/deploy.md) |
| 单文件 / 演示 | `node build.mjs` 生成的离线副本；`node build.mjs --showcase ../演示配图 ../index.html` 生成互动演示 | 数据在浏览器里（演示版只在内存里，刷新恢复）。没有服务端：内置 AI 和「交给我的 AI」不可用，「复制给 AI，再把回答贴回来」可用（AI 方式存在浏览器 `studio.aiMode.v1`） |

启动器、端口、身份与范围、来源校验见 [docs/ops-api.md](docs/ops-api.md)。

### 2.1 两种卖法：基础版（我的 AI）与增值版（加内置 AI）

AI 方式 `aiMode` 三选一，三档都必须完整运转，任何功能不只在增值版可用：

| 方式 | 谁来做 | 每天怎么用 |
|---|---|---|
| `off` 不用 AI | 规则 | 首页、简报、验收清单、导入整理全部按规则走 |
| `mine` 我的 AI（基础版，没有可用内置模型时的默认值） | 老板自己订阅的 Claude / Codex 等 | 首页「有 N 件事在等你的 AI」→ 老板在自己的 AI 里说「处理工作台」，它经 MCP `get_queue → take_job → finish_job` 循环领活；结果进待确认或写成 `state.aiNotes`。不连也能在每个出手点「复制给 AI，再把回答贴回来」 |
| `builtin` 内置 AI（增值） | 作者提供的模型 | 简报、导入整理、验收助手、拆一句话、问一句由服务端 `ai.mjs` 自动起草；没有可用模型时按 `mine` 运转 |

页面侧（`src/my-ai.js`，全局 `MyAI`）：

- `MyAI.mode()`：实际运转的方式。所内版读 `GET /api/v1/ai/status` 的 `mode`（`Assistant.mode()`），改用 `POST /api/v1/ai/mode`（`Assistant.setMode`）；单文件版和演示版存在浏览器，不能选 `builtin`。
- 五个出手点在 `mine` 下各给两条路：导入第三步（`chat-ui.js`）、今日简报与验收助手（`manager.js` 的 `briefPanel` / `reviewAIBlock`）、拆一句话与问一句（`oMyParse` / `oMyAsk`，这两处不排队，只给复制粘贴）。
- 复制的内容是 `AIPrompt.job(kind, AIPrompt.material(kind, state, input, {day}))`，和内置 AI、待处理的 `take_job` 同一份（拆一句话是 `split`，收件夹文件按 `extract`）。排了队的活先 `queue/take`，用服务端给的正文。贴回来用 `AIPrompt.parseBack`：容忍代码块和前后客套话，解析不了时把原因列给老板转告 AI；排了队的活把贴回的原文交给 `queue/finish`，服务端用同一个 `parseBack` 读、逐条检查。
- 待处理：`GET /api/v1/queue`（20 秒内复用）、`POST /api/v1/queue/take`、`POST /api/v1/queue/finish {id,result,by:'paste'}`；离线单文件版和演示版没有待处理，复制粘贴的整理结果经 `inbox-add` 进待确认。导入第三步的请求带 `ai:{on, mine}`：「交给我的 AI」「复制给 AI」是 `mine:true`，「只按规则」是 `mine:false`。
- 简报与验收意见统一从 `state.aiNotes` 读（`MyAI.note(kind,key)`），显示「谁 起草 · 何时」；离线贴回来时用命令 `ai-note` 写入。
- 待确认里 `review / update / mark / result / skill-use / case`，以及第六轮的 `person-update / alias / project-update`，用 `inboxChange()`（`inbox-ui.js`，纯函数）画「原来 → 改成」和成果文件清单，并且不计入「全部确认」。规则包的预览给了 `change:true` + `diff:[[项, 原来, 改成]]` 时优先用它（`inboxDiffRows`）。
- 聊天记录文件夹（`src/watch-ui.js`，全局 `WatchUI`，设置分区 `watch`）：`GET/POST /api/v1/watch`（`dryRun:true` 只检查）、`POST /api/v1/watch/:id {on}`、`/:id/remove`、`/scan`。403 说「只能由老板本人设置」；离线单文件版、演示版和示例数据里只说明不给设。待处理清单里的活带 `source` 时写出「来源：<名字>/<相对路径>」，`watch:` 活标「聊天记录文件夹」。
- 同事页的组和上级（`crew.js`）：`people[].team`、`people[].lead`（id 或 `'self'`）；「按组看」开关；「改组和上级」走命令 `staff {id, name, role, team, lead}`（和 AI 的 `person-update` 提议确认后执行的是同一条命令；team/lead 传空串就清掉）。

**没有验证的**：合并后服务端那一侧用临时数据目录和 curl 走通过（见 `docs/gateway.md` 第 12 节），页面一侧只用单元测试（`tests/my-ai.test.mjs`）核对了对接的接口，所内版页面没有在浏览器里重走一遍。「交给我的 AI」后真的由 Claude / Codex 领活交回的整条路没有实测。

## 3. 数据与备份

- 数据目录：macOS `~/Library/Application Support/StudioWorkbench`，Windows `%APPDATA%\StudioWorkbench`，Linux `${XDG_DATA_HOME:-~/.local/share}/studio-workbench`，`STUDIO_DATA` 覆盖。内有 `studio.sqlite`（WAL）、`install.key`、`backups/`、`logs/`、`runtime/`（启动器下载的 Node）。旧版程序旁的 `本机数据/` 首次启动时复制过来（不删旧的）。
- 业务数据在库里是明文。不要把数据目录随程序转交。
- 自动备份：启动时、每天、恢复 / 导入 / 迁移前各一份（SQLite 在线备份接口 + 完整校验）；保留近 24 小时最多 12 份、近 14 天每天一份、近 8 周每周一份；可另存一份到指定文件夹（如网盘同步目录）。设置的「数据与备份」可立即备份、恢复、上传备份文件、导入之前导出的 JSON。
- 内置 AI 的模型配置和密钥在 `ai-config.json`、`ai-keys.json`（0600），不进快照、备份、导出、诊断包。换电脑要重新添加。
- 只登记了路径的原件、共享盘里的文件需要另外备份。
- 手动校验与复制（目标必须是新的空路径）：

```sh
node src/verify.mjs "<数据目录>"
node src/snapshot.mjs "<数据目录>" ../备份-新目录
node src/verify.mjs ../备份-新目录
```

## 4. 更新

从这一版起，程序文件夹和数据目录分开，换程序不动数据。更新前先在设置里「立即备份」；替换 `studio/程序` 文件夹后双击启动器：同一数据目录但程序版本不同时，启动器用安装密钥关掉旧进程再启动新版。目前没有远程自动更新，升级需要维护人上门或远程操作。

### 从 1.2 升级（数据还在程序旁边的那一版）

1.2 的数据在 `studio/本机数据`（和 `程序` 并列，在 `studio/` 里面），1.2 也没有「立即备份」。所以第一次升级要这样做：

1. 先关掉 1.2（双击「关闭本机服务」），把 `studio/本机数据` 整个复制一份到别处（U 盘或另一个文件夹）。这就是这次升级的备份。
2. 只替换 `studio/程序` 文件夹和 `studio/` 下的启动器文件（`打开设计所工作台.command`、`关闭本机服务.command`，以及新增的两个 `.bat`），`studio/本机数据` 原地不动。**不要在 Finder 里用新的 `studio` 文件夹整个覆盖旧的**，那样会把 `本机数据` 一起删掉。
3. 双击「打开设计所工作台」。新版在默认数据目录还没有库时，会从 `程序/../本机数据` 复制（不移动）到新位置，另存一份迁移前备份，在旧文件夹里留一个「已迁移到新位置.txt」。
4. 确认迁移已经记录：默认数据目录里有 `migration.json`（`GET /api/v1/ops/status` 的 `migration` 字段也会写出来源和时间），首页能看到老板的项目和同事。确认无误后再考虑删旧文件夹。

注意：新版只在**新位置还没有 `studio.sqlite`** 时迁移一次。如果先把新版放在别的文件夹里双击过（找不到旧库就建了一个空库），之后再挪回来也不会自动迁移；这时先关掉服务，把默认数据目录里那个空的 `studio.sqlite`（及 `-wal`、`-shm`）移走，再双击启动器。

## 5. 模块地图

| 领域 | 文件 | 文档 |
|---|---|---|
| 领域命令、首页计数、待确认、长期记忆 | `domain.mjs`、`owner.mjs`、`dispatch.mjs`、`inbox-ui.js`、`memory-ui.js`（技能库里的「长期记忆」） | [docs/inbox.md](docs/inbox.md) |
| 服务端、存储、备份、身份 | `server.mjs`、`http.mjs`、`store.mjs`、`backup.mjs`、`access.mjs`、`datadir.mjs`、`local.mjs`、`pwa.mjs`（图标、清单、脚本哈希策略）、`delta.mjs`（增量回应）、`attachments.mjs`（附件规则） | [docs/ops-api.md](docs/ops-api.md) |
| 员工填写端 | `receipt-host.mjs`、`employee.mjs` | [docs/dispatch.md](docs/dispatch.md)、[docs/deploy.md](docs/deploy.md) |
| 内置 AI | `transport.mjs`、`ai-prompt.mjs`、`ai.mjs`、`ai-ui.js` | [docs/ai.md](docs/ai.md) |
| 我的 AI（页面）：AI 方式、待处理、复制粘贴 | `my-ai.js`（全局 `MyAI`）、`ai-prompt.mjs`（也打进页面，离线复制粘贴用同一份提示词） | 本页第 2.1 节 |
| 对接网关（MCP / REST） | `gateway.mjs`、`mcp.mjs`、`mcp-stdio.mjs`、`tokens.mjs`、`context-pack.mjs`、`connect-ui.js` | [docs/gateway.md](docs/gateway.md) |
| 聊天记录与往年资料导入 | `chat-parse.mjs`（前后端共用的解析与规则提取）、`chat-import.mjs`（服务端分批与原文存储）、`chat-ui.js`（三步向导、设置分区「导入聊天记录与资料」）、`watch-ui.js`（设置分区「聊天记录文件夹」） | [docs/import.md](docs/import.md) |
| 技能库、经验、行业模板 | `practice.mjs`、`starter.mjs`、`skill-hints.mjs`、`daily-skills.mjs`、`skills-home.js`、`skill-ui.js`、`intake.js` | [docs/skills.md](docs/skills.md)、[docs/skills-home.md](docs/skills-home.md)、[docs/skill-contracts.md](docs/skill-contracts.md) |
| 页面外壳、设置、表单、所名 | `shell.js`、`settings.js`、`forms.js`、`form-core.mjs`、`ui-core.mjs`、`brand.js`（所名与颜色，服务版存在 `/api/v1/brand`） | [docs/ui-contracts.md](docs/ui-contracts.md)、[docs/forms.md](docs/forms.md) |
| 上手引导与演示导览 | `onboarding.js`、`onboarding.css`、`showcase.js`、`showcase.css` | 本页第 6 节 |

## 6. 上手引导与演示导览

- 第一次打开（浏览器里没存过 `owner.space`）直接进「我的设计所」，空库时就是这条引导；只有明确切到过示例（存了 `owner.space=demo`）才停在示例数据。引导底部有「先看看示例」。
- `Onboarding.shouldShow(state)`：只在「我的设计所」（`space==='private'`）、非演示页时为真；空库（没有项目、在岗同事、事项、资料、派活、随手记、未处理的待确认、经验），或者引导已开始但没走完 / 没跳过。进度存在浏览器的 `studio.onboard.v1`。
- 四步：所名和主色（`brandWrite`）→ 贴名字加同事（复用 `managerSubmit('oMates')`）→ 有全局 `ChatImport.open` 时「放进聊天记录」，否则「交代第一件事」（`captureOne`）→ 选一种 AI 用法（`Assistant.openSettings` 或 `Settings.open('ai')`；单文件版和远程设备只说明不跳转）。每步可跳过，「以后再说」整个跳过。
- 走完后首页出现「接下来试试」：交代一件事 / 记一条经验 / 采用行业模板，按记录判断做没做过，三件都做过或收起就消失；首页有等处理的事时卡片排到下面，不占首屏。
- 设置里的「上手引导」分区（order 15）：重新打开引导、把收起的卡片放回首页；演示页里是「重看导览」。
- `Onboarding.tour(steps)`：用页面上真实的元素做高亮步骤（`find()` 找元素、`before()` 先切到对应页面、`actions` 额外按钮）。Esc 或「跳过」结束，←/→ 翻步；手机上说明卡贴底（目标在下半屏时贴顶）；系统设置减少动态效果时不做平滑滚动和过渡。
- 演示页第一次打开自动走一遍（`showcaseFirstRun`，记在 `studio.tour.v1`），之后从右上角「体验版」或设置重看。
- 页面接线：`app.js` 的 `draw()` 首页走 `Onboarding.home(ownerSummary)`，`action()` 把 `ob*` 交给 `Onboarding.act`，`boot()` 首次绘制后调 `Onboarding.afterBoot()`。

## 7. 行业模板

- 都在 `src/starter.mjs`，技能库「行业模板」里点「采用」即变成本所经验（命令 `sk-adopt`，来源记为 `{kind:'template', ref:'<id>@<rev>', name:'行业模板'}`，同一份不能重复采用）。
- `Starters`：4 份带数值试算或判断方法的模板（餐区净距、模型尺度、材质主次、借景视线），被技能的匹配和「从旧案提炼」共用。
- `IndustryLessons`：16 条设计所常用做法（量房、首次沟通、报价分项、变更单、材料下单、签样、开工交底、隐蔽工程、定制柜复尺、节点验收、尾款前验收、交付资料、客户周报、客户改主意、效果图改稿、付款节点），已是经验结构 `{id, kind, title, text, when, do[], dont[], checklist[], tags[], rev}`，采用后原样成为经验。页面上收在「再看 16 条设计所常用做法」里，「看看」（`slTpl:<id>`）先读全文。
- `examples/行业经验模板.json` 是同一份 16 条（不带 `rev`），给手工导入经验的人用；`tests/lessons.test.mjs` 核对两边一致，改模板时两处一起改。
- `examples/skills/` 是 4 份 `Starters` 导出的便携技能目录（`node scripts/export-starters.mjs` 重新生成）。

## 8. 构建与测试

```sh
node build.mjs
node build.mjs --showcase ../演示配图 ../index.html
node --test tests/*.test.mjs
```

测试用临时数据库、本地假模型服务和本机回环端口，不访问外网。构建产物 `index.html`、`../index.html` 由集成步骤统一重建。图标来自 Lucide Static 0.468.0（`icons/LICENSE`）；展示图为虚构的场景示意。

## 9. 对外怎么说（API-9）

1. 资产换模型不丢：项目、资料、经验、做法、长期记忆都存在工作台里，换哪个模型来接都是同一份。
2. 数值核对对任何模型结果一致：`run_check` / 技能试算由工作台用固定算法计算（`Practice.measures`），不经过模型。
3. 方法类经验换模型需要抽查：做法正文是给模型读的文字，不同模型理解不同；换模型后先挑一两件事抽查。自动带上某条技能仍要求在该模型上通过验证（见 [docs/skills.md](docs/skills.md)）。

不要对外说「技能对任何模型都有效」。

## 10. 维护者需要知道的限制

这些写给维护者，不放进老板的说明：

- 业务数据在数据目录里是明文，没有静态加密；靠电脑本身的登录密码和磁盘加密保护。
- 本机版只在本机和（打开后）同一网络监听，不要把 4179 / 4181 / 4182 端口暴露到公网或其他设备的代理。员工在外面交回需要按 [docs/deploy.md](docs/deploy.md) 单独部署填写端。
- 工作台不代发消息，「已发出」是老板复制或分享后自己记的，不代表对方已读。
- 没有员工账号和多人权限；「专业工具」只是界面分层。
- Windows 启动脚本、开机常驻、休眠后的恢复都没有在真机上验证。
- 打开同一网络访问后，员工填写端生成的是 `http://<内网 IP>:4181/#…` 链接；派活面板的「打开填写页（同一网络）」接受这种内网地址（`localReplyLink` 只放行 `https`、`127.0.0.1` 和填写端标明 `lan` 的私有 IPv4）。派活消息里只在有公网填写端（`external`）时才带链接，同一网络的链接要老板手动复制。没有在真机上验证。
