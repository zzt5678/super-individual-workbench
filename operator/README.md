# 发行方部署与发卡

工作台可以离线检查本机、准备工作区。只有需要由发行方支付在线模型调用费时才需要下面的服务。服务端与客户机使用不同的安装目录和凭据。

```text
客户浏览器 → 本机工作台 → HTTPS /v1/assist → 发行方服务 → 在线模型
                   │                      │
           设备签名、操作预览        绑定、额度、固定任务、结果校验
                   ↓                      ↓
          确认后创建新工作区          卡表和计次记录
```

## 两种卡

| 卡种 | 何时调用 | 送入模型的业务字段 | 允许的返回值 |
| --- | --- | --- | --- |
| setup 工作区 | 与项目部署共用一份额度 | 操作系统、架构、用途、6 个工具是否存在 | 固定操作 ID 和缺失工具 ID |
| setup 项目部署 | 经用户确认启动同一任务，30 分钟最多 3 次模型决策 | 系统、架构、来源分类、工具状态、说明标签、可用与已试动作、错误类别 | 一个允许的动作 ID |
| setup 本机服务排错 | 用户选择“允许部署卡排错”后，只在需要判断的首次故障上使用，同样占一份 setup 额度 | 工具、系统、架构、故障类别 | 重启或从固定离线包恢复 |
| daily 自动任务卡 | 另行绑定并主动开启，正式空间有事才用，每个 UTC 日至多一次 | 待验收、受阻、等决定、待确认、未发出数量，各为 0–99 | 非零类别的排序 |

激活和刷新授权状态不调用模型。卡的有效期从发行开始计算。服务端以 UTC 零点为分界，客户电脑只负责提示和在本机服务运行期间检查是否有待办。模型不接触客户本机路径、客户文件、项目名、待办正文或聊天记录。上述限制只适用于这两类任务。客户自备模型、外部助手、粘贴和文件夹导入的资料范围见[客户说明](../studio/使用说明.md)。

1.6 的个人试用包和通用 DMG 均不预置服务地址。支持 1.6 的授权服务会明确返回 repair 能力标记。客户端不会向旧服务发送排错请求。原有项目部署的三轮上限不适用于这项单次诊断。详见[本机 Agent 指南](agent/README.md)。

## 1. 服务端

建议放在发行方管理的 Linux 主机上，与网站、通用模型接口和其他账户分开。使用单独的域名、专用的在线模型凭证、非特权用户和独立的 SQLite 账本。安装 Node.js 24，核实其路径和 `node:sqlite` 可用。只需部署以下代码，保持相对目录不变。

```text
/opt/studio-assist/
  operator/manage.mjs
  operator/provider.mjs
  operator/relay.mjs
  studio/程序/src/managed-policy.mjs
```

1. 由管理员建立无交互登录的 `studio-assist` 用户和同名组。代码由管理员维护，服务账户只读。主密钥交给密钥管理器或写入仅 root 可读的 `/etc/studio-assist/provider.key`。勿写进仓库、命令行参数、前端环境变量、客户的「内置 AI」或聊天。
2. 核对 [systemd 示例](studio-assist.service) 中的 Node 路径、用户、端口和上限。示例使用 [LoadCredential](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html) 将密钥文件交给服务。服务只绑定 `127.0.0.1:4781`。账本位于 `/var/lib/studio-assist/cards.sqlite`。服务账户应独占该目录，备份时使用 SQLite 一致性快照并妥善加密。
3. 安装单元前用 `systemd-analyze verify` 核对目标机器。服务启动后用 `systemctl status studio-assist` 和 `ss -lnt` 核对监听范围。直连外部必须经 HTTPS。参考 [Nginx 示例](nginx.conf.example) 只转发一个路径，替换域名和证书后先 `nginx -t`。现有隧道需在可信入口完成限流，避免把代理地址误当成所有客户的 IP。禁止记录请求体、授权头、卡密或上游原始响应。不要开启缓存、网关重试或通用 API 路由。
4. 在发行方服务目录运行以下不计费检查。空签名预期返回 400，通用模型接口预期返回 404。再用一张专门的测试卡验收正式链路，确认一次调用后余额和日志正确，最后停卡。正式联调会使用模型账户余额。

```sh
curl -i -H 'Content-Type: application/json' -d '{}' https://assist.example.com/v1/assist
curl -i -H 'Content-Type: application/json' -d '{}' https://assist.example.com/v1/chat/completions
```

服务端使用运维人员配置的兼容接口。部署及排序任务要求模型支持 JSON 输出。服务端校验计划，拒绝未知步骤和多余字段。

## 2. 发卡和停卡

在同一主机的私有终端操作。下面的辅助函数显式选中服务的账本，避免误在管理员家目录发卡。

```sh
studio_cards() {
  sudo -u studio-assist env STUDIO_OPERATOR_DIR=/var/lib/studio-assist \
    /usr/bin/node /opt/studio-assist/operator/manage.mjs "$@"
}
studio_cards issue setup 7
studio_cards issue daily 30 20
studio_cards list
studio_cards revoke <替换为卡号>
```

第一张可在 7 天内规划一次，第二张在 30 天内累计最多使用 20 次。只在发卡时显示完整卡密，客户收到后应尽快激活。库存仅显示卡号、用途、期限、绑定情况、停用状态和已使用次数。换机、丢卡或疑似共享时先停用旧卡，再按可用额度补发。停卡不能取消已经发出的模型请求。

