# 领域接口说明：一句话预填、回单、撤回、待确认与长期记忆

面向下一轮的前端与网关实现者。所有写入都走 `change(state, command, day, id, via)`（`src/domain.mjs`），命令失败会抛出中文错误，可以直接展示给老板。`via` 默认是 `'老板登记'`；助手起草的、外部 AI、聊天导入请传自己的名字（如 `'助手'`、`'外部助手 · Codex'`、`'聊天导入'`），这类来源只能用 `inbox-add`，其余需要老板确认的命令会被拒绝（文案「这一步需要老板本人确认」）。

每次成功的命令都会在 `state.changes[0]` 留一条记录：`{id, on, msg, project, task, owner, settled?, files?, via?}`。

- `msg`：给提示条用的一句话。
- `settled`：沉淀说明（UX-20），有值时在提示条里多显示一行，例如「已留下 1 条『上次为什么改』…」「交付文件已存进设计库，所内可以复用」。
- `files`：撤回时被删掉的资料对应的附件 id 列表。服务端可以据此清理附件表里已无引用的文件。
- `via`：非老板来源时才有。

旧快照缺字段时，`change()` 会先调用 `fill(state)` 补上 `inbox / inboxSeen / memory / voided / undo` 五个空数组。只读页面如果要在任何命令之前读这些字段，也可以自己调用 `fill(structuredClone(s))`。

---

## 1. 一句话预填（FE-1、FE-9、FE-10、UX-10、UX-13）

### `Owner.infer(state, text, day)` → 对象

| 字段 | 说明 |
|---|---|
| `owner` | `'self'`、员工 id 或 `''` |
| `project` | 项目 id 或 `''` |
| `due` | `YYYY-MM-DD` 或 `''` |
| `echo` | 可回显的日期，例如 `12月30日 周三`；跨年写成 `2027年1月5日 周二`；今天、明天、后天会加括号，例如 `12月21日 周一（明天）` |
| `summary` | 整句回显，例如 `已识别：橙鹿 · 书墙小宅 · 12月30日 周三`。没识别出东西时为 `''` |
| `issue` | 要老板处理的提示（有值时 owner 或 due 会留空），见下表 |
| `note` | 不阻断的说明，例如 `「上周三」已经过去，没当作截止日`、`「下周」没说周几，先按12月25日 周五算` |
| `title` | 稳定标题，已去掉人名、相对日期和项目名，例如「灰鲸明天把光影庭院的餐厅图给我」得到「餐厅图」。认不出时为 `''`，前端可以退回用原话的第一行 |
| `said` | 原话，建任务时另存 |
| `people` | 提到的员工 id |
| `unknown` | 像人名但没认出的称呼，例如 `['小白']` |
| `suggest` | 句子像变更或说明时，owner 和 due 会清空，这里保留原来识别到的 `{owner, due}`，界面可以给一个「改回派活」按钮 |

`issue` 可能的文案：

- `「小蓝」可能是蓝雀或蓝狐，请选一位`
- `提到了几位同事（橙鹿、蓝雀），请选一位负责人`
- `没认出「小白」是谁。选一位同事，或在同事资料里加上这个称呼`
- `还提到了「小白」，没认出是谁，请确认负责人`
- `看起来像变更或说明，先记下来。要派活可以在下面选人`
- `提到了几个项目，请选一个`
- `提到了几个日期（12月21日 周一、12月22日 周二），请核对`
- `「2月30日」不是有效日期`
- `「本周一」已经过去了，请核对`
- `没认出日期，请在下面选一下`

建议界面：把 `summary` 和 `note` 放进 `#entryHint`；`issue` 有值时，按钮不要悄悄变成「记下来」，而是保留按钮文案并显示提示。

### `Owner.when(text, day)` → `{due, echo, issue, note, hits}`

表驱动的日期识别，可以单独用于其他输入框。支持这些写法：

- 今天、明天、后天、大后天、今晚、明早
- 周X、星期X、礼拜X、本周X、这周X、下周X、下下周X、周末、下周末
- 下周、本周（没说周几时先按周五算，并给出 note）
- X号、X日、X月X日、M/D、M.D、下个月X号、明年X月X日、2027年X月X日、中文数字
- N天后、N天内、两周内
- 月底、下月底、月初（先按5号算）、月中、年底
- 下班前、下午、晚上：句子里没有其他日期时按今天算

不当作截止日的写法：

- 「上周X」「每周X」：不当截止日，并给出 note
- 「尽快」：给出 note
- 「说明天花板」「如今天」这类词语里的「明天」「今天」：不识别

没写年份的月日早于今天、且落到明年后在 11 个月以内的，自动算到明年；否则按「已经过去」处理。

`hits` 是每个命中的 `{text, index, length, kind, date?, note?}`，`kind` 取值为 `due / guess / past / repeat / bad / weak / vague`。

### `Owner.echo(date, day)`、`Owner.callNames(person)`

`callNames` 返回 `{own, derived}`：`own` 来自姓名、昵称和 `aliases`；`derived` 是自动推出的称呼，例如蓝雀会推出「小蓝」「老蓝」「蓝哥」「蓝工」「蓝总」「雀哥」「阿雀」，青松鼠会推出「松鼠」。

### 员工称呼（别名）

称呼存在 `people[].aliases: string[]` 上，最多 12 个，每个至少两个字，不能和其他在岗同事的姓名或称呼重复。

- `{type:'staff', id?, name, role?, aliases?}`：新增或修改同事，可以同时写称呼。`role` 现在可以不填，默认「未设岗位」。
- `{type:'alias', id, aliases}`：整体替换称呼。
- `{type:'alias', id, add?:[], remove?:[]}`：增加或删除称呼。
  - 成功：`以后写「小蓝」也能认出蓝雀`
  - 失败：`「小蓝」已经是蓝狐的称呼`、`称呼至少两个字`、`「白总」已经是老板自己的称呼`

第六轮（SPEC3 2.1）加了组、上级和老板本人的称呼，都是老板手动和 AI 提议共用的命令：

- `staff` 多两个可选字段：`team`（组或部门名，30 字内）、`lead`（上级：同事 id 或名字，老板写 `self`）。不写就不动，写空字符串就清掉。上级不能是自己，也不能顺着上级一路绕回自己（「上级绕回到自己了，请换一位」）。旧数据没有这两个字段照常用。
- `{type:'self-alias', add?:[], remove?:[], aliases?:[]}`（新）：老板本人在聊天里的称呼，存在 `state.selfAliases: string[]`（最多 20 个，每个至少两个字，不能是在岗同事的名字或称呼）。可以撤回。现有实现里只有服务端导入表 `chat_names` 记「这个昵称是我」，它不在快照里、离线版没有，所以另加了这个字段；`fill` 给旧数据补空数组。
- `project` 多一个可选字段 `client`（客户，60 字内，空字符串清掉）。
- 离岗仍用 `{type:'transfer', id, next, confirm:true}`。撤回离岗时，这一步会把人放回在岗，所以他原来的事可以还给他（以前会被「原负责人已离岗」挡住）。
- `usedBy`：被别人当作上级的同事，撤回「新增他」那一步会被挡住。

