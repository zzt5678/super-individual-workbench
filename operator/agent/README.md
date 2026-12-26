# 设计所工作台 1.6 与独立 Agent

## 两条独立的使用路径

工作台通过 [agent-api.mjs](../../studio/程序/src/agent-api.mjs) 暴露仅本机、主理人、个人空间可用的接口。图纸检索和 CSV 核对都有应用内操作入口。命令行使用 [cli.mjs](../../studio/程序/src/agent/cli.mjs)，无需启动工作台、浏览器、模型或卡密服务。两者使用相同内核和能力实现，默认数据目录独立。

| 组件 | 职责 |
| --- | --- |
| [kernel.mjs](../../studio/程序/src/agent/kernel.mjs) | 注册能力、维护执行记录、并发控制、恢复与切换、可撤销的本机叫法、修复统计 |
| [runtime.mjs](../../studio/程序/src/agent/runtime.mjs) | 校验已审查的组件，写入独立代际目录，配置与启动子进程，设置超时及退出清理 |
| [capabilities.mjs](../../studio/程序/src/agent/capabilities.mjs) | 图纸搜索和 CSV 检查各自的安装契约、真实样例、业务动作与结果验证 |
| [planning.mjs](../../studio/程序/src/agent/planning.mjs) | 本机意图匹配、可选模型的请求构造与严格结果校验。未匹配时列出工具供选择 |
| [other-work.mjs](other-work.mjs) | 无工作台依赖的内容团队接入示例。只核对明确列出的必备内容和篇幅 |
| [feedback.mjs](feedback.mjs) | 离线汇总用户自愿导出的统计，按能力、版本、系统区分，不批量接收业务原文 |

### 本机运行

使用 Node.js 24.24.0。以下命令在源码根目录执行，示例把临时数据放在新目录。图纸解析使用 macOS PDFKit，客户不需要编译器。其他系统可使用清单服务，尚未进行跨平台发布验收。

```sh
DATA="$(mktemp -d)"
node studio/程序/src/agent/cli.mjs "$DATA" verify
node studio/程序/src/agent/cli.mjs "$DATA" import studio/程序/src/agent/samples/sample-a.pdf
node studio/程序/src/agent/cli.mjs "$DATA" find A-103
node studio/程序/src/agent/cli.mjs "$DATA" check studio/程序/src/agent/samples/tasks.csv
node operator/agent/other-work.mjs "$DATA" operator/agent/draft.json
node studio/程序/src/agent/cli.mjs "$DATA" report > "$DATA/report.json"
node operator/agent/feedback.mjs "$DATA/report.json"
```

同一数据目录同时只交给一个宿主进程使用。独立工具未打开网络端口。清单异常对应数据记录序号，包含表头、跳过空行。查找支持中文关键词和图号，仅使用已授权可读文字层。

## 如何增加一项能力

1. 以用户可检查的结果为目标，为这项工作准备正常、失败和边界样本，明确哪些数据留在本机。选择受信任的上游版本。先核对许可证、依赖来源、数据访问与构建完整性。
2. 参照内容示例实现一项能力。声明唯一的 id、显示名、版本及允许记录的动作名。实现 `install`、`check`、`open`、`verify`、`execute`。活跃实例要有 `alive()` 和 `close()`。可选 `inspect`、`hydrate` 与 `collect`。失败使用 `fault` 错误分类。代码或配置协议变化时提升版本，新增验收用例。
3. 在可信宿主启动时用 `createKernel({root,adapters})` 注册。新能力可在其他宿主单独运行。需要加入工作台时，再增加这个业务的参数验证、交互和授权说明。外部请求没有注册脚本的接口。
4. 工作流先 `launch`，等待 `wait` 返回的 `stage` 等于 `done`，再用 `execute`。程序存在或进程启动只表明中间步骤完成。必须通过样例、恢复数据并确认进程仍可用才切换。手动回退只使用通过当前版本校验的前一份安装。跨版本数据库迁移需要独立设计。
5. 通过完整回归后再发布。任意 GitHub 项目目前不能自动变成后台能力，未适配的仓库仍走 1.5 的受限环境准备流程。

