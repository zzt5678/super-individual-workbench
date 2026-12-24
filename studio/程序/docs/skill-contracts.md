# 接入与升级

## 经验（lessons）：数据、命令与给其他模块用的函数

本节是第二轮的约定，下文是原有的严格核实接口，继续有效。

### 数据

`state.practice.lessons[]`（旧快照没有这个字段时，`Practice.init` 与 `change()` 会补成空数组；只读页面用 `Practice.lessonsOf(s)` 读取）：

```
{id, on, said(原话 ≤600), kind, title, when, do[], dont[], checklist[], example, tags[], slug?,
 project(''=所里通用), ptype(项目类型), status:'试用'|'已核实'|'停用', verifiedOn?, edited?, drafted?(AI 起草),
 tool?(数值核对工具名), source:{kind, ref, name}, use:{hint, cite, up, down, last, notes[≤20]}, flag?:{on, note}}
```

`kind` 取值见 `Practice.lessonKinds`：数值核对、话术、报价、供应商与材料、节点检查、合同条款、通用做法。旧的技能版本（`practice.skills`）用同一结构读出：`Practice.entries(s)` 返回统一的条目
`{ref:'lesson:<id>'|'skill:<familyId>', src, id, family, kind, title, when, do[], dont[], checklist[], example, tags[], exclude[], project, ptype, purpose, status:'试用中'|'已核实'|'停用'|'待整理', strict:[模型指纹], use, on, said, source, tool}`。
旧技能里开放使用的版本显示为「已核实」，候选显示为「待整理」（不参与匹配）；`strict` 是已对哪些模型严格核实。

### 命令（都走 `change()`，不进统一撤回；经由待确认确认的那一步可以撤回）

| 命令 | 字段 | 提示 |
|---|---|---|
| `sk-note` | `text`（必填，一句话）、可选 `kind title when do dont checklist example tags project ptype source drafted` | 「已记下这条经验，下次相似的活会自动提醒」；同一句话再记：「已经记过这条经验」 |
| `sk-note-edit` | `id` + 任意上述字段；`do/dont/checklist` 可传数组或按行分隔的文字，`tags` 可传数组或逗号分隔 | 「经验已更新」 |
| `sk-note-status` | `id, status:'试用'|'已核实'|'停用'` | 「已标为「已核实」」「已停用，不再自动提醒」「已改回试用中」 |
| `sk-use` | `ref` 或 `refs[≤10]`（`lesson:<id>` / `skill:<familyId>`，其他前缀如 `return:` 会被忽略）、`how:'hint'|'cite'|'up'|'down'|'harm'`、可选 `note(≤300) who project` | 「已记下：这条经验有用」等。`harm` 计一次没用并在条目上留 `flag` |
| `sk-adopt` | `pattern`（行业模板 id） | 「已采用到你的库，可以按你们的做法改」；重复采用：「这份模板已经在你的库里了」 |

待确认里 `kind:'lesson'` 的提议，确认后执行 `sk-note`（不再要求项目）。payload 可写 `text|problem|body, kind, title, when, do|fix, dont|edge, checklist, tags, project, source`。

### 匹配（纯函数，前后端共用）

- `Practice.similar(query, entry, {project, ptype, purpose})` → `{score, ok, why, blocked, hits}`：字二元组覆盖、去掉虚词后的字重合、标题覆盖、标签/别名（整词命中、相近说法、常用口语如「太贵→嫌贵」「院子→庭院」）、本项目与同类项目加权、任务类型不同减分、「有用」「没用」计数加减权。阈值 `Practice.THRESHOLD`（0.3），或任一标签整词出现即命中。排除词（≥2 字）出现且前面不是「不/不只/不仅…」时 `blocked`，自动带入时不用。
- `Practice.findLessons(s, {text, project, limit=5, all=false, kinds}, day)` → `[{e, score, ok, why}]`，停用、待整理和别的项目的条目不出现。
- `Practice.match(v, purpose, goal)` 与 `route()` 改用同一打分。`route(...,'auto',model)`：在相符的条目里取最相符的一条，对当前模型严格核实过的优先，返回 `strict`；没有相符的返回 `mode:'none'`。人工点选（版本 id 或 `~版本 id`）不再被关键词拦下，只在理由里提示。冻结的 `packet.skill` 多了 `strict`；`canRun` 只对 `strict` 不为 `false` 的自动任务检查模型与有效期，所以换模型不影响日常任务。
- 新建任务（`job`，非 `skill:'none'`）时，最多三条相符的经验写进 `packet.lessons` 并拼进任务书「所里的经验」一节，同时计一次 `hint`。