### 谁是谁：`knownName(state, name)` → `'self'` | 同事 id | `'outside'` | `''`

纯函数（`domain.mjs` 导出，单文件版里是全局名），规则解析和导入时统计「不认识的称呼」用同一个：

1. `我 / 我自己 / 老板 / 老板自己 / 老板本人 / 本人 / self` 或 `selfAliases` 里的 → `'self'`；
2. 在岗同事的姓名、昵称、称呼（`Owner.callNames().own`）只对上一位 → 他的 id；对上几位 → `''`（说不清是谁，要 AI 提 alias）；
3. 在岗同事的派生称呼（小蓝、雀哥……）只对上一位 → 他的 id；
4. 离岗的同事同样按 2、3 认（旧聊天里还会出现）；
5. 长期记忆里登记过的外部联系人（`memory[].contact.name / aliases`）→ `'outside'`；
6. 都不是 → `''`。

`personOf`（提议里的负责人、上级）也认 `selfAliases`。

### 建任务

`{type:'o-entry', body, owner?, project?, due?, title?, jot?}`

- 不传 `title` 时自动生成稳定标题；原话存进 `task.said` 和 `task.description`。
- `owner:'self'` 且不填项目时，记成老板自己的待办（不挂项目），存进 `office.jots`，字段为 `{todo:true, due, title}`，提示「已加入我的待办」。用 `{type:'o-tidy', id}` 标记办完或放回，提示「这条待办已办完」或「已放回我的待办」。
- `Owner.summary(s,d)` 多了两个字段：`todos`（全部未办的待办）和 `mine`（今天到期、已逾期或没设日期的待办）。

派活消息（`Dispatch.message`、`Dispatch.broadcast`、`Dispatch.bundle`）照老板的原话发，不改日子，也不删前后半句，只去掉开头叫本人的那个名字。名字后面不像在叫他的（「橙鹿、蓝雀明天去…」「李娜老师…」，或者员工白云的「白云大厦的钥匙」），整句原样发，前面也不再加称呼。另外补的只有这几样：

- 话里说「周几」的，后面注明是几号：「周五前给我（周五是1月1日）」。
- 隔天才发的，注明是哪天说的：「（12月28日说的，「明天」指12月29日）」。说话那天存在 `heard`；待办转给员工时从记下待办那天算。
- 截止日：原话没说到日子就写「最晚1月6日交给我」；老板后来改过，就写「交的日子以1月6日为准」；已经过了就写「原定…，已经晚了」。原话自己说清楚了，不再另写。
- 原话里有几个日子时，截止日先取最后一个要交的日子（`Owner.infer().latest`），请老板核对。看不出日子的先记明天，派活单上带 `guess:true`；话里另外提到时间的（「年前」「每周五」「等客户确认了再发」），只发原话，不把这个明天告诉员工，也不拿它催人。
- 换了负责人，原话里还有「你上次做的」这类说给上一个人听的，写明「这件事原来是跟橙鹿说的，请你接手」。
- 退回重做的，发给原来那个人的是「麻烦再改一下」和要改的内容，不把第一次的要求再说一遍，也不说他晚了；退回的话里没说哪天要，就写上截止日。换了人做，才连原来的要求一起发。退回后又改了日子，要改什么照样写着。
- 只改了标题的：新标题是改字（主卧 → 次卧），要求里的同一处跟着改；只是缩短，要求不动。

---

## 2. 回单：原话、旧编号、过期（UX-2、UX-16、FE-12）

- `Dispatch.plain(item, text, day, owner=false)`：返回 `{blocked:false, plain:true, answers:{result:text}}`。
  - `owner=true` 时不检查是否过期，也不要求原话里不带编号。
  - 用 `plain:true` 提交 `d-reply` 时，其他字段都可以空着；`Dispatch.brief` 会把整段显示成「交回内容：…」。验收和稍后验收都不会被拦。
- `Dispatch.match(state, text, day)` → `{status, item, message, action}`

| status | 含义 | action | message 示例 |
|---|---|---|---|
| `plain` | 原话里没有编号 | `d-record` | （空） |
| `ok` | 编号和当前一轮一致 | `d-reply` | （空） |
| `old` | 旧一轮的编号 | `d-record` | 这是第 1 轮的编号，现在是第 2 轮。可以直接记下到这件事上。 |
| `expired` | 派活单已过期 | `d-record` | 这张派活单已过期。可以直接记下，不受过期限制。 |
| `received` | 已经交回过 | `''` | 这件事已经交回过了，打开核对就行。 |
| `closed` | 已验收或已撤回 | `''` | 这件事已经验收收好…或已撤回…，要补充可以记一条随手记。 |
| `unknown` | 没找到这个编号 | `d-record` | 没找到这个编号对应的事。选一下是哪件事，直接记下。 |

- `Dispatch.normalize(text)`：把半角括号、全角括号、少空格、小写编号、行首序号、项目符号都统一成标准格式。`parseReply` 内部已经调用；标签后面的冒号前允许有空格。
- **直接记下**：`{type:'d-record', id, text, blocked?, acceptNow?, file?, filename?}`
  - 只限老板本人，其他来源会被拒绝：「只有老板本人可以直接记下」。
  - 只要派活单还在等回复就能记，不管是否过期、编号是否对得上。不走服务端针对 `d-reply` 的过期检查。
  - 结果：`submission.direct=true`、`plain=true`，状态变为待验收；带 `acceptNow:true` 时直接验收。
  - 提示：「已记下对方的回复，等你验收」或「已记下并验收」。

---

## 3. 已发出 / 已催（UX-3）

派活单（`dispatch.work[]`）新增字段：`sent`（日期，`''` 表示还没发）、`sentTime`（`'HH:MM'`）、`nudges:[{on,time}]`。退回补充、换人、重新生成都会把 `sent` 清空，因为要重新发一次。

- `{type:'d-mark-sent', id, time?}`：标记已发出，提示「已记下：消息已发出」。
- `{type:'d-mark-sent', id, undo:true}`：改回还没发。
- `{type:'d-nudge', id, time?}`：记一次催促，提示「已记下：今天催过 2 次」。没标过已发出时，会顺带记成已发出。
- 任务上同样有：`{type:'o-mark-sent', id, time?, undo?}`、`{type:'o-nudge', id, time?}`，对应字段 `task.sent / sentTime / nudges`。这些不写进任务日志，不会打断「明天再看」。
- `Dispatch.inbox(s,d)` 多了 `unsent` 和 `sent` 两个列表（都只含 waiting 状态的派活单）。
- 时间格式不对时提示「时间格式应为 14:05」。

---

## 4. 作废、改负责人（UX-12）

- `{type:'o-cancel', id, reason?}`
  - 任务从 `state.tasks` 移到 `state.voided`，带上 `voided:{on, reason}`。
  - 首页、统计、员工记录都不再计入；挂在它上面的派活单自动撤回。
  - 提示「已作废，可以在『已作废』里恢复」。`Owner.voided(s)` 返回已作废列表。