## 两个真实服务

图纸使用 [MiniSearch 7.2.0](https://github.com/lucaong/minisearch) 和 macOS 自带的 PDFKit。先用两份样张验证正反例、页码和 PNG 渲染，再载入选定资料的本机副本。清单使用 [Papa Parse 5.5.3](https://github.com/mholt/PapaParse)，核对表头、编号、负责人、日期及行列数量。两项服务由工作台通过 IPC 启动，进程各自持有独立内存，无需静态端口分配。

两个 npm 包的上游完整性值和文件 SHA-256 在 [lock.json](../../studio/程序/src/agent/lock.json) 中。原始许可随包交付。锁文件只由维护人生成，不能根据客户机文件自动信任新版本。更新组件时要重新验证来源、版本及许可证，重新生成锁，跑两类样例再打包。若运行期间已有安装被改动，停止使用那一份并从内置包恢复。应用本身若已损坏，需要可信的新安装包。

## 模型、反馈与进化

- 常规安装与验收使用本机流程。只有客户主动选择时才调用自备模型。意图识别只给出注册工具或请求澄清。修复只允许重新启动或从受信任的离线包恢复。模型无权添加命令、文件名和任意程序。
- 发行方的新 `repair` 请求只在新版服务明确支持、有效的 setup 卡已绑定且用户同意时可用。遇到需要决策的故障最多发一次。只发送 capability、system、arch、problem 四个分类字段。同一张卡与工作区规划和普通项目部署共享一次总额度。自动任务卡不可使用。两个试用 App 都未绑定发行方。
- 本机只从已验收的修复结果中选择经验。按能力、版本、操作系统和架构分组。同一故障下，成功次数高于失败次数的办法才有机会优先使用。评价只进入统计，不直接改变执行权限。个人叫法由用户明确保存和删除，只选择工具，不会自动处理文件。
- 建议定期收集用户愿意提供的统计。每台设备只选择最新的一份累计报告，报告没有设备唯一标识，无法自动跨报告去重。区分启用率、实际工作成功率和明确反馈，把高频故障重新制成虚构回归题。用同一批题比较升级前后结果。涉及客户文件的问题要单独授权，不能从统计推测真实正文。
- 长期积累建议放在私有维护仓库。优先保护评测案例、集成经验、异常处置规则和经同意的反馈。客户机上运行的代码可被设备所有者读取，密钥、运营策略和未发布的评测集不随客户包分发。本地版没有自动改写程序或训练模型。

## 构建与交付

采用系统 AppKit 菜单栏启动器，浏览器显示现有工作台，退出菜单项可关闭本机服务。当前为 Apple 芯片 macOS 13.5 及以上目标的本地测试版。自带单独的 Node 运行时。通用包和个人包使用不同目录与会话，默认端口 16189 与 16179，端口冲突时改用可用的回环端口。主程序的局域网入口默认关闭。

修改 PDF 原生组件时，从源码根目录用 `sh operator/agent/build-reader.sh` 重建。只更新其他服务或样张时，审查源文件后执行 `node operator/agent/lock.mjs`。构建 Mac 应用需要维护端编译器及[官方 Node 24.24.0 macOS arm64 分发包](https://nodejs.org/dist/v24.24.0/)。先验证归档 SHA-256 为 `a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14`，再使用解压目录。

```sh
(cd studio/程序 && node build.mjs && node build.mjs --showcase ../演示配图 ../index.html)
git add studio/程序/src studio/程序/index.html studio/index.html studio/使用说明.md
node operator/freeze.mjs
(cd studio/程序 && node --test --test-concurrency=1 tests/*.test.mjs ../../operator/tests/*.test.mjs)
node operator/agent/build-mac.mjs "<新输出目录>/设计所工作台.app" "<node-v24.24.0-darwin-arm64目录>"
```

仅在为工具所有者制作私用版时给构建命令追加受信任的本机只读工具目录。个人版不能作为通用安装包发送。当前只做本地临时签名。正式发布前还需 Developer ID 签名、公证、独立干净机器验收与更新恢复测试。
