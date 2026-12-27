# 给老板的 Mac App

把 `studio` 文件夹打成一个双击就能开的 App。文件夹版（双击启动器）的打包见 [../README.md](../README.md)。

| 文件 | 作用 |
| --- | --- |
| [build-mac.mjs](build-mac.mjs) | 打包：校验 Node、按清单复制程序、放进开通信息、编译菜单栏启动器、签名 |
| [launcher.m](launcher.m) | 菜单栏启动器：起停本机服务，在浏览器里打开工作台 |

```sh
node operator/agent/build-mac.mjs "<新输出目录>/老板工作台.app" "<node-v24.24.0-darwin-arm64 目录>" --boss <助手怎么开通>
```

要一台 Apple 芯片的 Mac、苹果的命令行开发工具（`xcode-select --install`）和[官方 Node 24.24.0 macOS arm64 分发包](https://nodejs.org/dist/v24.24.0/)。先验证归档 SHA-256 为 `a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14`，再使用解压目录。不需要 Go。打包前先按根目录 [README](../../README.md) 重建网页、刷新 `operator/client.sha256`。

| 最后一项写 | 老板打开以后 |
| --- | --- |
| `conversation.json` 的路径 | 用设备签名的专线。第一次使用前问一次是否同意 |
| 激活码文件的路径（里面是 `WBAI1.` 开头的激活码，或者网关 `--file` 写出的设置） | 用网关。第一次使用前问一次是否同意 |
| `offline` | 工作台照常能用，助手等老板在「设置 → 助手」里填激活码 |

前两种的 App 里有这一位老板的开通信息，一位老板打一个，不要发到群里。老板自己填过激活码后，以激活码为准。已经到期的配置、激活码和证书会被拒绝，不会打出一个打开就用不了的 App。

- **数据**在 `~/Library/Application Support/StudioWorkbench-Conversation-1.6.2`，和 1.8 的 App 是同一个文件夹，三种开通方式都一样。1.8 的老板换上新 App，记录、登录和设备密钥 `desk-device.pem` 都接着用，专线不用重新绑定，第一次打开时自动升级。标识（`local.studio.workbench.chat162`）和端口（16229）也没有变，两个版本不会同时运行。用「打开老板工作台.command」的文件夹版数据在 `StudioWorkbench`。App 第一次打开、自己还没有记录时，会把那里的记录、公司名和设置完整复制一份过来，原来的不动；以后两边各记各的，所以换成 App 以后就只用 App。复制没有成功时会在「设置 → 数据与备份」里说明，下次打开再试。设备密钥两边共用：App 自己的文件夹里没有时，用 `StudioWorkbench` 里的那一把，也没有就建在那里。
- **更新**：先从菜单栏退出旧的 App，备份上面的数据文件夹，再用新的替换。2.0 写过的数据不要再用 1.8 打开。
- **App 里有什么**：官方 Node 的 `bin/node`、`operator/client.sha256` 里的程序文件、图标和菜单栏启动器。程序目录里的 `desktop-seat.local.json` 表示这是给老板的 App，没有模型时也靠它认出数据文件夹。
- **工作间**直接用 App 里的 Node。没有带 npm，要用时助手会自己装一份完整的 Node，这一步要联网。git 和 python3 来自苹果的命令行开发工具，老板的电脑上可能没有。
- **打不开时**，弹窗里写原因：磁盘满了、文件夹不让写、记录文件坏了又没有备份、另一个工作台正开着。这句话是 `desktop.mjs` 退出前写的一行 `why …`。
- 只有本机临时签名，没有公证。别的电脑第一次打开会被系统拦下。

检查 App：`STUDIO_NODE_DIST="<Node 目录>" node --test operator/tests/mac-app.test.mjs`。测试按启动器的方式运行 App 里的 Node，使用临时的个人文件夹，不打开浏览器，不联网。手上没有官方 `LICENSE` 时，可以用 `STUDIO_TEST_BUILD=1` 试打一个 `offline` 的 App。它的名字带「试打」，不能发给任何人，这个开关也不能和真实的开通信息一起用。