- `{type:'o-restore', id, owner?}`
  - 恢复原进度。原负责人已离岗时要传 `owner`，否则提示「原负责人已离岗，请选一位新的负责人」。
- `{type:'o-edit', id, title?, body?, project?}`：改一件没办完的事的标题、要求或所属项目（第五轮新增，「改一件事」的提议确认后用它）。日志动作 `edit`。三样都没变时提示「标题、要求和项目都没有变」。可以撤回。
- `{type:'d-edit', id, due?, title?, body?}`：改还没交回的派活单的约定日期、标题或要求；编号和填写页不变，约定日期往后挪时填写页的有效期跟着延长。已发出的会提示「记得告诉对方」。
- `{type:'o-assign', id, owner?, due?, note?}`
  - 轻量改负责人或截止日，理由可以不填。
  - 换人后状态回到待接单，提示「改为紫兔负责，消息尚未发送」。
  - 等验收的任务不能改：「这件事等你验收，先验收或退回」。两项都没变时提示「负责人和日期都没有变」。
- 旧的 `progress` 命令里，`note` 也改成了选填（重新打开时默认写「重新打开」）。
- 派活单撤回：`{type:'d-close', id, reason?}`。

---

## 5. 统一撤回（UX-5、FE-13）

老板的每条命令都会在 `state.undo`（最近 20 条）里记下它改过的记录（改前快照），以及改后的指纹。以下命令不进撤回记录：明天再看、已发出、已催、收起待分派、设计任务、`inbox-add`、`inbox-withdraw`、`ai-note`、清理待确认、`sk-*`。（经待确认确认的已发出、已催、技能使用，作为「确认这条提议」整步可以撤回。）

- `{type:'undo', key}`：`key` 是当时那条 `changes[].id`。
- `{type:'o-undo', id:taskId, key}`：旧写法，仍然可用，另外会校验这一步确实属于这件任务。
- 撤回条件：当时改过的记录之后没有再被改过。否则提示「这件事后来有了新进展，请打开查看」。还可能遇到：
  - 「这一步已经撤回过，或者时间太久，没法撤回了」
  - 「原负责人已离岗，请重新安排」
  - 「这份资料已被引用，先取消引用再撤回」
  - 「这个项目后来又用上了，先撤回后面那几步」「这位同事后来又用上了，先撤回后面那几步」（DAT-1：这一步新建的项目或同事，后来被任务、资料、动态、派活、经验等引用时）
  - 「撤回后会有记录对不上（…），先撤回后面那几步」：兜底检查。撤回后的数据用 `brokenLink(s)` 再查一遍（和备份检查 `auditState` 同一套关联规则，不查附件），查出问题整步不生效。撤回前就已有问题的旧数据不受这条限制。
- 撤回会把当时新增的资料、项目动态、派活单记录一起删掉，不会留下孤儿引用。被删资料的附件 id 写在 `changes[0].files`。
- 选择器：`undoList(s, {task?, work?})` → `[{id, on, type, label, task, work, can, why}]`。任务详情或派活卡片可以常驻一个「撤回上一步」按钮：取 `undoList(s,{task:id})[0]`，`can` 为假时把按钮置灰，并显示 `why`。

---

## 6. 复用范围（FLY-7、UX-14）

- 验收自动入库的交付件（`o-result` 带文件、`d-accept` 带文件或资料类）默认 `rights:'内部复用'`。
- `scopeLabels`：`{'内部复用':'所内可复用', '仅供参考':'仅供参考', '禁止复用':'不外发（仅限本项目）'}`。界面上用这里的说法，存储值保持不变。
- `{type:'asset-scope', id, rights}`：直接改范围，不产生新版本，记录写进 `asset.scopeLog`。
  - 成功：「已改为『所内可复用』」
  - 失败：「复用范围没有变」「还有其他项目在引用这份资料，先取消引用」（改成不外发时）

---

## 7. 统一查找与首页计数（UX-1、UX-6、FE-3）

### `Dispatch.find(state, {text?, owner?, project?, code?, self?}, day)` → 列表（按匹配度排序）

同时查任务（未完成、默认不含老板自己的）和不挂任务的派活单（等回复、待验收、遇到困难）。`text` 可以直接塞对方的原话：里面的人名或称呼、项目名、回单编号、关键词都会参与打分。

每一行的字段：

```
{ref:'task:t2'|'work:xx', kind, id, title, owner, ownerName, project, projectName,
 status, due, code, said, work, score,
 record:{type:'o-result'|'d-record', id}|null}
```

- `status` 是给人看的说法：还没发、等回复、等对方、待验收、遇到困难、进行中、受阻、待接单。「等对方」是聊天里别人答应、老板确认过的事（派活单带 `wait`，见下面 `d-wait`）；外部的人（客户、供应商）答应的，`owner` 为空、`ownerName` 是对方的名字、另带 `outside:true`。
- `record` 告诉「收回单」应该用哪条命令把这段话记进去；为 `null` 表示现在不能记（已经在等验收）。

### `Dispatch.home(state, day)` → 首页计数的唯一来源

```
{items, sections:{review, blocked, decide}, owed:[...],
 counts:{title, review, blocked, decide, avail, waiting, unsent, promised, poke, late, held, inbox},
 badges:{dispatch, inbox}}
```

- `owed`：「谁欠我东西 / 派出去的活」——派出去还没交回的任务和派活单，加上「等对方」，去掉已经在上面三个分区里的（逾期、受阻的不重复）。每行是 `Dispatch.find` 的行再加 `{sent, days, quiet, nudged, late, wait, resend, unsent, silent, poke, note}`：`sent` 是发出（等对方是对方答应）的日子，`quiet` 从最后一次催办算起，`poke` 为真即「该催了」（发出或答应两天以上、两天内没催过），`note` 是一句话说明（「发出 3 天没回，该催了」「对方答应 2 天了」）。排序：还没发的在前，然后该催了的，然后按发出日子。
- `counts.waiting = owed.length`（首页「N 条等交回」），`unsent` 是其中还没发的，`promised` 是其中「等对方」的，`poke` 是其中该催了的。首页副标题、「派出去的活」面板、派活页的「等交回」、网关 `get_today`、两种今日简报都从这一份数出来，有一条测试在同一份数据上核对它们相等（`tests/waiting.test.mjs`）。派活页的「等你处理」就是 `sections.review` 加 `sections.blocked`，栏头写「待验收 N · 卡住了 M」，和首页的「等你验收」「进度受阻」对得上。
- `Dispatch.owed(state, day)` 是不去掉分区的完整清单（「问一句：谁欠我」用它），`Dispatch.nudge(state, work, day)` 是「催一下」的那句话，前后台和网关 `draft_message` 共用。

