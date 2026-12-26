# 老板工作台

**1.8.0 （180.6）源码版**打开就是今日概览。老板可以先处理受阻和待验收的工作，查看员工进度，再从项目、资料库和经验库回看公司积累。交代工作和助手共用同一个侧栏。设置只打开表单，日常操作无需管理模型账号。

界面、数据口径和打包方式见 [老板首页与侧栏](operator/chat/README.md)。桌面版使用独立交付包。此处提供源码、构建脚本和虚构案例。演示人员使用代号，项目、商户和联系方式仅用于测试。部署时请自行填写服务配置。仓库不含设备凭据、业务数据库或个人聊天资料。

[下载互动演示](studio/index.html) · [安装和使用](studio/使用说明.md) · [部署、授权与发卡](operator/README.md) · [旧版主理人工作台](owner.md)

## 它能帮你做什么

- **一句话交代**：写「蓝雀周五前把平面图给我」，人、项目、日期自动认出来，生成一段发给他的消息，你自己在聊天工具里发。
- **追和收**：派出去的活谁在做、发出去几天、有没有交回，一眼看到；拖了就点「催一下」。
- **验收和退回**：交回的东西点一下验收；退回时写一句哪里要改，改好验收后「上次为什么改」自动记成经验。
- **聊天记录变待办**：把聊天工具里的聊天贴进来，找出交代的事、别人答应你的事、客户的要求，先放进「待确认」，你点头才算数。
- **每天自动读聊天记录**：导出工具每天把聊天放进一个文件夹的话，在设置里接上它，工作台每天只读新增的部分，交给你的 AI 整理。只读，不改里面的文件；不读聊天软件自己的数据。同事、组、称呼、项目进度也可以让 AI 从聊天里理出来，你一条条确认。
- **经验越攒越多**：所里的做法和规矩都在「技能库」，派类似的活、验收类似的东西时会自动提醒。员工和 AI 都照着做。
- **接上 AI 更省事**：可以接常见的大模型，也可以接你自己的 Claude、ChatGPT 订阅。AI 写的都是草稿，你确认了才生效；不接也照常能用。

### 1.6 本机助手与独立 Agent

Apple 芯片 Mac 内测应用自带 Node 24。图纸检索和任务清单检查各自运行在独立进程，使用本机内部通信，只有真实样例检验通过才接入。图纸可按项目保存并跨启动检索，清单只在当前检查中使用。可查看运行记录、登记常用叫法、反馈效果及手动导出不含业务原文的统计。

[开发与验收](operator/agent/README.md) · [独立内核](studio/程序/src/agent/kernel.mjs) · [跨行业示例](operator/agent/other-work.mjs)

### 1.5 本机工具与部署

首页可进入本机工具。个人副本可连接已获授权的本机只读会话查询工具，按会话和日期预览、选择性保存。工具程序、凭据和记录不随客户包分发。通用版另支持本机明文文件夹增量整理。

从内置项目、公开 GitHub 或本机目录检查入口和依赖。静态项目可启动并验证本机页面。Node 和 Python 可准备锁定依赖和声明式本机配置，显示实际完成阶段。安装可停止、重新打开或归档。新增项目和自适应配置见[项目接入说明](operator/项目接入.md)。

### 工作区与授权

在本机检查 6 项开发工具，按设计归档、资料整理或开发协作准备工作区。一张部署卡可选择一次工作区规划或一次项目部署。项目部署允许在同一任务内进行有限修复。自动任务卡需单独激活和开启，目前仅用于每天给待办类别排序。

项目记录默认保存在本机。使用发行方服务时，部署规划只发送系统类型、架构、场景、工具状态或项目分类、可行动作及错误类别，排序只发送五项数量。自备模型和外部助手能看到的资料范围请参阅[使用说明](studio/使用说明.md)。

## 试一下

用浏览器打开 [studio/index.html](studio/index.html)（一个文件，不用安装，也不用联网）。第一次打开会有一段 60 秒的导览，带你看：谁还欠我东西 → 一句话交代 → 交回与验收 → 退回就是在攒经验 → 待确认。看完可以自己随便点，刷新页面就恢复原样。里面的人名和项目都是编的，请不要填真实客户的资料。

