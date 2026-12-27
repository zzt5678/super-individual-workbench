# 老板工作台 · 技术说明

写给维护者和接手开发的人。老板看的说明在 [../使用说明.md](../使用说明.md)，带新老板上手的清单在 [docs/陪跑手册.md](docs/陪跑手册.md)。

## 1. 形态

2.0 起，内置助手是每个工作台的一部分（`src/brain/`，设计见 [docs/brain.md](docs/brain.md)）：`server.mjs` 在启动时挂上它，不取决于启动器、账号或本机组件。它和老板自己的 AI 共用一套工具、一份数据。整理聊天、验收意见、简报这些不在对话里的事，用的也是它（[docs/ai.md](docs/ai.md)）。`src/desk/` 只剩专线协议和桌面窗口。发行方怎么打包见[发行方说明](../../operator/README.md)。

- 零依赖：只用 Node.js 24 自带模块（含 `node:sqlite`）。没有包管理器、框架和打包器。
- 页面：`src/*.js`（全局作用域）与 `src/*.mjs`（前后端共用的纯函数，构建时剥掉 `import/export`）由 `build.mjs` 按清单顺序拼成一个 HTML；样式同理。新文件要加进 `build.mjs` 的清单。
- 唯一写入口：`src/domain.mjs` 的 `change(state, command, day, id)`。服务端每条已执行命令写进命令日志（谁、何时、什么命令）。内置助手和「可以直接办事」的外部 AI 直接执行命令并留下可撤回的回执；其余外部 AI 和聊天导入只往 `state.inbox`（待确认）里放提议，老板确认后才执行对应命令。
- 乐观并发：前端带 `rev` 提交，服务端在最新状态上重放；冲突时回 409 和最新状态。

## 2. 三种运行方式

| 方式 | 入口 | 说明 |
|---|---|---|
| 本机版（默认） | `studio/打开老板工作台.command`（macOS）/ `.bat`（Windows，未实机验证），或 `node src/local.mjs start` | 管理端 `127.0.0.1:4179`，员工填写端 `127.0.0.1:4181`。启动器用安装密钥换一次性打开链接，浏览器拿到 HttpOnly 会话（30 天滚动）。可在设置里打开「同一网络的手机访问」（`4182`，8 位配对码逐台绑定）。助手在「设置 → 助手」里开通 |
| 受控工作站 | `node src/server.mjs`，配 `STUDIO_KEY`、`STUDIO_DATA`、`PORT`、可选 `STUDIO_STAFF_ORIGIN`（员工填写端公网地址）、`STUDIO_MODELS`（旧式模型配置，供严格核实与定期复盘）、`STUDIO_REVIEW_FILE` | 需要访问密钥登录。公网部署填写端见 [docs/deploy.md](docs/deploy.md) |
| 单文件 / 演示 | `node build.mjs` 生成的离线副本；`node build.mjs --showcase ../演示配图 ../index.html` 生成互动演示 | 数据在浏览器里（演示版只在内存里，刷新恢复）。没有服务端，所以没有助手，只按规则整理 |

启动器、端口、身份与范围、来源校验见 [docs/ops-api.md](docs/ops-api.md)。

### 2.1 两种 AI

| | 谁来做 | 怎么接 |
|---|---|---|
| 内置助手 | 发行方提供的一个模型，页面上没有账号和切换 | 激活码、环境变量，或发行方放进程序目录的配置。四种来源和先后见 [docs/brain.md](docs/brain.md) §7 |
| 老板自己的 AI | Claude Code、Claude 桌面版、Codex 等 | 「设置 → 接入我自己的 AI」。四档权限：只看、提建议、替你整理、直接办事。见 [docs/gateway.md](docs/gateway.md) |

两样都没有时，记录、派活、验收、台账、日程、按规则整理聊天都照常。

不在对话里的那几件事由谁来做，是自动定的，没有开关：助手开通了由助手做；没开通、但接上了能「替你整理」的 AI，就等那个 AI 来领；两样都没有就只按规则。`GET /api/v1/ai/status` 的 `mode` 是现在的结果（`builtin` / `mine` / `off`）。

## 3. 数据与备份