- `review`：等你验收，包括任务和不挂任务的派活单回单。
- `blocked`：进度受阻或逾期，包括不挂任务的派活单遇到困难、逾期没回。
- `decide`：你来决定，包括自己的事、明天再看到期的事、自己的待办。
- 每个 item 的字段：`{ref, kind:'task'|'work'|'todo', id, title, owner, project, projectName, due, state, work, section}`。
- 每个数字的说法在 `Dispatch.countNotes` 里（`title / review / blocked / decide / waiting / unsent / promised / poke / late / avail / held / inbox` 各一句），网关和文档直接用它，不要自己再写一遍。`counts.late` 是 `owed` 里已经过了截止日的条数，和每行的 `late` 同一口径（以前数的是派活单里过期的，和条目对不上）。`avail` 是还没派出去的待分派来源（工作反馈、待核实经验、要补的资料），`held` 是点了「明天再看」暂时收起的事。
- 标题只用 `counts.title`，它恒等于三个分区卡片数之和（有测试保证）。「另有 N 条可以派出去」用 `counts.avail`，「N 条还没发」用 `counts.unsent`，「有 N 条待你确认」用 `counts.inbox`。员工页「工作分派」角标用 `badges.dispatch`。

---

## 8. 待确认（state.inbox）与长期记忆（state.memory）

### 数据

```
inbox[]: {id, at, source:{kind:'chat'|'ai'|'agent'|'rule', name, ref}, kind, payload,
          quote(≤200字), speaker, when, confidence(0-1), status:'open'|'accepted'|'rejected',
          decidedAt, result:{type,msg,doc,project}|null, key, via, reason?, error?}
memory[]: {id, text(≤500), tags[≤8], weight:1|2|3, source:{kind,name}, at, edited?}
inboxSeen[]: 已清理条目的去重键（最多 5000 个）
```

提议检查（`inboxCheck`）除了缺信息，还比「确认后会执行的那条命令」：和待确认里 open 的同种提议一样的、项目里已经记过的决定或客户要求、长期记忆里已有的、已有同一件没办完的事，都不入账并说明（`inboxSame`，第五轮盲测 A-F4）。

`kind` 有 18 种。前 9 种是「记一件新事」：`task / waiting / decision / requirement / lesson / person / project / asset / memory`；后 9 种是「改已有的事」（导出常量 `inboxChangeKinds`）：第五轮的 `review / update / mark / result / skill-use / case`，第六轮的 `person-update / alias / project-update`。全部在 `inboxKinds` 里，来源见 `inboxSources`。

每条另有 `by`：是谁提的。网关传连接（令牌）id，不取 AI 自己写的值；没传时等于 `via`。只有同一个 `by` 能撤回（`inbox-withdraw`）。

```
aiNotes[]: {id, kind:'brief'|'review', key, text, first?, suggest?, reason?, by, at, on}   最多 60 条
```

### 命令

- `{type:'inbox-add', items:[{source, kind, payload, quote?, speaker?, when?, confidence?, key?}], by?}`
  - 一次 1 到 200 条，任何来源都可以调用。`by` 写进每一条（见上）。
  - 去重键：没给 `key` 时，按 种类、来源 ref、payload、原话 算一个指纹。已存在或已清理过的键会跳过。
  - 提示「有 2 条待你确认，1 条重复已跳过」。原话超过 200 字会被截断。
- `{type:'inbox-accept', id, patch?}`
  - 只限老板本人。把 `payload` 和 `patch` 合并后，映射成现有命令执行（见下表）。
  - 失败时整条不生效，提示「没能确认：<原因>」。成功提示「已确认：<原命令的提示>」。
  - `patch.newProject:'示例壹号'`（JRN-2）：先建这个项目，再把这条挂到新项目上，两步在同一条命令里，任何一步失败都不生效。已有同名项目时提示「已经有『X』这个项目，直接选它」。`inboxNewProject(s, item)` 给出提议里写了、库里还没有的项目名，「改一下」的项目下拉据此多一项「新建项目：X」。
- `{type:'inbox-accept-high', min?=0.8, group?}`
  - 把握不低于 `min`、并且 `inboxBulkSkip(s, item, day, min)` 为空的才确认，逐条执行；失败的那条留在待确认里，并带上 `error`。
  - 派活（`d-send`）的提议没写截止日时，派活单照旧先按明天记，但预览那一行不写日期，另给提示「没写截止日，先按X月X日 周X记，请核对」（不进一键确认），免得老板以为日期是聊天里说的（dfix2）。
  - 指向已作废的事时说「「<事情的标题>」已经作废了」，不带内部编号；内容不是对象（`payload` 为 null、数组、字符串）的旧数据预览是「这条现在看不了，请放弃后让 AI 重提」，确认不了（dfix2）。
  - 规则从私聊里读派活：聊天对象就是负责人（「你…」一律是他）；句中只是提到别的名字，或是「就这么定」「有空的话」这类，把握在 0.6 及以下；群里叫名字（开头、或「让/叫/请/麻烦X」）照旧（dfix2）。
  - 标题：负责人不是开头称呼的那个人时（「金哥，把柜子深度改成450」派给小棕），称呼留着；第一句只是「你…」「不用…」「别…」时整句留着；去掉「发你」「周五前」这类尾巴后只剩「我…」或半截（「我尽量这」）时，回到原句（dfix2）。
  - 不会被一键确认的（AIS-1、SEC-2、JRN-12）：长期记住、同事、经验三类；预览确认不了的（缺项目、认不出人）；内容超过预览长度的（`preview.cut`）；带日期提醒的（`preview.warn`，截止日已经过去、交付日期是按今天补的）。
  - 提示「已确认 3 条，1 条还缺信息，留在待确认里，2 条要你逐条看过再确认」。
  - 外部助手（`agent`）提的一律不进一键确认，旧数据里把握写得再高也一样（CVB-4）。
  - `group:'chat|往年项目清单'`（CVB-4，取 `inboxGroups` 给的 `key`）：「这一组全部确认」，只看这一组，不看把握高低，其余规则同上（`inboxBulkSkip(s, item, day, 0)`）。组已经没有待确认的条目时提示「这一组已经处理完了，请刷新」。
- 来源是助手（`ai`）或外部 AI（`agent`）的提议，把握在放入时压到最多 `AI_CAP`（0.7）。聊天导入里模型整理的条目在 `ChatParse.merge` 里同样压到 0.7，只有规则也找到同一件事时才取两者较高的；说话人一律以原文那一行为准。
- `{type:'inbox-reject', id, reason?}`：提示「已放弃这条提议」。
- `{type:'inbox-withdraw', ids:[...], by}`（第五轮）：AI 撤回自己提的、老板还没处理的提议。任何来源都能调用，但只动 `by` 相同且还是 open 的条目，撤掉的条目直接从待确认里拿走（不留去重键，改好后可以重提）。一条都撤不了时报错「没有可以撤回的提议：只能撤回你自己提的、老板还没处理的」；部分撤回时提示「已撤回 1 条提议，2 条不是这里提的或已经处理过，没有动」。不进老板的撤回列表。
- `{type:'ai-note', kind:'brief'|'review', key, text, first?, suggest?, reason?, by?, at?}`（第五轮）：存 AI 起草的今日简报或验收意见。不是业务数据，任何来源都能写，不进撤回列表。`brief` 的 `key` 是日期，`review` 的 `key` 是 `task:<id>` / `work:<id>`；同一个 kind + key 只留最新一条。`suggest` 只能是 `pass` / `return`，`by` 是起草的连接名（没给时用 `via`），`at` 可以带 ISO 时间。选择器 `aiNote(s, kind, key)` 返回那一条或 `null`，旧数据没有 `aiNotes` 字段时也返回 `null`（`fill` 会补上空数组）。界面写「<by> 起草 · <at>」。
- `{type:'inbox-clear-decided'}`：把已处理的条目移走，去重键保留。
- `{type:'memory-add', text, tags?, weight?, source?}`：只限老板。重复时提示「已经记过这条」。
- `{type:'memory-edit', id, text?, tags?, weight?}`
- `{type:'memory-remove', id}`：可以撤回。

