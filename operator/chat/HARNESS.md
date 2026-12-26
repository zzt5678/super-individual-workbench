# 老板工作台的执行流程

## 180.4 使用的现成代码

桌面主入口位于 [engine.mjs](../../studio/程序/src/desk/engine.mjs)。长期接口可用时，个人工作区发出的自由文本直接进入 [agent.mjs](../../studio/程序/src/desk/agent.mjs)，由模型理解要求和更正。旧本机匹配保留给未接入模型的版本、旧通道和独立示例。

[StudioAgent](../agent/alma/main.go) 直接编译并调用 Alma 的 [GenerateText](../agent/alma/upstream/ai/generate_text.go)。[固定上游版本](https://github.com/yetone/alma/tree/dfb77dd524bfcd25822ca55ab3db1e7a46baddca/server-go/ai) 对应的 ai、provider、providerutils、jsjson 四个包共 37 个 Go 源文件，未修改。许可见 [LICENSE](../agent/alma/upstream/LICENSE)，校验表见 [alma.sha256](../agent/alma/alma.sha256)。构建时核对上游文件内容。外层适配代码负责把工作台注册的工具以及模型返回值交给 Alma。没有打包 Alma 桌面界面、账户库、其他模型供应商、邮件或社交渠道。

工作台通过标准输入输出与该进程通信。每一轮由 Alma 准备可用工具、发起模型生成、调用工具、把调用与结果按编号配对、续接下一步并决定停止。DeepSeek 使用原生工具调用。普通模型文字不会转换为指令。工具结果由工作台按用途给出摘要，原始业务库、导入文件、微信快照和运行凭据不进入模型请求。用户发给助手的文字、相关前文和必要的工具参数与执行状态会经专用服务处理。

参考 [DeepSeek Harness 的回合与步骤](https://github.com/deepseek-ai/deepseek-harness/blob/22f5e5ba5fe4990824a6d5101e75d752763d9ac0/packages/core/agent-loop/src/agent.ts) 的结果入账与恢复方式。会话和业务记录分别存放在 SQLite。提交前保存业务检查点，写入和回读核验位于同一事务。重新打开工作台时用同一请求、空间、操作者和修订号核实中断的提交。一般对话的工具过程可查看，但应用被强制中断后不会自动重放未核实的外部操作。

## 工作台提供的工具

- 从同一工作区检索记录。模型可以直接选工具，也可以结合上一轮的结果继续操作。当前项目引用按已核实的项目 ID 解析。
- 建档、跟进、改期、办结与员工登记共用现有业务层。同一批提交的项目与任务按实际 ID 核对。无法唯一匹配时保留原记录。需要人核对的计划集中展示一次。
- 计算和制表在独立的 JavaScriptCore 进程中完成，只接收当前工作区的精简数据、上次结果表及公式。没有引入系统命令、文件和网络接口。可下载的表格来自实际返回的二维数据。处理私有数据生成的结果留在本机。
- GitHub 输入支持固定提交、仓库与子目录。按子目录逐级核对 Git 树。已有适配组件由仓库、路径和版本识别。工作台记录上次安装结果，不自动删除用户纠正目标前已安装的软件。
- 微信资料库只接已授权的本机明文快照。组件验收使用临时合成数据，用户选择快照后才能查个人资料。样例路径与个人查询路径分别核对。

## 验收

在临时数据目录使用真实签名组件。设置 STUDIO_AGENT_DIR 指到含 StudioAgent 和 StudioCompute 的目录。用空 HOME 和只允许回环网络的单元测试环境，运行 studio/程序/tests 与 operator/tests。离线验收覆盖中断、重放、误写、无效输入和工具反馈。另在绑定的 mini 上用独立工作区和临时 Chrome 验收真实上游、GitHub 和实际下载的结果文件。
