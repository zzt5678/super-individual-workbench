# 老板工作台

一个装在老板自己电脑上的工作台，自带一个真正能办事的 AI 助手。日程、待办、派活、员工、项目、客户、合同、应收应付、证照、资料和经验都放在一处，说一句话就能查、能改、能记。

[互动演示](studio/index.html) · [老板看的使用说明](studio/使用说明.md) · [发行方：接模型、发激活码](operator/brain/README.md) · [助手的设计](studio/程序/docs/brain.md)

## 它能帮老板做什么

- **说一句就办**：「周五下午三点和王总谈续约，提醒我带上旧合同」，日程、提醒直接写好，右边留一张回执，不对就点撤回。
- **什么都问得到**：「谁手上的活卡住了」「这个月还有哪些款没收」「上次那个客户为什么退回」，答案来自工作台里的真实记录，能点开看。
- **管住公司的家底**：合同、客户、供应商、设备、证照、应收应付放进台账，快到期、已逾期的会提前出现在首页和早上的简报里。没有合适的台账，让助手现建一个。
- **派活和验收**：派出去的活谁在做、发出去几天、有没有交回，一眼看到。助手拟好催的话，你复制去发。
- **接得住你的资料**：Word、Excel、PDF、聊天记录直接拖到页面上；指定一个资料文件夹，助手随时能翻；订阅手机日历，日程自动同步进来。
- **做得出东西**：报价说明、合同初稿、通知、对账表，直接生成 Word、Excel、PDF 或幻灯片下载。
- **在你原来的文件上改**：报价单、合同发给它，说要改什么，它改在原件上另存一份，格式、公式都留着，合计当场重算，并告诉你哪几格从多少变成多少。扫描件、手机拍的照片也读得出字（Mac；Windows 用系统自带的识别，未在实机验证）。
- **自己上网查**：规范、行情、供应商、对手的活动，搜完打开原文看，写明出处；网上的 PDF、Word、Excel 也读得了。
- **能动手，不只是出主意**：把一个开源项目的地址发给它，点一次同意，它就在一个独立的文件夹里自己准备环境、安装、配置、启动、检查，卡住了自己找原因。对账、批量处理文件这类要跑程序的活也一样。
- **做出来的页面连着你的台账**：给客户看的进度页、工地报数的小表单，经你同意直接看和写台账，台账一改页面跟着变，每一笔都能撤回。
- **到点自己做，有变化再叫你**：每周一对账、每两小时看一眼某个网页或某本台账，没变化不打扰。
- **管着不止一台电脑**：云服务器、门店电脑、NAS 加进来，它用 SSH 定时看一眼，磁盘快满、服务停了会说。动手前先问你，危险的命令每次单独问；专用的钥匙只在你这台电脑上。
- **照你公司的做法办完一整件**：报价、备货、接新客户、月底催款，它先找出公司存下的做法和价目，再算、写、派、记，一次办齐，和做法对不上的地方会说。
- **越用越懂你**：你定的规矩、客户的脾气、反复用的做法，助手会记下来，下次照着办。记了什么都能看、能改、能删。
- **每个行业一套底子**：装上行业包，台账、做法、岗位助手和常见问题就都有了。做完一家，可以把去掉客户信息的做法沉淀成新的行业包，给下一家用。

难以挽回的事（离岗交接、批量改动、删台账）会先出一张确认单，只有你点了才办。助手不能替你给任何人发消息。在 Mac 上，它动手时由系统隔开，碰不到你的其他文件；Windows 没有这层隔离，确认单上会写明。

## 两种 AI，可以一起用

| | 内置助手 | 你自己订阅的 AI |
|---|---|---|
| 怎么用 | 工作台右侧随时打开 | 在 Claude Code、Claude 桌面版、Codex 里直接说 |
| 怎么开通 | 粘贴一次激活码。模型由发行方配好，页面上没有账号和切换 | 「设置 → 接入我自己的 AI」复制一行命令 |
| 能做什么 | 全部能力 | 由你定：只看、提建议、替你整理、直接办事 |
| 数据去哪 | 问到的内容会发给发行方指定的模型服务，第一次使用时征求同意 | 问到的内容会经过那个 AI 的服务 |

两边用的是同一套工具、同一份数据、同一份记忆。换模型，公司的积累都还在。

## 试一下

用浏览器打开 [studio/index.html](studio/index.html)（一个文件，不用安装，也不用联网）。第一次打开会有一段 60 秒的导览，带你看：谁还欠我东西 → 一句话交代 → 交回与验收 → 退回就是在攒经验 → 待确认。看完可以自己随便点，刷新页面就恢复原样。里面的人名和项目都是编的，请不要填真实客户的资料。

正式使用时，下载仓库 ZIP 解压，打开 `studio` 文件夹，Mac 双击「打开老板工作台.command」，Windows 双击对应的 `.bat`。打开后先填一张小卡片（公司名、行业、怎么称呼你）就能用。根目录的 `index.html` 是旧版。

公开源码默认不连接发行方，不含可用的激活码或发行方 API 密钥。要让内置助手能用，看[发行方说明](operator/brain/README.md)。

---

## 写给开发者

零依赖：只用 Node.js 24 自带的模块（含 `node:sqlite`），没有包管理器、框架和打包器。前端是若干个全局作用域的 `.js` 文件，由 `build.mjs` 拼成一个 HTML；领域逻辑是前后端共用的纯函数 `.mjs`。