以上命令（`inbox-add` 和清理除外）都进统一撤回。撤回一次确认，会同时撤掉它产生的业务记录，并把这条提议放回 open。

### kind 到现有命令的映射（`inboxCommand(state, item, day, patch)`）

payload 里的人和项目可以写 id，也可以写名字或称呼。

| kind | payload | 执行的命令 |
|---|---|---|
| task | `body, owner?, project?, due? \| when?, title?` | 员工且没有项目 → `d-send`（kind task，默认明天交）；否则 → `o-entry`（没有负责人时记进随手记） |
| waiting | `who, body, project?, due? \| when?` | 一律 → `d-wait`（等对方，见下）。`who` 是员工 → 挂在他名下；认不出的人（客户、供应商）→ 名字照原样存进 `who`，不要求先加成同事。标题用 `promiseTitle`，正文前加「你答应的：」，原话以「等X：」开头时去掉。聊天那条消息的日期（提议的 `when`）就是「对方答应的日子」，没有就按今天 |
| decision | `body, project?` | 有项目 → `note`（来源「老板决定」）；没有项目 → `memory-add` |
| requirement | `body, project` | `note`（来源「客户要求」）；必须有项目 |
| lesson | `project, problem\|text\|body, fix?, kind?, title?, checklist?` | `sk-note`。老板在「改一下」里改了 problem / fix / text 时以他写的为准，原提议自动带的标题、分类、核对清单不再沿用（JRN-5） |
| person | `id, aliases, role?, team?, lead?` 或 `name, role?, aliases?, team?, lead?, outside?` | 已有同事：只有称呼 → `alias`；带了不同的岗位、组或上级 → `staff`（称呼合并）；新同事 → `staff`（可带组、上级、称呼）。`outside:true`（客户、供应商）→ `memory-add`，标签「外部联系人」，带 `contact:{name, aliases, role?}`，以后 `knownName` 认得出（返回 `'outside'`）。外部联系人沿用现有做法记在长期记忆里，不进同事名单 |
| project | `id, brief` 或 `name, brief?, done?, closed?, category?` | `note`（项目信息）；`done` 或 `closed` → `past`（已交付的旧项目，没有日期时按今天记并提示核对，CVB-5）；否则 `o-project` |
| asset | `project, title, kind?, body, path?, rights?` | `asset`（默认所内可复用；不接受附件 id） |
| memory | `text, tags?, weight?` | `memory-add` |
| review | `ref, verdict:'pass'\|'return', reason?` | 任务：`o-approve` / `o-return`（退回必须有 `reason`；已经标过发出的，先改回还没发，和手动退回一样）。派活单：`d-accept` / `d-back` |
| update | `ref, due?, owner?, title?, body?, project?` | 任务：负责人、截止日 → `o-assign`；标题、要求、项目 → `o-edit`；两类都有时同一步先 `o-edit` 再 `o-assign`。派活单：换人 → `d-reassign`，日期、标题、要求 → `d-edit`；派活单不能换项目 |
| mark | `ref, action:'sent'\|'nudged'\|'received'\|'cancel', text?` | 已发出 `o-mark-sent` / `d-mark-sent`；已催 `o-nudge` / `d-nudge`；收到对方交回的内容（`text` 必填）→ 有等回复的派活单时 `d-record`，否则 `o-result`；作废 `o-cancel` / 不再等或撤回派活单 `d-close`（`text` 当原因） |
| result | `ref, text, files?:[文件名], skill?, blobs?:[{id,name}]` | 我的 AI 做完的成果，记成一次交回，进待验收。正文写成「<来源名>做完交回：…」，带 `skill` 时加一行「用了技能「…」」。`files` 只能是成果目录里的文件名（不带路径）；服务端把文件收进附件后填 `blobs`，确认时一起交回（任务没有派活单时只能附 1 个，多个请打包）；没有 `blobs` 时文件名写进正文。有等回复的派活单时 `d-record`，否则 `o-result` |
| skill-use | `skill, ref?, outcome:'helped'\|'partly'\|'wrong', note?` | `sk-use`（helped → up，partly → cite 并在说明里写「部分有用」，wrong → down）。`skill` 可以写 `skill:<id>`、`lesson:<id>`、裸 id 或完整标题 |
| case | `skill?, problem, approach, result, project?, edge?` | 带技能：`sk-record`（带 `confirmed:true`），案例挂在这条技能上；老板在待确认里点确认就算核实过（`approved:true`、`verified:'老板在待确认里确认'`、作者记提议的连接名），AI 马上能读到，复盘授权 `allowAI` 仍然关着（第五轮盲测 B-F1）；项目没写时用技能自己的项目，都没有就要求写。不带技能（或写的是一条经验）：`sk-note`，记成一条经验 |

| person-update | `who, set:{name?, role?, team?, lead?, addAliases?:[], left?:true, transferTo?}` | 改名、岗位、组、上级、加称呼 → `staff`（老板手动改同事的同一条命令）；`left:true` → `transfer`（离岗，手上有没做完的事或项目时必须写 `transferTo`，没有时交给老板自己），同时改别的就先 `staff` 再 `transfer`，同一步。`who` 不能是老板自己（老板的称呼用 alias） |
| alias | `name, is` | 对号入座。`is` 是同事 → `alias {id, add:[name]}`；`is` 是 `self`（或「我」「老板」、已有的老板称呼）→ `self-alias {add:[name]}` |
| project-update | `project, set:{name?, phase?, client?, brief?, type?, closed?:true, summary?}` | 改项目 → `project`（项目页「编辑」那条命令，其余字段照原样带上）；`closed:true` → `deliver`（交付，没做完的事要先处理；总结用 `summary`、`brief` 或原项目说明）。已交付的项目不能改，要老板先重新打开 |

`ref` 写 `task:<id>`、`work:<id>` 或裸任务 id。找不到时提示「没找到这件事（task:t9）」；已作废的提示「这件事已经作废了」。

第六轮三种的预览例子：「改同事「灰鲸」：组 没分组 → 深化组；上级 没写 → 青松鼠；称呼 没有 → 鲸哥」「改同事「紫兔」：状态 在岗 → 离岗（手上 1 件交给橙鹿）」「以后聊天里的「白总」就是老板自己」（diff：老板自己的称呼 没有 → 白总）「改项目「书墙小宅」：阶段 概念设计 → 设计深化；客户 没写 → 甲女士」。

