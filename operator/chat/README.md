# 专线：按设备签名认人的模型服务

给一台或几台电脑用的模型服务。每台电脑有自己的设备密钥，不用激活码。客户多了换成 [brain/](../brain/README.md) 的网关，两种的比较在那份说明里。

| 文件 | 作用 |
| --- | --- |
| [service.mjs](service.mjs) | 服务本身：核对签名，转发消息、工具和图片；硬盘上只留请求编号，不留对话内容 |
| [device.mjs](device.mjs) | 只给一台事先登记好的电脑用的版本，走专用内网地址 |
| [studio-mini-agent.service.example](studio-mini-agent.service.example) | systemd 示例 |
| [DEPLOY.md](DEPLOY.md) | 升级服务、环境变量、怎么看它通没通、怎么退回去 |

工作台这一侧在 `studio/程序/src/brain/link.mjs` 和 `studio/程序/src/desk/` 的 `link.mjs`、`protocol.mjs`、`agent-wire.mjs`，协议和退回旧格式的规则见 [docs/brain.md](../../studio/程序/docs/brain.md) §7。连接信息放在客户程序目录的 `conversation.local.json`，不进公开仓库；设备私钥 `desk-device.pem` 只在客户的数据目录里。

测试：`node --test operator/tests/chat-server.test.mjs operator/tests/mini-agent.test.mjs`，用本机的假模型，不联网。