- 数据目录：macOS `~/Library/Application Support/StudioWorkbench`，Windows `%APPDATA%\StudioWorkbench`，Linux `${XDG_DATA_HOME:-~/.local/share}/studio-workbench`，`STUDIO_DATA` 覆盖。内有 `studio.sqlite`（WAL）、`install.key`、`backups/`、`logs/`、`runtime/`（启动器下载的 Node）。旧版程序旁的 `本机数据/` 首次启动时复制过来（不删旧的）。
- 业务数据在库里是明文。不要把数据目录随程序转交。
- 自动备份：启动时、每天、恢复 / 导入 / 迁移前各一份（SQLite 在线备份接口 + 完整校验）；保留近 24 小时最多 12 份、近 14 天每天一份、近 8 周每周一份；可另存一份到指定文件夹（如网盘同步目录）。设置的「数据与备份」可立即备份、恢复、上传备份文件、导入之前导出的 JSON。
- 记录文件自己坏了（磁盘坏道、拷了一半）或者不见了：下次启动时换上 `backups/` 里最近一份校验得过的备份接着开，坏文件里还读得出来的表和公司记录一起搬过来，只有读不出来的那部分停在备份那一刻。坏的文件改名为 `studio.sqlite.damaged-…` 留在原处，经过记在 `damaged.json`，每个浏览器里告诉老板一次用的是哪天的备份、哪部分停在那天。没有备份但公司记录还读得出来，就把读得出来的搬进一个新文件接着开；连公司记录也读不出来才不启动，说明文件在哪、先别删（`datadir.mjs` 的 `rescue`）。
- 磁盘满了、文件夹不让写：保存时说原因，不说「内部出错」；Mac App 打不开时，弹窗里写的也是这个原因（`startProblem`）。
- 模型的配置和密钥不进快照、备份、导出、诊断包，换电脑要重新开通：`brain-model.json`（激活码写入）、`desk-device.pem`（专线的设备密钥）、`brain-calendars.json`（日历订阅链接），都是 0600。旧版留下的 `ai-config.json`、`ai-keys.json` 不再读取，原样留着。
- 只登记了路径的原件、共享盘里的文件需要另外备份。
- 手动校验与复制（目标必须是新的空路径）：

```sh
node src/verify.mjs "<数据目录>"
node src/snapshot.mjs "<数据目录>" ../备份-新目录
node src/verify.mjs ../备份-新目录
```

## 4. 更新

从这一版起，程序文件夹和数据目录分开，换程序不动数据。更新前先在设置里「立即备份」；替换 `studio/程序` 文件夹后双击启动器：同一数据目录但程序版本不同时，启动器用安装密钥关掉旧进程再启动新版。目前没有远程自动更新，升级需要维护人上门或远程操作。

- **旧 `程序` 文件夹里有这位客户自己的文件时，要一起搬进新的 `程序` 文件夹，再双击启动器**：`brain-model.local.json`（助手的开通信息）、`conversation.local.json`（专线）。新程序里没有它们，漏了的话，助手会显示「还没有开通」。客户自己贴进去的激活码在数据目录里，不受影响。
- 换下来的旧程序文件夹移到 `studio` 外面再留着。Windows 的启动器按内容找程序文件夹，旁边留着两份，可能打开旧的那份。
- 1.6 的对话和当时放进资料库的图纸，原来存在数据目录的 `assistant.sqlite` 和 `agent-state/documents.sqlite` 里。第一次用 2.0 打开时放进现在的对话列表（`datadir.mjs` 的 `bringEarlier`），只做一次，旧文件不动。
- 1.8 及更早的启动器叫「打开设计所工作台.command」（Windows 是「打开设计所工作台.bat」），换好以后可以删掉；留着也能用，打开的是同一个工作台。

### 从 1.2 升级（数据还在程序旁边的那一版）

1.2 的数据在 `studio/本机数据`（和 `程序` 并列，在 `studio/` 里面），1.2 也没有「立即备份」。所以第一次升级要这样做：