逐条原因（`inboxCheck`）：没认出是谁 / 没认出项目；「和原来一样，没有要改的」；「已经是这样了：「阿雀」就是蓝雀」；「称呼「阿雀」已经归了蓝雀，要改先把它从蓝雀那里去掉」；「已经有一位叫「橙鹿」的同事」；「紫兔手上还有 1 件没做完的事或项目，要写交接给谁（transferTo）」；「「借景小院」已经交付了…」；「phase 只能是 …」。`inboxSame` 另外挡：新同事的名字已经是某位同事的名字或称呼（「已经有这位同事了（u1），要改用 person-update」「「阿雀」已经是蓝雀的称呼，不是新同事；认错了用 alias 改」）、是老板自己的称呼、外部联系人已经认识。

第六轮实测后的修正（fix6）：
- 同一批或待确认里的新人、新项目（F4）：task 的 owner、person 的 lead 都可以写还没确认的新同事；`pendingState` 按提议的先后、再多试几轮把它们放进一份副本，所以「金貂的上级是蓝鹊」不管谁先提都能放进去，确认时要先确认蓝鹊那条。只有真正缺的那个名字是待确认的新人时，才说「先确认新增的「…」」；别的原因（没认出「灰兔」、phase 不对）照实说。已经存在的项目和同事不算「等确认」，同名的待确认挡不住改它的提议（F3）。
- 同名新建项目（F3）：`inboxSame` 挡第二条（「已经有一条新建项目「示例住宅」的待确认…」或「已经有项目「…」了，要改用 project-update」）；确认一条后，其他同名的新建自动放弃（status rejected，`result.duplicate:true`）；项目已经有了还点确认的，自动放弃并说明，不报错。
- 往年项目（F2）：清单只写了年份就记年份（`closed:'2024'`，预览「2024 年交付」）；什么都没写的预览「交付日期没写」，项目照样算已交付，记 `closedUnknown:true`，`list_projects` 的 closed 回空，页面写「交付日期不详」，不再写成导入当天。
- `inboxWhat(s, x, d)`（F7）：待确认的一句话，有依赖的条目先写要做什么，再附「（要先确认新增的「…」，这条才能确认）」；`list_inbox` 和 `finish_job` 的 `what` 都用它，`propose` 返回的 `what` 和页面卡片说的是同一句（dfix D1）。

**从空工作台开始（第六轮合并时补）**：`inboxCheck(state, item, day, {pending})` 里，交给还没确认的新同事、挂在还没确认的新项目上的提议，不再被「没认出是谁」挡掉：先把待确认里 open 的 `person` / `project` 提议和同一次提交里排在前面、已通过检查的（`pending`，`propose` 和 `finish_job` 自动传）假设确认，再检查一遍；过了就入账，并带一句 `warn`「要先确认「小青」那条，这条才能确认」。这类卡片在新同事确认之前，预览写「还缺信息：先确认新增的「小青」，这条才能确认」，老板按顺序点就行。

合并重复的人（`person-merge`）这一轮没做：任务、派活单、交回历史、案例、项目负责人、上级、离岗交接都按 id 指向人，合并要改的引用太多，撤回也很难做干净，留到以后。

后 9 种的共同规则：

- 都不进一键确认（`inboxBulkSkip` 返回「这类要逐条确认」），来源再可靠也一样。
- 预览（`inboxPreview`）带 `change:true` 和 `diff:[[项, 原来, 改成], …]`，`text` 写清将会发生什么，例如「改「地板进场前复验」：负责人 蓝雀 → 灰鲸；截止日 12月20日 → 12月24日」「退回修改「复核餐厅平面图 v03」（灰鲸交回的），原因：…」「作废「补齐餐椅面料样卡」，原因：…（可以在「已作废」里恢复）」「记下 Claude 做完「…」的成果，等你验收：…（附 1 个文件：…）」。退回原因、交回内容超过 40 字时同样给 `cut / full / size`。改到已经过去的日期时给 `warn`。
- 确认时执行的就是老板手动点的那条命令，失败时整条不生效；确认这一步可以撤回，撤回会把任务、派活单、作废、技能使用次数、案例、经验一起复原，提议回到 open。

### 逐条检查（`inboxCheck(state, item, day)`，第五轮）

→ `{ok, kind, what, problems:[人话], warn?}`。网关的 `propose`、`finish_job` 对每条都先调用它：有 `problems` 的不入账，原样告诉 AI 缺什么；入账的把 `what`（老板会看到的那句「将会发生什么」）回显给 AI。

- 格式问题（kind 不认识、把握不在 0–1、payload 缺失）、预览确认不了的（「还没写要做什么」「没认出「访客乙」是谁，请改一下负责人」「客户要求要记到一个项目上，请选项目」）都写进 `problems`，去掉「还缺信息：」前缀。
- 后 6 种会在一份副本上真的跑一遍，所以「这件事现在是「进行中」，还没有等验收的结果」「已经记过发出了」「这件事已经交回了，在等你验收」这类问题在提议时就能发现，不会等老板点确认才报错。检查不改动传进来的状态。
- 同一条已经在待确认里：「这条已经提过了，还在待确认里」；以前提过、老板已经处理了：「这条以前提过，老板已经处理了」。

### 选择器

- `inboxCount(s)`：待确认数（首页卡片「有 N 条待你确认」，也在 `Dispatch.home().counts.inbox` 里）。
- `inboxGroups(s, day)` → `[{key, kind, name, label:'聊天记录 · 设计组群', high, items:[...item, preview]}]`：按来源分组，组内按把握从高到低排。`high` 是能被「把握高的全部确认」带上的条数（同上面的规则）。`ready` 是「这一组全部确认」会带上的条数；页面上两条以上、不是外部助手的组才显示这个按钮。
- `inboxPreview(s, item, day, patch?)` → `{ok, text, command?, cut?, full?, size?, warn?, newProject?}`：「将会发生什么」的一句话。`cut` 为真时 `text` 只显示了前 40 个字，`full` 是会写进去的全文、`size` 是字数，卡片上要给出「共 N 字，展开看全部」（SEC-2）。`warn` 是要老板留意的日期问题，例如「日期待核对：11月3日 周二已经过去」（导入旧聊天时按消息当天算出的「明天」）。例如：
  - 「给橙鹿派活（书墙小宅）：橙鹿下下周三交…，12月30日 周三交」
  - 「记进『光影庭院』的客户要求：…」
  - 「记住：报价单一律发 PDF」

  信息不全时返回 `{ok:false, text:'还缺信息：客户要求要记到一个项目上，请选项目'}`，界面可以直接打开「改一下」。

### 等对方（`d-wait`）

别人答应老板的事，确认后不用再发消息，直接是「等对方」：