正式使用时，下载仓库 ZIP 解压，打开 `studio` 文件夹，Mac 双击「打开设计所工作台.command」，Windows 双击对应的 `.bat`。从首次引导的「检查环境」或「设置 → 部署与授权」开始。根目录的 `index.html` 是旧版。

公开源码默认不连接发行方，不含可用卡密或发行方 API 密钥。授权服务只处理部署和待办排序。[查看发行方部署指南](operator/README.md)。

---

## 写给开发者

零依赖：只用 Node.js 24 自带的模块（含 `node:sqlite`），没有包管理器、框架和打包器。前端是若干个全局作用域的 `.js` 文件，由 `build.mjs` 拼成一个 HTML；领域逻辑是前后端共用的纯函数 `.mjs`。

### 目录

| 位置 | 内容 |
|---|---|
| `studio/打开设计所工作台.command` / `.bat` | 启动器（macOS / Windows；Windows 版未在实机验证） |
| `studio/使用说明.md` | 老板看的说明 |
| `studio/index.html` | 互动演示（构建产物，虚构数据） |
| `studio/程序/src/` | 全部源码：`domain.mjs`（`change()` 唯一写入口）、`server.mjs`、`store.mjs`、`ai*.mjs`、`gateway.mjs` 等；页面脚本 `*.js` |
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
node --test --test-concurrency=1 tests/*.test.mjs ../../operator/tests/*.test.mjs
```

数据目录默认在 macOS `~/Library/Application Support/StudioWorkbench`、Windows `%APPDATA%\StudioWorkbench`、Linux `~/.local/share/studio-workbench`，环境变量 `STUDIO_DATA` 可改。构建产物 `studio/index.html`、`studio/程序/index.html` 由集成步骤统一重建。

在仓库根目录用 `node operator/manage.mjs pack <新目录>` 生成客户包。修改分发文件后先重建网页并暂存要发布的文件，再运行 `node operator/freeze.mjs` 并核对清单。

### 维护约定

- 所有写入（老板操作、员工回单、平台 AI、外部助手、聊天导入）最终都是一条 `change(state, command, day, id)` 命令；AI 和导入只往「待确认」里放提议。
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
| [docs/陪跑手册.md](studio/程序/docs/陪跑手册.md) | 带一位新老板上手的操作清单 |
| [docs/inbox.md](studio/程序/docs/inbox.md) | 一句话预填、回单、撤回、待确认与长期记忆 |
| [docs/ops-api.md](studio/程序/docs/ops-api.md) | 服务端接口、身份、备份、启动器 |
| [docs/ai.md](studio/程序/docs/ai.md) | 平台 AI：接入类型、用途、提示词、上限 |
| [docs/gateway.md](studio/程序/docs/gateway.md) | 对接网关：MCP、REST、访问令牌 |
| [docs/import.md](studio/程序/docs/import.md) | 聊天记录与往年资料导入 |
| [docs/ui-contracts.md](studio/程序/docs/ui-contracts.md) | 样式类名与前端全局能力 |
| [docs/dispatch.md](studio/程序/docs/dispatch.md) | 派活消息与员工回单 |
| [docs/skills.md](studio/程序/docs/skills.md)、[skills-home.md](studio/程序/docs/skills-home.md)、[skill-contracts.md](studio/程序/docs/skill-contracts.md) | 技能库与经验 |
| [docs/mobile.md](studio/程序/docs/mobile.md)、[deploy.md](studio/程序/docs/deploy.md) | 手机访问与部署 |
| [docs/qa.md](studio/程序/docs/qa.md)、[research.md](studio/程序/docs/research.md) | 验证记录与产品调研 |

请勿把客户资料、聊天记录、密钥或导出的记录提交到仓库。图标来自 Lucide，授权见 [icons/LICENSE](studio/程序/icons/LICENSE)。
