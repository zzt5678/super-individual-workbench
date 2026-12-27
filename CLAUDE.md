# 老板工作台 2.0 交接

一个装在老板自己电脑上的工作台：日程、待办、派活、员工、项目、客户和合同这些台账、资料、经验都在里面，内置助手能查也能直接办。目标用户是实体店老板、初创公司和想用上 AI 的小企业主，他们不熟悉 AI 配置。继续维护同一个工作台，避免多版本、多窗口、多账号和模型切换。

## 先读这几份

| 文档 | 内容 |
| --- | --- |
| [docs/brain.md](studio/程序/docs/brain.md) | **内置助手的唯一设计依据**：组成、数据、工具、接口、行业包、安全边界。改行为先改这里 |
| [operator/brain/README.md](operator/brain/README.md) | 发行方怎么接模型、发激活码、看用量、跑真实模型评测 |
| [docs/gateway.md](studio/程序/docs/gateway.md) | 老板自己的 AI 怎么接进来 |
| [README.md](README.md) | 目录、运行、构建、测试 |

以下路径相对于 `studio/程序/src/`。

| 位置 | 作用 |
| --- | --- |
| `brain/agent.mjs` | 一轮对话从开始到回执：事件、确认单、撤回、岗位助手、压缩、外部 AI |
| `brain/loop.mjs`、`brain/model.mjs` | 工具循环；唯一的模型客户端 |
| `brain/figures.mjs` | 找出回答和文档里没有出处的钱数，请模型自己核对一次；不改它的话 |
| `brain/handover.mjs` | 给外面的人的文件，交出前另开一次对话从头看一遍，毛病交回去改；见 docs/brain.md §15 |
| `brain/link.mjs`、`desk/protocol.mjs` | 发行方专线：设备签名、固定证书。新服务原样传消息、工具和图片；旧服务不认时自动退回固定格式。服务端在 `operator/provider.mjs`、`operator/chat/`、`operator/brain/classify.mjs`，见 docs/brain.md §7 |
| `brain/tools.mjs` | 工具注册表，内置助手和老板自己的 AI 共用 |
| `brain/workshop.mjs`、`brain/workshop-tools.mjs` | 工作间：在老板电脑上装项目、跑程序，由系统隔离；见 docs/brain.md §12 |
| `brain/door.mjs` | 台账口子：工作间里做的程序经老板同意，直接看和写台账、任务、日程、项目，逐笔可撤回；见 docs/brain.md §14 |
| `brain/machines.mjs`、`brain/machine-tools.mjs`、`brain/harm.mjs` | 用系统的 SSH 管别的设备：钥匙、同意、危险命令单独确认、操作记录；见 docs/brain.md §13 |
| `brain/prompt.mjs`、`brain/memory.mjs` | 系统提示词与现场；回忆和学习 |
| `brain/packs.mjs`、`packs/*.json` | 行业包：装入、沉淀、导出 |
| `brain/skills.mjs`、`brain/routines.mjs` | 带文件的做法、从办过的事里学一条；定时、盯网页和台账；见 docs/brain.md §16 |
| `brain/code-tool.mjs`、`sheets.mjs`、`formulas.mjs`、`letters.mjs` | 一段脚本办完一批事；在 Excel、Word 原件上改，公式当场重算；见 docs/brain.md §4 |
| `brain/search.mjs`、`brain/web.mjs` | 上网搜、读网页和网上的 PDF、Word、Excel |
| `brain/eyes.mjs`、`brain/pdf.mjs`、`slides.mjs` | 用系统自带的识别读扫描件和照片；出 PDF、幻灯片 |
| `company.mjs` | 公司档案、日程、台账（前后端共用的纯函数） |
| `domain.mjs` | `change()`，唯一写入口 |
| `assistant.js`、`company-ui.js` | 助手界面；日程、台账、行业页面 |

1.8 以前的助手（`agent/`、`projects/`）已经删掉，`desk/` 只剩专线和桌面窗口。新能力放在 `brain/`。仓库根目录的 `index.html` 是更早的单文件版。

## 不能退回去的四条

1. **看得见**：工具把真实记录交给模型，不能只给数量。
2. **说了算**：模型写的话就是答案，不用正则或固定文案替换、拦截。是否办成看回执。
3. **办得成**：老板交代清楚的事直接写入并可撤回；批量或难挽回的事先出确认单，只有老板能点。
4. **会积累**：记忆、做法、台账、行业包。只对某个行业有用的写进行业包，不写进代码。

加能力，不加管束：安全靠老板点头和能撤回。次数、条数、提前叫停这类上限，没有真出过问题就不加；要加，也是提醒，不是拦。

追问（「快照是什么」「选哪个」，或只发一个问号）是在要解释，不是让助手把上一件事重做一遍。这一点写在系统提示词里，由模型理解，不要用关键词分流。

## 约定

- 零第三方依赖，只用 Node 24 自带模块。所有写入都是一条 `change()` 命令，能撤销。
- 插进 HTML 的动态文字一律经过 `h()`；Host、Origin、Sec-Fetch-Site 校验不能放松。
- 给老板看的文字用大白话，不出现工具名、编号、字段名。报错以中文开头，说清原因和怎么办。
- 新的页面文件加进 `build.mjs`。改了前端：`node build.mjs`，`node build.mjs --showcase ../演示配图 ../index.html`，暂存新文件，再运行 `node operator/freeze.mjs` 更新 `operator/client.sha256`。
- 测试不调用真实模型，用 `tests/fake-model.mjs`。真实模型的效果用 `operator/brain/evals` 跑同一批题比较。

## 公开副本的边界

- 不要把密钥写进源码。内置模型的地址和密钥来自环境变量、激活码，或打包时放入的 `brain-model.local.json`、`conversation.local.json`（都已被忽略）。专线的设备密钥 `desk-device.pem` 只在使用者的数据目录里。
- 示例人名与客户资料使用代号。仓库不提供私人数据库、聊天导出、设备身份、部署配置、密钥。
- 客户数据永不进入行业包：沉淀时去掉姓名、电话、金额和记录内容，逐条给老板看过再导出。
- 保留已随项目分发的第三方代码许可。
