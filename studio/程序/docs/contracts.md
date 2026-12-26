# 设计所试点接口 · v1

本页保留项目、资料和名单的接入方式。技能执行与复盘见 [skill-contracts.md](skill-contracts.md)；服务端接口全表、身份与运维见 [ops-api.md](ops-api.md)；平台 AI 见 [ai.md](ai.md)。

## 资料归属

项目、经办人、子任务、原件索引、风格笔记、设计任务和版本选择都由工作台持有。业务规则在 src/domain.mjs。模型（平台 AI 或外部助手）只拿到一次性的文字，返回的都是草稿或「待确认」里的提议。更换模型不会重写项目、原件或审核记录。不同模型的理解、文风、图片能力、上下文上限和成本可能不同，方法类经验换模型后需要抽查。

- 项目有稳定 id、类型、面积、风格、需求、材料、阶段、负责人、下一节点、引用列表和交付复盘。交付前阻断未完成事项。交付后可补录设计经验，重新开展需点确认。
- 一份资产一个版本一个 id，prev 指向上一版。新增版本保留旧引用。资料包含空间、来源项目、原件或路径、版本、可复用原则、禁用条件、参考色和用途选择。旧版仍可查，推荐只列最新版本。引用旧版时请核对新版是否更合适。
- 内部复用可进入任务。仅供参考只允许在项目中查看。禁止复用不允许跨项目引用。以上是工作流控制，无多角色文件访问隔离。确认对外模型调用前仍须另核资料能否出域。
- 以文件上传时，单件上限 100 MB。手机预览优先使用单独附加的 PNG、JPEG 或 WebP，最大 8 MB。支持登记 .blend、.dwg、.skp 等路径或原件。仅登记路径不会读取磁盘，路径移动需人工核对。外部依赖和贴图不会自动收集。大工程建议在设计软件中整理依赖，放在版本目录或压缩包中。
- 示例 OBJ 和 DXF 在浏览器内按实际示例几何绘制。其他模型和 CAD 目前没有通用解析器，请附导出的预览图。文件、封面与预览图在工作站版写入 SQLite 的 files 表，单文件版使用独立 IndexedDB。
- 设计任务冻结 studio.brief/1，保存任务目标、项目必要字段、明确选择的资料版本、设计理由、配色与限制。讲解和模型变更不修改旧快照。后续可以用同一任务比较不同回复。采纳后锁定，复核人填写真正采用的内容。要让本次经验出现在下个项目的推荐中，再登记为允许内部复用的风格笔记。
- 所内 ZIP 由 brief.json、brief.txt 和实际可取用的原件组成。包内改用中性文件名，映射见 files 清单。单包合计最多 200 MB。跨材料依赖不会随改名修复，请将有依赖的工程整包归档。禁止直接把含原件的包交给未获批准的外部服务。

## 群成员名单入口

日常加同事用「加同事」直接贴名字（首次引导第二步也是它），不需要文件。下面的 JSON 名单入口只在还没有同事时的「派活」页出现（「从员工群导入」），读取获准的本地 JSON。使用 docs/虚构成员名单.json 查看结构，或从页面下载随访问日更新的样例。单个文件小于 5 MB，最多 200 个群，每次提交最多 1,500 人。界面按设备时区的今天和之前 29 个自然日判断群活动。若导入历史样例时看不到群，请重新生成带当前日期的虚构样例。

```json
{
  "scope": "studio-owner-01",
  "groups": [{
    "id": "interior",
    "name": "设计一组",
    "date": "2026-12-19",
    "complete": true,
    "members": [
      {"id": "member-01", "nick": "小苔", "seen": ""},
      {"id": "member-02", "nick": "青鹭", "seen": "2026-12-18"}
    ]
  }]
}
```

| 字段 | 由授权数据源提供的含义 |
|---|---|
| scope | 稳定来源账号的命名空间，实际使用请勿用保留的 demo |
| group.id / date | 群稳定标识及已观察到的最近活动日，不能用导出日期冒充 |
| complete | true 代表拿到整份群成员名单，不发言者也列出。false 只代表作者样本，只列 seen 在窗口内的人 |
| members[].id | 在同一来源账号下跨群一致的人员标识，建议用客户本地的映射号。不能拿昵称当主键 |
| nick / seen | 群内昵称和可证实的最后发言日，无记录可留空。两个账号同名时分列 |

同一 scope 与成员 id 只建一次。重复导入保留老板改过的姓名与岗位，合并来源群。已登记者不因退群或本月沉默被自动删除。识别不了稳定 ID 时应人工核对后再导入。本适配器不读取聊天软件进程、数据库、联系人或消息正文。未授权完整名单时，不能承诺列齐所有人。

## 业务 API

管理端默认只在 127.0.0.1 监听；打开「同一网络的手机访问」后另开一个只认内网地址的监听，手机用配对码绑定。业务请求带 X-Studio-Space（demo 或 private），身份是本机会话 Cookie（加 `X-Studio-Local: owner-ui` 头）、手机设备 Cookie，或受控工作站的 Authorization Bearer 访问密钥，详见 [ops-api.md](ops-api.md) 第 3 节。当前只支持同一个主理人使用，绝不能把访问密钥发给员工，也不要把它交给任何 AI 助手：外部 AI 一律用下面「对外接口」里的具名访问令牌。

