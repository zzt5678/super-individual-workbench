# 老板工作台 · 1.8.0

## Mini 的单一入口与更新

日常只用 `~/Applications/老板工作台.app`。在本机独立的临时目录中验证版本，测试副本放在应用目录之外。正式包使用 `--chat` 和原有的 Mini 专用公开配置，随包携带运行时。保留原 Bundle ID、端口 16229、数据目录和设备身份。

- 菜单栏和 Finder 再次打开时，已登录的桌面页面通过本机事件流接收聚焦请求。页面关闭或会话失效后，启动器才重新生成入口。浏览器是否能自动切到后台标签页取决于系统现有的自动化权限。
- 升级前检查当前任务、租约、未保存的编辑和草稿。备份 SQLite 数据库及项目部署清单，校验新包、签名和内置运行时。正常退出后将旧包移入应用目录外的备份，使用原路径安装。
- 已有空闲且登录有效的页面时，用 `open "$HOME/Applications/老板工作台.app" --args --reuse-tab` 启动。这个参数只用于更新时保留现有页面。服务就绪后在原页面刷新一次，核对数据、原登录和连续打开时的页面数量。没有现存页面时正常启动。
- 客户端回退时先保存最新数据。180.4 的启动器依赖 1.6.1 试用包里的运行时，回退到该构建时需恢复这一依赖，或用 180.4 的源码构建自带运行时的包。保留 1.6.1 的业务资料目录供既有只读组件使用。

## 每天打开的页面

桌面启动地址为 `/`。右上角「助手」和「设置」按需展开，不替换业务页面。旧的 `/assistant` 保留为兼容入口。只有主动选择「工作台和助手」，启动时才会同时打开侧栏。1.6.2 和 1.6.3 曾在修改无关设置时默认保存「对话」，本版不把旧默认值当作开启侧栏的决定。

首页数字由 [owner-day.mjs](../../studio/程序/src/owner-day.mjs) 汇总。组件在 [owner-day.js](../../studio/程序/src/owner-day.js) 和 [owner-day.css](../../studio/程序/src/owner-day.css)。[side-desk.js](../../studio/程序/src/side-desk.js) 只在点击时挂载到独立的 Shadow DOM。对话发起的业务变更由原存储处理，再读取修订号更新界面。既有编辑器有草稿时先保留输入。

- 待我处理、等交回和待分派以 Dispatch.home 为准。卡住与逾期优先，待验收、我来办可以分别筛选。提议待确认单列。
- 员工状态仅统计在岗成员。单人状态来自已记录的任务，不能推断当事人是否在线。今日新派按派工日期，近 30 天按完成日期。带任务编号的派工只计一次。管理页的「员工」和「员工状态」不随行业或自定义称呼改变。
- 项目进展显示已办完的任务数与任务总数，未设置任务时不显示虚构进度。公司资产分为资料、经验和已交付项目。经验按经验库自身的有效条目口径统计，不包含停用或待整理条目。
- 今天办完与近七天办完包括老板已完成的个人待办。将记录转派、收起普通随手记都不会增加完成数。重新打开待办后，同时撤销对应完成计数。

在 `studio/程序` 内运行 `node build.mjs --owner-preview ../演示配图 /目标目录/老板工作台-交互示例.html` 可生成独立示例。示例使用虚构记录，仅在页面内存中写入。独立 HTML 示例助手根据演示数据查询，不联网。Mac 应用的示例工作区支持执行本地示例任务。正式工作区不会混入示例记录。

## 体验与实现