1. 先关掉 1.2（双击「关闭本机服务」），把 `studio/本机数据` 整个复制一份到别处（U 盘或另一个文件夹）。这就是这次升级的备份。
2. 只替换 `studio/程序` 文件夹和 `studio/` 下的启动器文件（`打开老板工作台.command`、`关闭本机服务.command`，以及新增的两个 `.bat`），`studio/本机数据` 原地不动。**不要在 Finder 里用新的 `studio` 文件夹整个覆盖旧的**，那样会把 `本机数据` 一起删掉。
3. 双击「打开老板工作台」。新版在默认数据目录还没有库时，会从 `程序/../本机数据` 复制（不移动）到新位置，另存一份迁移前备份，在旧文件夹里留一个「已迁移到新位置.txt」。
4. 确认迁移已经记录：默认数据目录里有 `migration.json`（`GET /api/v1/ops/status` 的 `migration` 字段也会写出来源和时间），首页能看到老板的项目和同事。确认无误后再考虑删旧文件夹。

注意：只迁移一次，而且只迁进**还没有记过东西**的新位置。如果先把新版放在别的文件夹里双击过，但什么都没填，把它挪回来再双击就会迁移，那个空库改名为 `studio.sqlite.empty-…` 留在原处。已经在新版里选过行业或记过任何一件事的，不会自动迁移；只填了公司名的仍会迁移，刚填的名字会换成旧库里的；这时先关掉服务，把默认数据目录里的 `studio.sqlite`（及 `-wal`、`-shm`）移到别处留着，再双击启动器，之后在新版里记的那些要重新补上。

## 5. 模块地图

| 领域 | 文件 | 文档 |
|---|---|---|
| 领域命令、首页计数、待确认、长期记忆 | `domain.mjs`、`owner.mjs`、`dispatch.mjs`、`inbox-ui.js`、`memory-ui.js`（技能库里的「长期记忆」） | [docs/inbox.md](docs/inbox.md) |
| 服务端、存储、备份、身份 | `server.mjs`、`http.mjs`、`store.mjs`、`backup.mjs`、`access.mjs`、`datadir.mjs`、`local.mjs`、`pwa.mjs`（图标、清单、脚本哈希策略）、`delta.mjs`（增量回应）、`attachments.mjs`（附件规则） | [docs/ops-api.md](docs/ops-api.md) |
| 员工填写端 | `receipt-host.mjs`、`employee.mjs` | [docs/dispatch.md](docs/dispatch.md)、[docs/deploy.md](docs/deploy.md) |
| 内置助手 | `brain/`（`agent` 一轮对话、`loop` 工具循环、`model` 与 `link` 模型客户端、`tools` 工具、`prompt`、`memory`、`packs`、`routines`、`sources`、`session` 存储、`api` 接口、`workshop*` 工作间、`machines` 多台设备、`skills` 带文件的做法、`eyes` 看图认字、`pdf` 出文件）、`packs/*.json`、`assistant.js` | [docs/brain.md](docs/brain.md) |
| 公司档案、日程、台账 | `company.mjs`（前后端共用）、`ics.mjs`、`company-ui.js` | [docs/brain.md](docs/brain.md) §3 |
| Word、Excel、PDF、幻灯片读写 | `office.mjs`、`sheets.mjs`、`letters.mjs`、`slides.mjs` | [docs/brain.md](docs/brain.md) §4 |
| 助手顺手做的事（整理聊天、验收意见、简报、问一句） | `ai.mjs`、`ai-prompt.mjs`、`ai-ui.js` | [docs/ai.md](docs/ai.md) |
| 等老板自己的 AI 来领的活、AI 起草的说明 | `queue.mjs`、`my-ai.js`（全局 `MyAI`） | [docs/gateway.md](docs/gateway.md) §10 |
| 对接网关（MCP / REST） | `gateway.mjs`、`mcp.mjs`、`mcp-stdio.mjs`、`tokens.mjs`、`context-pack.mjs`、`connect-ui.js` | [docs/gateway.md](docs/gateway.md) |
| 聊天记录与往年资料导入 | `chat-parse.mjs`（前后端共用的解析与规则提取）、`chat-import.mjs`（服务端分批与原文存储）、`chat-ui.js`（三步向导、设置分区「导入聊天记录与资料」）、`watch-ui.js`（设置分区「聊天记录文件夹」） | [docs/import.md](docs/import.md) |
| 技能库、经验、行业模板 | `practice.mjs`、`starter.mjs`、`skill-hints.mjs`、`daily-skills.mjs`、`skills-home.js`、`skill-ui.js`、`intake.js` | [docs/skills.md](docs/skills.md)、[docs/skills-home.md](docs/skills-home.md)、[docs/skill-contracts.md](docs/skill-contracts.md) |
| 页面外壳、设置、表单、所名 | `shell.js`、`settings.js`、`forms.js`、`form-core.mjs`、`ui-core.mjs`、`brand.js`（所名与颜色，服务版存在 `/api/v1/brand`） | [docs/ui-contracts.md](docs/ui-contracts.md)、[docs/forms.md](docs/forms.md) |
| 上手引导与演示导览 | `onboarding.js`、`onboarding.css`、`showcase.js`、`showcase.css` | 本页第 6 节 |