## 3. 交给客户

在发行方电脑上，从可信的完整发布版本运行。输出目录必须尚不存在。客户无需手填服务端地址。客户只收程序包和单独交付的卡密。

```sh
node operator/manage.mjs pack ../studio-client https://assist.example.com
```

省略地址会生成仅本地版本。打包程序按 [SHA-256 清单](client.sha256) 校验并逐项复制。地址写入 `程序/managed-service.json`，公开仓库没有该文件。打包完成后保留 macOS 启动器执行位，更新客户电脑时重新分发同一授权地址的包。不要整包拷走客户数据目录。

开发维护者改过分发文件时，先重建两个入口并暂存要发行的文件，然后运行 `node operator/freeze.mjs` 更新清单，人工核对清单差异再提交。清单用来发现误打包和文件变化，无法保护已被替换的仓库或打包程序。通过可信渠道交付并单独核对下载包。客户安装包没有发行方服务和账本。

## 4. 控制用量

| 参数 | 默认值 | 含义 |
| --- | ---: | --- |
| STUDIO_DAILY_CAP | 50 | 全体客户共用的 UTC 日请求上限 |
| STUDIO_MINUTE_CAP | 6 | 最近 60 秒的上游调用上限 |
| STUDIO_CONCURRENCY | 2 | 单个服务进程同时在途的调用上限 |
| STUDIO_OPERATOR_PORT | 4781 | 本机回环端口 |

这些是保守起始值，按试用量调整。单一实例、单一持久账本，不要复制账本后分别发卡。还应在供应商侧设置独立预算和告警（如支持），请求次数不能精确等同于金额。服务端在请求上游前用事务预留次数。同卡同周期只允许一份结果。超时、无效结果和不确定的中断不会触发自动补发。已有成功结果可点「刷新状态」找回。失败或额度耗尽会暂停每日任务。

工作台生成 Ed25519 密钥对，卡首次兑换绑定公钥。后续请求须带匹配签名、时间戳和一次性随机数。服务端校验 120 秒时差，账本记录随机数防重放。卡密只存摘要。任务表记录时间、用量、请求摘要和固定选项，不留用户的原始请求。客户本机的 `managed-device.pem` 和 `managed-state.local.json` 不进业务数据库备份。Windows 还需保证账户目录权限独立。

**仍有的风险**　软件绑定无法阻止有管理员权限的客户复制本机凭据、转借已授权设备或篡改检测结果。这样做仍受同一卡、同一用途和同一上限约束。主机管理员或被入侵的发行方服务可能读取主密钥。发现异常先关闭转发或停服务、停用受影响的卡、在供应商处轮换密钥，再查账本。恢复过期的账本可能恢复已停卡或重置用量，先对账再开放。建议参考 [OWASP 密钥管理](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html) 和 [API 用量限制](https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/)。

## 5. 扩展工具与验收

1.5 项目部署的接入、打包和验证见[项目接入说明](项目接入.md)。旧客户端继续使用 run，1.5 客户端仅对宣告 deploy 能力的服务启用新链路。服务端必须同步更新 provider.mjs、relay.mjs 和 managed-policy.mjs。客户端本地版可独立使用，开发完成不代表线上服务已升级。

项目部署使用同一张 setup 卡的 once 记录。deploy_steps 记录每轮请求摘要和选定动作，首轮在 jobs 计费，其余轮次仍分别计入每分钟和每日上限。同一设备对同一轮相同内容重新签名可以取回已完成结果。同一签名的直接重放被拒绝。用户中止或上游超时不会自动重扣或自动退款。停用、过期、不同任务、非连续轮次或超时后停止。原始安装日志、项目文件、用户路径、聊天记录均不发往服务。

[工具目录](../studio/程序/src/managed-policy.mjs) 维护开源主页、人工核对的用途说明和操作 ID。链接供人查阅，模型收到的是目录里的说明。工作台不会抓取网页执行其中的命令。新增项目时，把固定检查和文件模板放进 [workspace.mjs](../studio/程序/src/workspace.mjs)，同步修改服务端允许的输入、前端预览、测试和分发清单。只在新目录写入，不允许模型提供路径、下载或脚本。参考 [OWASP 对外部内容的处理建议](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html)。

本机可运行 `node --test --test-concurrency=1 operator/tests/*.test.mjs`。使用临时目录和模拟模型，覆盖发卡、签名、重放、并发、额度、超时、撤销、客户端恢复和打包。线上域名、真实在线模型返回及账单、Windows 启动器需要分别验收。

回退时关闭该独立路由和服务，保留账本，恢复之前的代码与配置。已有工作区和用户业务数据独立保留，客户可继续用本机功能。

## 托管模型配置

在服务主机创建仅运维人员可改的 /etc/studio-assist/provider.env。填写 STUDIO_CHAT_ENDPOINT（完整 HTTPS 对话接口地址）和 STUDIO_CHAT_MODEL（实际模型 ID）。模型须支持 Chat Completions、工具调用和流式返回。密钥由服务管理器通过 provider 凭据提供，勿提交到仓库。直接运行管理端时也可以设置 STUDIO_MODEL_KEY_FILE。客户端只使用 studio-chat 作为协议代号。
