# 专线：只管放行和转发的模型服务

它只做两件事：**看是谁在问，放不放行；放行的，加上模型名和厂商密钥，原样转给厂商，再把回答原样转回去。** 岗位说明、工具、记忆、公司资料、怎么拆步骤、怎么用回答，全在老板自己电脑上的工作台里，服务器上没有，也不留。所以工作台升级，一般不用动服务器。

给一台或几台电脑用。每台电脑有自己的设备密钥；配置里带一个激活码，第一次有效请求就把它和这台电脑绑在一起，以后只认设备密钥，不带码也行。客户多了换成 [brain/](../brain/README.md) 的网关，两种的比较在那份说明里。

| 文件 | 作用 |
| --- | --- |
| [service.mjs](service.mjs) | 放行：核对签名、激活、到期。转发：加上模型、密钥、发行方的开关和最长回答，别的原样过去。对话内容不落盘，也不进日志 |
| [device.mjs](device.mjs) | 实际启动的程序，走专用内网地址：按激活码自动绑定电脑，或只给一台事先登记好指纹的电脑用。硬盘上只留请求编号，和哪个激活码归哪台电脑（都是指纹，不是原文）；这个文件夹别随便删，删了没写进名单的绑定就没了 |
| [old18.mjs](old18.mjs) | 只给还在用 1.8 的电脑。1.8 自己不会写给模型的请求，要服务代写，所以这一段单独留着。都换成 2.0 以后，写 `STUDIO_CHAT_OLD=off` 关掉 |
| [check.mjs](check.mjs) | 在老板电脑上跑，核对服务通没通：1.8 的格式、新格式、用工具、同时几件、长内容、中途停下、陌生电脑进不来。`--port` 先试旁边的端口，`--who` 报出这台电脑的登记信息 |
| [studio-mini-agent.service.example](studio-mini-agent.service.example) | systemd 示例 |
| [DEPLOY.md](DEPLOY.md) | 升级服务、环境变量、怎么看它通没通、怎么退回去 |

不放过去的，只有会另外花发行方钱的：换别的模型、一次要好几份回答这类字段直接去掉；要用厂商自己收费的工具（例如联网搜索），整个请求退回。

工作台这一侧在 `studio/程序/src/brain/link.mjs` 和 `studio/程序/src/desk/`：`link.mjs` 签名和连接，`protocol.mjs` 是两边共用的格式，`agent-wire.mjs` 是 1.8 的格式。规则见 [docs/brain.md](../../studio/程序/docs/brain.md) §7。连接信息放在客户程序目录的 `conversation.local.json`，不进公开仓库；设备私钥 `desk-device.pem` 只在客户的数据目录里。

测试：`node --test operator/tests/chat-server.test.mjs operator/tests/mini-agent.test.mjs`，用本机的假模型，不联网。