### 给首页派活与验收：`SkillHints`（`src/skill-hints.mjs`，全局名）

- `SkillHints.forWork(state, {text, project}, day)` → `[{id, title, why, checklist:[…]}]`，最多 3 条。`id` 是 `lesson:… / skill:… / return:<任务 id>`；`why` 说明为什么命中（例如「提到「软装清单」 · 本项目的经验」「「立面图」（书墙小宅）退回过」）。
- `SkillHints.forReview(state, workId, day)` → 同样的结构，`workId` 可以是任务 id 或派活单 id。这件活自己退回过时，第一条是「上一轮退回的地方」，清单是各轮退回理由；其余是相符经验的核对清单（「别这么做」写成「没有：…」）和同类活以前的退回原因。
- 都是只读。老板点「写进这次要求」或「这条有用」时，调用方再发 `{type:'sk-use', refs:[id], how:'cite'|'up'}`。
- 已接入：派活与一句话交代的「相关经验」用 forWork，验收弹层的「验收时对照」用 forReview（board.js `reviewHints`）；一句话交代保存时，附进消息的经验发一次 `sk-use how:'cite'`（manager.js `citeHints`）。
- `SkillHints.match(state, text, {limit, project, day})` → `[{id, ref, title, why, body, kind, score}]`：给平台 AI 的提示词用（ai-prompt.mjs 的 `hints`，服务端由 ai.mjs 动态加载本文件）。`id` 对技能是技能族 id，对经验是经验 id。
- 网关（gateway.mjs）的 list_skills / get_skill / match_skills 和 MCP 资源 `studio://lesson/<id>` 也给出经验库里的经验。

### 从平台数据生成候选：`Practice.proposals(s, day)`

返回可直接放进 `inbox-add` 的条目（`source.kind:'rule'`，`kind:'lesson'`，带稳定去重键 `lesson:<类别>:<来源 id>[:轮数]`）。来源：任务每一轮退回理由、派活单退回补充、受阻原因（任务进展与回单「遇到困难」）、晚于截止日 2 天以上的交付、老板的决定（`o-decide` 与「老板决定」的项目记录）、被采纳设计任务的改动、不挂项目的公司事务回单。已在待确认或已清理过的键、已入库的同一来源都会跳过。不直接写库。

### 所里的家底：`DailySkills.overview(s, day)`

`{count, verified, trial, used(被带上+被引用), useful, useless, assets, month(近 30 天新增), recent[≤4], stale(记下 ≥90 天且从没用上), kinds, flagged}`。

### 整库导出：`Practice.exportPack(s)` → `[{path, text}]`

第一项是 `AGENTS.md`（经验目录 + 所里的规矩与偏好），之后每条经验一个文件夹 `<name>/SKILL.md`（Agent Skills 格式：`name` 为小写字母、数字、连字符，≤64 字且不重复；`description` 写适用情况、类型、相关说法和项目范围；`metadata` 带 kind、status、scope、source-rev），数值核对类另带 `references/check.md` 与 `scripts/check.mjs`。路径最多两级，可以直接交给 `archive()` 打包。停用和待整理的不导出。单条导出 `Practice.markdown(v, f, s)` 同步修正：项目写名称不写内部编号，名字可读，带版本元数据，提示连上工作台时优先用 `run_check`。