### 目录

| 位置 | 内容 |
|---|---|
| `studio/打开老板工作台.command` / `.bat` | 启动器（macOS / Windows；Windows 版未在实机验证） |
| `studio/使用说明.md` | 老板看的说明 |
| `studio/index.html` | 互动演示（构建产物，虚构数据） |
| `studio/程序/src/` | 全部源码：`domain.mjs`（`change()` 唯一写入口）、`server.mjs`、`store.mjs`、`ai*.mjs`、`gateway.mjs` 等；页面脚本 `*.js` |
| `studio/程序/src/brain/` | 内置助手：模型、工具循环、记忆、行业包、定时任务、信息源 |
| `studio/程序/src/packs/` | 行业包 |
| `operator/brain/` | 发行方网关、激活码管理、真实模型评测 |
| `studio/程序/tests/` | `node:test` 测试 |
| `studio/程序/docs/` | 维护文档，索引见下 |
| `studio/程序/examples/` | 虚构样例、便携技能、行业经验模板 |
| 根目录 `index.html`、`owner.md` | 旧的单文件主理人版，保留不动 |

### 运行、构建、测试

```sh
node studio/程序/src/local.mjs start     # 本机版，最后一行打印一次性打开链接
node studio/程序/src/local.mjs stop

cd studio/程序
node build.mjs                                   # 生成 index.html（服务用）和离线单文件副本
node build.mjs --showcase ../演示配图 ../index.html # 重建互动演示
node --test --test-force-exit tests/*.test.mjs ../../operator/tests/*.test.mjs ../../operator/brain/evals/*.test.mjs
```

数据目录默认在 macOS `~/Library/Application Support/StudioWorkbench`、Windows `%APPDATA%\StudioWorkbench`、Linux `~/.local/share/studio-workbench`，环境变量 `STUDIO_DATA` 可改。构建产物 `studio/index.html`、`studio/程序/index.html` 由集成步骤统一重建。

在仓库根目录用 `node operator/manage.mjs pack <新目录>` 生成客户包。修改分发文件后先重建网页并暂存要发布的文件，再运行 `node operator/freeze.mjs` 并核对清单。

### 维护约定

- 所有写入（老板操作、员工回单、内置助手、外部 AI、聊天导入）最终都是一条 `change(state, command, day, id)` 命令，可以撤销。内置助手和「可以直接办事」的外部 AI 直接写入并留回执；导入和其余外部 AI 只往「待确认」里放提议。
- 插进 HTML 的动态文本一律经 `h()` 转义；Host / Origin / Sec-Fetch-Site 校验不能退化。
- 不引入第三方依赖；新页面文件要加进 `build.mjs` 的清单。

### 对外能兑现的三句话

1. 资产换模型不丢：项目、资料、经验、做法、长期记忆都存在工作台里，换哪个模型来接都是同一份。
2. 数值核对对任何模型结果一致：尺寸核对由工作台用固定算法计算，不经过模型。
3. 方法类经验换模型需要抽查：做法是给模型读的文字，不同模型理解不同，换模型后先挑一两件事抽查。

### 文档索引

| 文档 | 内容 |
|---|---|
| [程序/README.md](studio/程序/README.md) | 技术说明：部署方式、数据与备份、更新 |
| [docs/brain.md](studio/程序/docs/brain.md) | 内置助手的架构、数据、工具、接口与安全边界 |
| [operator/brain/README.md](operator/brain/README.md) | 发行方：接模型、发激活码、看用量、评测 |
| [docs/陪跑手册.md](studio/程序/docs/陪跑手册.md) | 带一位新老板上手的操作清单 |
| [docs/inbox.md](studio/程序/docs/inbox.md) | 一句话预填、回单、撤回、待确认与长期记忆 |
| [docs/ops-api.md](studio/程序/docs/ops-api.md) | 服务端接口、身份、备份、启动器 |
| [docs/ai.md](studio/程序/docs/ai.md) | 助手顺手做的几件事：整理聊天、验收意见、简报、问一句，会发什么 |
| [docs/gateway.md](studio/程序/docs/gateway.md) | 对接网关：MCP、REST、访问令牌 |
| [docs/import.md](studio/程序/docs/import.md) | 聊天记录与往年资料导入 |
| [docs/ui-contracts.md](studio/程序/docs/ui-contracts.md) | 样式类名与前端全局能力 |
| [docs/dispatch.md](studio/程序/docs/dispatch.md) | 派活消息与员工回单 |
| [docs/skills.md](studio/程序/docs/skills.md)、[skills-home.md](studio/程序/docs/skills-home.md)、[skill-contracts.md](studio/程序/docs/skill-contracts.md) | 技能库与经验 |
| [docs/mobile.md](studio/程序/docs/mobile.md)、[deploy.md](studio/程序/docs/deploy.md) | 手机访问与部署 |
| [docs/qa.md](studio/程序/docs/qa.md)、[research.md](studio/程序/docs/research.md) | 验证记录与产品调研 |

请勿把客户资料、聊天记录、密钥或导出的记录提交到仓库。图标来自 Lucide，授权见 [icons/LICENSE](studio/程序/icons/LICENSE)。