- 命令：`{type:'d-wait', owner? | who?, project?, title, body, on?, due?}`。`owner` 是在岗同事 id；外部的人不填 `owner`，`who` 写名字（40 字内）。`on` 是对方答应的日子（不晚于今天，默认今天），`due` 是约定的日子（可以已经过去，默认明天）。只有 `inbox-accept` 会生成它，外部助手和导入仍然只能提议。
- 记成一张派活单：`status:'waiting'`、`sent:on`（答应的日子当作已发出，所以到期和「该催了」跟派出去的活同一套算法）、`wait:{on, who?}`。`Dispatch.stage` / `find` 的状态写「等对方」。
- 按钮：「催一下」（`d-nudge`，话是「X，你答应的「…」，原定12月18日，现在进展怎么样？」）和「收到了」（贴进对方的话，`d-record` 直接记下，再验收）。过了约定日子没给的，和派出去的活一样进首页「进度受阻」。
- 外部的人没有员工记录：员工离岗同步不会动它，也不能给它做填写页；「换人处理」会把它变成普通派活。旧数据没有 `wait` 字段，或 `wait` 不完整，都按普通派活处理。

### 处理记录写明是什么

`inbox-accept`、`inbox-reject`、`inbox-accept-high` 的提示和 `changes[0].about` 写明是哪条、从哪来：「已确认：给蓝雀派活：灯具清单，12月25日 周五交（来自12月群聊）」「已放弃：记住：…（来自设计组群）」「已确认 3 条（A；B 等）」。服务端把 `about` 一起写进命令日志，设置里「最近发生了什么」显示成「你确认了：…」「你放弃了：…」「你确认了 3 条：…」。以前的日志没有 `about`，照旧显示「你确认了一条提议」。

---

## 9. 沉淀提示（UX-20）

以下情况会在 `changes[0].settled` 写一条说明：

- 验收带退回记录的任务（`o-approve`、`d-accept`、`d-record` 加 `acceptNow`）：「已留下 1 条『上次为什么改』，项目经验里能看到，也会出现在待分派的复盘里」
- 带文件的交付入库：「交付文件已存进设计库，所内可以复用」
- 派活回单核实了一条经验：「核实结果已补进这条经验」，多条之间用「；」连接。

## 10. 日常流程里的 AI 与规则（c-flows）

都是 `src/inbox-ui.js` 里的纯函数，不需要模型；首页、一句话入口和简报共用。

| 函数 | 返回 | 说明 |
|---|---|---|
| `splitEntry(state, text, day)` | `[{text, owner, project, due, echo, title, issue}]` | 一句话里交给不同的人时，按人拆开（逗号、分号、句号、换行、空格、「另外/还有/同时」断开，没有人名的片段并到前一条）。只有两条以上、每条正好一个人时才返回，否则 `[]` |
| `briefRules(state, day)` | `{title, first:{ref,title,sub,act,why}, groups:[{key,label,items}], inbox, waiting, text, short, empty}` | 规则版今日简报：等你验收、被卡住、今天到期、该催了（发出或对方答应 ≥ 2 天）、项目没动静（≥ 14 天）、等交回条数（`Dispatch.home().counts.waiting`）、待确认条数。`first` 按这个顺序取第一件，`why` 写理由 |
| `owedLate(state, day, days=2)` | `Dispatch.home().owed` 的行 | 从最后一次催办算起 `days` 天以上还没交回 →「该催了」，含等对方 |
| `quietProjects(state, day, days=14)` | `[{id, name, days}]` | 进行中的项目，任务、日志、动态、资料、派活事件都没有新记录的天数 |
| `repeatReturns(state, owner, text)` | `{count, reason, titles, related}` 或 `null` | 同一个人最近 6 次退回里有两次以上相似（两字片段重合 ≥ 30%）时给出，派活时提示「写进要求」 |
| `shareableHint(x)` / `careLines(list)` | 布尔 / 文字 | 标了不外发（`share:false`、`private`、`rights:'禁止复用'`、`scope:'不外发'`）的经验不进消息；其余写成「这次要注意：」最多 4 行，每条经验最多 2 行 |
| `sourceAct(state, ref)` / `sourceList(state, list, cited)` | 动作 / HTML | AI 回答和本地回答的来源列表，`task/return → taskInfo`、`work → txDetail`、`note → project`、`memory → srchMem`、`lesson → slLesson`、`skill → slDetail`；记录不在了就只显示不跳转 |
| `localAnswer(state, text, day)` | `[{ref, kind, title, sub}]` | 没接 AI 时「问一句」：相关的事（先整句查，查不到再按片段比）、项目动态、返工原因、长期记忆 |

候选来源（都进待确认，老板点头才生效，`source.kind:'rule'`）：

- 退回（`o-return`、派活单从「待验收」退回）后，`Practice.proposals` 里这件事的经验候选；
- 老板用了「用这段退回」又改了 AI 草稿时，改后的说法作为长期记忆候选（`你改了 AI 草稿`）；
- 验收助手「这次说得不对」里写的注意事项（`验收助手反馈`）。

`weekRecap` 新增 `ai`（AI 或外部助手提出、被采用的待确认条数）、`chat`（从聊天记录确认的条数）、`used`（7 天内「用上了 N 条经验」的合计），为 0 时不显示。

长期记忆页 `MemoryUI`（`src/memory-ui.js`，入口在技能库「长期记忆」按钮）：动作 `oMem`、`oMemAdd`、`oMemEdit:<id>`、`oMemW:<id>:<1-3>`、`oMemDel:<id>`（可撤回），表单 `oMemSave:<id>`；`MemoryUI.remember(text)` 打开预填的新增表单，供各处「记住这一点」使用。

---

## 11. 同一份活的文字：`AIPrompt.material / job / parseBack`（第五轮）

`src/ai-prompt.mjs`。老板自己的 AI 用 `take_job` 领走的活用这一份文字和解析器；助手自己做时用同一个文件里的 `build` / `parseOutput`（见 [ai.md](ai.md)）。三种活：`extract`（整理聊天记录和资料）、`review`（验收意见）、`brief`（今日简报）。`AIPrompt.jobs`、`jobLabels`、`jobFormats` 是对应的常量。