| 方法和路径 | 工作内容 |
|---|---|
| GET /api/v1/state | 返回 state、day、receiver、models、review 和 reviewBlocked。models 只列旧式 `STUDIO_MODELS` 配置的提供方 ID、模型名、主机、修订号与指纹，模型凭据不进前端；平台 AI 的模型走 `/api/v1/ai/*` |
| POST /api/v1/change | JSON 包含 rev 和 command。服务端按 rev 比较写入版本，成功返回新状态。409 时保留未提交输入，取新版本后再核对 |
| POST /api/v1/files | 二进制文件，返回不透明 ID。登记资料时指定 file 和 filename，也可挂封面和预览图 |
| GET /api/v1/files/{id} | 只可下载当前空间的附件，无磁盘路径访问 |
| POST /api/v1/draft | 仅兼容无技能旧任务。必须提交 rev、job、provider 和 confirm=true。只返回文字，不留运行回执 |
| POST /api/v1/run | 当前页面使用的正式请求。记录冻结输入和模型原始回复，等待人工复核 |

change 的命令类型包括 project、past、deliver、reopen、staff、transfer、import、task、progress、book、note、asset、link、unlink、job、outline、answer、adopt、o- 系列（老板首页操作）、d- 系列（派活与回单）、inbox- 系列（待确认）、undo 及 sk- 系列。具体字段见 src/domain.mjs 中 change 函数、[inbox.md](inbox.md) 与 tests。服务端在最新状态上重放命令，只有命令本身不再成立时才回 409；每条已执行命令写进命令日志（`GET /api/v1/journal`）。上传和提交元数据目前是两次请求，失败时可能留下未关联文件。

## 对外接口（外部 AI 接入）

详见 [gateway.md](gateway.md)。要点：

- 一份能力注册表（`src/gateway.mjs`）同时生成 MCP 服务（`POST /mcp`，Streamable HTTP；`src/mcp-stdio.mjs` stdio 启动器）、REST 镜像（`GET /api/v1/tools`、`POST /api/v1/tools/<name>`）和 OpenAPI 描述（`GET /api/v1/openapi.json`）。MCP 两代都支持：现行 2026-07-28（无握手、`server/discover`）和 2025-11-25 及更早（`initialize`）。
- 身份是按助手创建的访问令牌（`swt_…`，库里只存哈希，可停用、删除，有限定项目选项），范围只有「只能看」和「可以提建议」，碰不到 `/api/v1/state`、`/api/v1/change`、运维与设置接口。每次调用写审计表，不进快照；每个令牌每分钟 60 次。
- 工具：今天的事（与首页同口径）、项目、同事、任务与派活、搜索、做法列表与正文、按问题找做法、资料元数据、长期记忆、待确认、背景材料、数值核对、起草消息、提议。唯一的写入是「提议」：走 `inbox-add` 进待确认，老板确认后才执行。
- 「不外发（禁止复用）」的资料不经接口给出；员工、客户、聊天的原话放在有边界的数据块里，并声明是数据不是指令。
- 零配置的兜底：`ContextPack.build(state, day, {scope, id})` 生成可直接贴给任何聊天 AI 的背景文字；`ContextPack.exportPack` 生成整库 SKILL.md 经验包。

能如实承诺的只有三句：资产换模型不丢；数值核对对任何模型结果一致；方法类经验换模型需要抽查。

## 接模型

日常用的模型在设置的「平台 AI」里添加（见 [ai.md](ai.md)），本机版也能配，不需要下面的文件。下面的 `STUDIO_MODELS` 是旧式配置，只供受控工作站的严格核实与定期复盘使用。

没有配置模型时正常使用工作台。离线检查清单只是规则模板。无编程接口的交互助手可以收取复制的任务书，再由主理人手动导回。若具备适用的 HTTP 模型端点，在程序目录外建一个仅主理人可读的配置文件。以下只是两种示例，模型名须改为客户实际部署的模型。

```json
[
 {"id":"local-a","model":"YOUR_MODEL","protocol":"ollama","url":"http://127.0.0.1:11434/api/chat"},
 {"id":"local-b","model":"YOUR_MODEL","protocol":"chat","url":"http://127.0.0.1:11434/v1/chat/completions"}
]
```

```sh
STUDIO_MODELS=/absolute/path/models.json STUDIO_DATA=/absolute/path/studio-A node src/server.mjs
```

外部端点只接受已核准的 HTTPS 地址，不跟随重定向。若需 Bearer 认证，配置 keyEnv 字段指定客户的环境变量名。凭据值不放配置文件、浏览器或 Git 中。只信任自己管理的配置文件。模型端点由服务端配置，不能由页面直接传入任意 URL。

两种格式均提交 model、messages、stream=false，读取 message.content 或 choices[0].message.content，90 秒超时，结果限制 32,000 字。参考 [Ollama 对话接口](https://docs.ollama.com/api/chat) 和 [兼容对话格式](https://docs.ollama.com/api/openai-chat-completions)。实际能否使用以对端部署和测试为准。当前只处理文本，不包含图像或三维生成调用。

比较模型时，选一份明确手动试用或无技能的同一任务书。自动启用的任务绑定原模型，另一模型需另建任务并重新验证。分别选择 A 和 B，核对发送预览相同，原始附件、员工姓名字段、原始聊天和路径没有被程序额外拼入。手填的需求或笔记仍可能包含私人内容，调用前需要查看。保留两个版本的答案，核对引用编号、设计限制和未决事项。错误时应返回失败，不允许自动转到另一服务。