- 从桌面端右上角打开助手。本机可以用自然语言改名称、行业、称谓、主色、字号和回复偏好，查看待办，核对 CSV，在文字 PDF 里检索。已知设置写入后回读，撤销会比对最新值。员工状态和公司资产查询也在本机完成。
- 交代工作与助手进入同一侧栏。当前工作台设置用弹窗打开，不新建会话。动作落在对应数据空间，成功回读后更新经营首页。
- 桌面构建固定 single 模式。只接受 auto 处理方式，不再探测本地账号，不展示模型切换和接单配置。长期接口使用设备专用服务与 Alma 执行核心，由模型决定工具组合。无连接时明确说明未执行。离线包不包含其他机器的地址、令牌或付费通道。
- 旧版独立模块的接单、模型与授权管理代码留作兼容，没有删除历史配置。桌面工作助手不向这些模块投递任务，也不从现有第三方连接收取答复。此项不注销历史业务网关连接。长期接口在服务端核对设备公钥指纹和专网地址，旧版测试接口继续使用原来的截止时间。
- 员工只写业务台账，无登录权限、账户创建或消息发送。可把添加员工、建立项目和指派工作放进一次预览，确认后作为一次业务提交。个人待办、查询和有明确定义的本地操作直接执行。
- [执行及恢复机制](HARNESS.md)。自动化测试中的旧三种模式是兼容层的回归，不代表产品入口。

## 本地测试与构建

测试用临时工作区、独立进程和本地模拟模型。在无真实凭据且仅允许回环通信的环境运行。不要指向业务实例。

```sh
(cd studio/程序 && node --test --test-concurrency=1 tests/*.test.mjs ../../operator/tests/*.test.mjs)
```

聊天相关代码在 studio/程序/src/desk。入口为 entry.mjs，engine.mjs 做任务分配，actions.mjs 与 profile.mjs 负责本地执行，journal.mjs 管状态与接单，partner.mjs 与 link.mjs 分别连接自有客户端和限时服务。普通业务接口在 gateway.mjs。更改前端后重建两份 index.html，检查 operator/client.sha256，新文件须先纳入 Git 清单。

在仓库根目录使用 Apple Silicon Mac 和经核验的 Node 24.24.0 darwin-arm64 发行目录。构建器复核 node 与 LICENSE 摘要，输出地址必须是新路径。仅本机测试签名，不作公开分发。

```sh
node operator/agent/build-mac.mjs "$OUT/老板工作台.app" "$NODE_DIST" --chat offline
```

1.8.0 沿用 1.6.2 的标识和数据目录，保留对话及日常记录。同时只开一个版本。1.6.1 的部署试用目录独立。

--chat-linked 仅供已经装好 1.6.1 的专用测试机复用固定运行时。Launcher 在启动前复核文件长度和散列。客户包不得写入模型密钥或服务端私钥。服务端凭据由独立进程读取，客户端只有公开连接信息。长期接口按证书有效期维护，agentVersion 为 1。客户端在本机保留设备私钥。旧验收通道按原期限结束。两类通道均不提供多租户访问。

构建 180.5 需要 Go 1.26 或更新版本和 macOS 命令行开发工具。STUDIO_GO 可指定 Go 二进制路径。Alma 依赖已固定在 operator/agent/alma/upstream，Go 构建不联网。

## 技术参考

借鉴 [Alma 的工具选择](https://alma.now/docs/features/tools)、[设置更新](https://github.com/yetone/alma/blob/dfb77dd524bfcd25822ca55ab3db1e7a46baddca/server-go/internal/settings/mutate.go)和[重复请求处理](https://github.com/yetone/alma/blob/dfb77dd524bfcd25822ca55ab3db1e7a46baddca/server-go/internal/idempotent/idempotent.go)，以及 [DeepSeek Harness 的执行循环](https://github.com/deepseek-ai/deepseek-harness/blob/22f5e5ba5fe4990824a6d5101e75d752763d9ac0/packages/core/agent-loop/src/agent.ts)与[执行前检查点](https://github.com/deepseek-ai/deepseek-harness/blob/22f5e5ba5fe4990824a6d5101e75d752763d9ac0/packages/session/session-checkpoint-policy/README.md)。按工作台原有模块实现，没有引入两套应用或新常驻服务。