主理人页面请求可携带 `X-Studio-Time-Zone`，其值是浏览器报告的时区名。服务使用自己的时钟计算该时区下的自然日。缺失或无法识别时回退到工作站本地时区。独立回单入口、后台复盘及模型执行授权始终按工作站时区判断。

以下接口说明以受控工作站为准。免密本机版另用 src/local.mjs 启动，固定回环、同源、无外部模型。数据目录为外层「本机数据」。两个模式保持同样的业务结构。不要给免密版配置任何转发。

日常操作由 src/owner.mjs 处理。新增项目、记事、派工、验收、退回、提交、更新、明日再看以及撤回都写入同一份台账。按任务日志生成的返工经验不需要员工另填表，未自动变成可跨项目使用的技能。

业务 API 前缀为 `/api/v1`，沿用 [原有工作站接入方式](contracts.md)。单用户、两个独立空间。接口在受控工作站运行。没有公开多租户服务。下面列出产品实现，示例数据在 tests 目录，模型替身只用于单元和接口测试。

## 工作站负责执行

| 接口 | 输入和副作用 |
|---|---|
| GET /state | 读取当前空间、修订号、设备当地日期和模型清单。包含提供方 id、title、host、revision、key。key 是配置指纹，不是调用凭据。私人空间另返回 review 和 reviewBlocked |
| POST /change | 传 rev 和 command。新增 past、transfer、outline 及 sk- 系列。新建设计任务使用 job，skill 可为 auto、none、版本 ID 或以 ~ 开头的版本 ID。携带 targetModel 和 inputs。不接受客户端指定的技能正文替代服务端选择 |
| POST /extract | 只发送审阅过的原文摘录请求，传 text 及通用字段。返回原句索引和对应原文，不直接保存原始全文或生成技能 |
| POST /run | 传 job 及通用字段。恢复已冻结的请求，核对项目、授权、模型和预览。成功时原子保存实际请求与答复、版本、修订和时间，等待审核 |
| POST /exam | 传 family、version、project、goal、criteria、locator、inputs、holdout=true 及通用字段。服务端构建同题各组请求，随机执行和展示，整组成功才存入 exams |
| POST /digest | 手动复盘传当前队列 index 及通用字段。服务端重新选择已授权材料。成功后记录建议或候选，不能自动启用 |
| POST /draft | 只兼容旧任务，不允许有专业技能的任务通过它绕过运行留档；必须带 `preview`（与 `instructions(packet)` 完全一致，否则 400），同一任务同时只跑一次，见 [ai.md](ai.md) |

通用字段为 `rev`、`provider`、`confirm: true` 和 `preview`。provider 用模型 ID。preview 必须逐字匹配工作站重算的请求，exam 使用带 role 和 prompt 的完整有序数组。不会将评审依据作为独立字段发给模型。预览后数据变化需重新核对。模型响应只允许文字，单次最长 90 秒。服务运行中同一空间不接受第二次并行模型请求或业务写入。单服务进程内防重，多实例同时指向同一库不在支持范围内。

### 主要业务命令

| 命令 | 用途和约束 |
|---|---|
| sk-record、sk-import | 记录一次结果，或最多 100 条旧案。导入始终待核实。导入文件由页面解析为记录数组，项目可按唯一名称或项目 ID 匹配 |
| sk-quick、sk-dismiss | 留一句话反馈和回访日期，或为证据不足的条目记录原因并移出核实队列 |
| sk-verify、sk-consent | 分开确认事实、公司用途、复盘许可和具体定期目标。已处理材料不能通过重新授权重复发送 |
| sk-create、sk-check | 从核实依据生成候选，保留父版本和模板版本。正反例核对后允许手动试用 |
| sk-grade | 逐稿提交通过、不通过或关键错误，记录评分人和依据。一次提交，揭晓后不能重写 |
| sk-deploy、sk-disable | 按模型指纹启用或暂停。需要门槛通过、有效修订号和主理人明确确认 |
| sk-pause、sk-retire | 暂停整条技能或永久停用单版本。旧稿和依据保留。恢复试用不自动恢复授权 |