## 6. 上手引导与演示导览

- 第一次打开（浏览器里没存过 `owner.space`）直接进「我的记录」，空库时首页就是这张引导卡；只有明确切到过示例（存了 `owner.space=demo`）才停在示例数据。卡片底部有「先看看示例」。
- `Onboarding.shouldShow(state)`：只在「我的记录」（`space==='private'`）、非演示页、不是配对的手机时为真；空库（没有项目、在岗同事、事项、资料、派活、随手记、未处理的待确认、经验、日程、台账和行业包，公司档案里也没写行业），或者引导已开始但没填完 / 没跳过。进度存在浏览器的 `studio.onboard.v1`。
- 只有一张卡，三样：公司或店叫什么（`brandWrite`）、做哪一行（写进公司档案，选现成的行业时可以同时装入那个行业包）、助手怎么称呼你（`brain/prefs`）。「好了，去见助手」直接打开对话，没开通时先在那里填激活码，第一句话已经写好；「先跳过」整个跳过。单文件版没有称呼这一项，填完停在首页。
- 填完后首页最下面出现「接下来试试」：交代一件事 / 记一条经验 / 看看现成的经验，按记录判断做没做过，三件都做过或收起就消失。
- 设置里的「上手引导」分区（在「其他」里，order 15）：重新填一遍、把收起的卡片放回首页；演示页里是「重看导览」。
- `Onboarding.tour(steps)`：用页面上真实的元素做高亮步骤（`find()` 找元素、`before()` 先切到对应页面、`actions` 额外按钮）。Esc 或「跳过」结束，←/→ 翻步；手机上说明卡贴底（目标在下半屏时贴顶）；系统设置减少动态效果时不做平滑滚动和过渡。
- 演示页第一次打开自动走一遍（`showcaseFirstRun`，记在 `studio.tour.v1`），之后从左下角「示例数据」或设置重看。
- 页面接线：`app.js` 的 `draw()` 首页走 `Onboarding.home(plainHome)`，`action()` 把 `ob*` 交给 `Onboarding.act`，`boot()` 首次绘制后调 `Onboarding.afterBoot()`。

## 7. 行业模板

- 都在 `src/starter.mjs`，技能库「行业模板」里点「采用」即变成公司经验（命令 `sk-adopt`，来源记为 `{kind:'template', ref:'<id>@<rev>', name:'行业模板'}`，同一份不能重复采用）。
- `Starters`：4 份带数值试算或判断方法的模板（餐区净距、模型尺度、材质主次、借景视线），被技能的匹配和「从旧案提炼」共用。
- `IndustryLessons`：16 条设计所常用做法（量房、首次沟通、报价分项、变更单、材料下单、签样、开工交底、隐蔽工程、定制柜复尺、节点验收、尾款前验收、交付资料、客户周报、客户改主意、效果图改稿、付款节点），已是经验结构 `{id, kind, title, text, when, do[], dont[], checklist[], tags[], rev}`，采用后原样成为经验。页面上收在「再看 16 条行业常用做法」里，只有设计装修公司看得到，别的行业看到的是「看看行业包」，「看看」（`slTpl:<id>`）先读全文。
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