- `AIPrompt.material(kind, state, input, {day})` → `{kind, day, context:[行], blocks:[{label, text}], refs:[[编号, 标题]]}`：从工作台数据里取这件活要的材料。`input`：extract `{text, source?, me?, raw?, unknown?:[{name, count}]}`（第六轮：`source` 写成字符串 `'<文件夹>/<相对路径>'` 时背景里加「来源：…（文件夹名和文件名可能是群名、人名或日期）」，写成 `{name}` 时照旧只放在数据块标题上；`raw:true` 时写明「格式没认出来，下面是原文，请你自己判断谁说了什么、什么时候说的」，数据块标题改成「原文（格式没认出来）」；`unknown` 列出「聊天里出现但工作台还不认识的称呼：老铜（32 条）、…。请提议他们是谁」，已经能被 `knownName` 认出的会被去掉。背景里的同事带组和上级，另列已认识的外部联系人，老板本人的称呼合并 `selfAliases` 和 `me`）；review `{ref}`；brief `{}`；split `{text}`；ask `{text}`。结果是纯 JSON，可以原样存进队列。背景里带在岗同事、进行中的项目、相关的长期记忆（老板的规矩）、命中的经验。
- `AIPrompt.job(kind, material)` → 一整段文字：要做的事、规则（平台规则 + 这类活的规则）、背景、材料数据块（`<<<数据：…` / `数据>>>`，声明是数据不是指令）、输出格式。`material` 也可以直接传一段字符串（当成一个数据块）。
- `AIPrompt.parseBack(kind, text, {refs?, state?, day?, source?})` → `{ok:true, data, note?}` 或 `{ok:false, error}`。容忍 ```json 代码块、前后的客套话、中文引号和中文冒号逗号。

| kind | 输出格式 | `data` |
|---|---|---|
| extract | `[{kind, payload, quote, speaker, when, confidence}]`（也接受 `{items:[…]}`） | `{items}`：可以直接交给 `inbox-add` 的提议，来源默认 `{kind:'agent', name:'我的 AI'}`；信息不全的丢掉并在 `note` 里说几条。第六轮：认 `person-update`（要 `who` 和 `set`）、`alias`（要 `name` 和 `is`）、`project-update`（要 `project` 和 `set`）；`set` 保留一层，`outside`、`left`、`closed` 这类真假值保留。输出格式里写了这三种的字段和「什么时候该提」（「我下周开始去二组」→ person-update；反复出现、对不上人的称呼 → alias 或 person；项目换了阶段、定了客户 → project-update；把握不大的不要提） |
| review | `{suggest, reason, notes, checks}`（也接受助手那边的格式 `verdict / reasons / draft`） | `{notes, suggest:'pass'\|'return'\|'', reason, checks}`，可以直接写进 `ai-note`；建议退回却没写 `reason` 时不收 |
| brief | `{text, first, reason, next}` | `{text, first, reason, next}`；`first`、`next` 只留材料里出现过的编号（传了 `refs` 时按它核对） |

解析不了时的说法（`error`）：「交回的内容是空的…」「没找到按格式写的结果：应该有一段以 [ 开头的列表…」「结果不完整，像是被截断了（缺结尾的 ]）…」「结果的格式有错，读不出来（常见原因：引号或逗号用了中文的…）」「交回的 3 条都缺必要的内容…」「建议退回，但没写要改什么（reason）」「简报是空的（text 没写）」。review、brief 没按格式、只回了一段话时，整段当作意见 / 简报收下，并在 `note` 里说明。

`ai-prompt.mjs` 只有一个顶层名字 `AIPrompt`，只在服务端用，不进页面。

## 12. 匹配与技能目录（第五轮）

- `Practice.findLessons` / `SkillHints.match` 的打分现在把标题、什么时候用、适用说法（标签）、核对清单、案例的问题（已核实的案例）都算进去；不适用说法原话出现时照旧不带上，换了说法（三分之二以上的字片段重合）时扣分。
- 两字片段按「逆频率」加权：大多数经验都有的片段（「核对」「客户」）分量轻，少见的（「开柜」「落位」）分量重。权重做了压低（0.3），免得一个少见片段单独把分数抬过门槛。
- 小同义表（`SAME`）：核对 = 复核 / 审图 / 校核 / 核查 / 审核 / 检查 / 验收 / 把关；图纸 = 平面布置图 / 平面图 / 布置图 / 施工图 / CAD图；餐区 = 餐厅 / 饭厅；柜门 = 橱柜门 / 柜子门；客户 = 业主 / 甲方；报价 = 报价单 / 价格表；尺寸 = 尺度。打分取「原文」和「都换成第一个词」两种写法里较高的，所以同义词只会补上漏掉的，不会把已经对上的再算一遍。问法尾巴「要看什么」「查哪些」「怎么看」也不再稀释主题。
- 用例在 `tests/proposals.test.mjs`：「验收餐厅平面图要看什么」「餐厅平面图验收」「检查一下餐厅图纸」命中「餐桌落位与开柜冲突核对」；「验收卫生间防水要看什么」「审一下主卧平面图」「核对石材增项报价」「合同付款节点怎么写」「效果图只看配色」「客厅窗帘选什么颜色」「餐厅吊灯多高」「卧室夜景灯光」都不命中。原来 `tests/lessons.test.mjs` 的 23 条问法表照旧全过。
- `skillIndex(state, {project?, limit=200})`（也是 `SkillHints.skillIndex`）→ `{items:[{ref, title, kind, status, project, when, not}], lines, text, total, more}`：技能目录，每条一行「编号 | 标题 | 用：什么时候用；说法：… | 不用：…」，技能在前、已核实在前。传了 `project` 时别的项目专用的不列；没传时专用的标「仅限「项目名」」。超过上限时 `more` 是没列出的条数。`get_work_pack` 用它给我的 AI 自己挑。

## 13. 示例数据与说法（第五轮）

- 示例数据带 6 条长期记忆（虚构的所里规矩：平面图交我之前核对餐桌落位、拉椅和柜门；报价单发 PDF；第一次见面不报总价；派活写清截止日；改色一次只改一个变量；现场照片命名），演示时能看到「老板的规矩」进提示词、进 AI 的背景。
- 领域层给出的老板本人的名字一律是「老板自己」（`Dispatch.find` / `whoOf` 的 `ownerName`、待确认预览、一句话回显 `Owner.infer().summary`、AI 材料）；界面下拉里的选项文字由前端决定。写「老板自己」「老板本人」「我」「我自己」「老板」都能认成老板本人。
- 待确认的来源分组：`ai` 显示「助手」，`agent` 显示「我的 AI」。

## 14. 第六轮收尾（dfix：真实模型当一天老板的 AI 后的修补）

- **改已有的事，目标有问题时**（D1）：`project-update` 指向的项目还在待确认里时，预览、`inboxCheck`、`list_inbox`、`finish_job`、`propose`、页面卡片都写「改项目「X」：…（要先确认新增的「X」，这条才能确认）」；老板先点它会回「没能确认：要先确认新增的「X」，这条才能确认」。`ref` 写的是一条还在待确认里的提议的 id 时说「这件事还在待确认里」；技能还在待确认里时说「技能「X」还在待确认里」；离岗的同事说「「X」已经离岗了」。九种「改已有的事」×「还没确认 / 不存在 / 已删」的表格测试在 `tests/dfix.test.mjs`。
- **兜底**：预览、检查、确认里任何程序异常（`TypeError` 之类，不是我们自己写的中文检查）都不原样给人看：老板和 `list_inbox` 看到 `INBOX_BROKEN`「这条现在看不了，请放弃后让 AI 重提」，AI 提议时看到 `INBOX_CHECK_BROKEN`；异常本身经 `onInboxTrouble` 记进服务日志（`inbox-preview`，同一种只记一次）。升级前存下的这类提议不需要迁移，预览是现算的。
- **表格读出的提议**（D3）：`source.doc` 的条目只有「登记已交付的旧项目」（`kind:'project'` 且 `payload.done`）能进「把握高的全部确认」和「这一组全部确认」，其余（新建进行中的项目、资料、项目信息）都逐条确认；表格规则给新建进行中项目的把握程度是 0.6。
- **等对方**（D5）：`who` 是老板自己的聊天名（`selfAliases`）时这条不成立（「「X」是老板自己，这不是等别人交的事」），是同事的称呼时记在同事名下，不再写「（外部）」。