工作台保留 `schema=2`，新增可选的 `practice.edition=1`。原项目版首次读取旧库时，程序只在内存补出技能区，后续正常写入时再保存。演示空间可能初始化虚构样例。我的设计所默认不植入任何示例经验。冻结任务使用 `studio.brief/1`，新增 runtime、routing、可选 skill 和 rendered。调用前校验关联版本。新版本改变任务装配和判断规则时，维护者应同步升级 `Practice.runtime`，使受影响的模型授权重新验证。

## 文件分工

- `src/domain.mjs` 负责项目、任务和人员归档。执行时只接受已登记业务命令。
- `src/starter.mjs` 是产品维护的行业模板。修改模板要升级 rev，并运行 `node scripts/export-starters.mjs` 更新便携包。客户从模板另存的版本不会同步被改写。
- `src/quotes.mjs` 负责从原文按行提取证据。`src/practice.mjs` 负责范围、计算、版本、评测、复盘和便携包。
- `src/practice-api.mjs` 负责受控模型执行和运行记录。`src/transport.mjs` 负责外部协议。增加新模型时先保证同样的输入、失败语义与输出结构，不把工作规则迁移进厂商控制台。
- `src/skill-ui.js`、`src/intake.js` 和 `src/response.js` 包括技能、模板、待核实和离线回条。
- `src/snapshot.mjs` 生成新副本，`src/verify.mjs` 在只读连接中检查记录和关联。不会访问模型，也不会发送消息。

## 客户升级清单

1. 给每家客户单独的数据目录、文件存储、模型配置和主理人密钥。技能版默认目录为源码目录同级的 `studio-skills-data`。正式试点建议显式指定客户目录，避免与其他实例重名。不要把客户目录放进 Git。
2. 在你的开发环境修改产品、模板和工具。重新构建和运行合成测试，保留上一个可用版本。发放程序前排除真实数据库、备份、凭据、消息原文、客户资料与回条。若用 Git，跟踪程序和脱敏模板，在客户侧检出已验证的发布版本。当前包不执行拉取或发布操作。
3. 先读取原库摘要并生成全新副本。按 README 的命令另存演练库，演练环境清除模型与复盘配置，使用独立回环端口。核对前后项目和资料数量、原件、一次冻结任务、员工反馈、技能版本和停用结果。仅登记路径的库外文件、模型成本与客户授权需另查。
4. 客户已有正式数据时，在获准维护窗口内暂停写入，再制作最终副本并验证。切换到新程序和新副本，记录切换时间和两边修订号。原库和旧程序保留。切换后已有新写入时不要直接把旧库覆盖回去，先另存两份状态并对账。
5. 工作站配置与真实模型通过后才按客户授权设置定期复盘。确认模型名称、修订号、目标主机、许可范围和恢复方法。不能把未测试的程序直接连到客户的主数据目录上。

检查器覆盖数据库一致性、关键引用、项目和版本关系以及库内附件 ID。只输出数量和版本。它不校验外部路径可达性、文件内容真实性、文字逻辑、授权真实性、外部 AI 是否采用，也不能保证任何旧版本能降级读取新字段。

## 试点限制

服务端把每个空间的业务记录作为一份 JSON 快照保存，附件在 SQLite 独立表。适合单人中小规模试点。资料量大时应先评估数据库增长、页面加载、并发与备份。多人版本应改为规范化的运行与证据表，加访问角色、逐条授权、幂等请求和不可随意改写的审计记录。当前评分只在界面中隐藏身份。主理人持有原始数据，可以查看分组映射。此版不提供独立评审人隔离。
