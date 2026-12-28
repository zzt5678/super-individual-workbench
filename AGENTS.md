# 给 Codex 的规矩

动手前先读完这一页，再读 [CLAUDE.md](CLAUDE.md)：那里写了每个文件管什么、「不能退回去的四条」和公开仓库的边界，对你同样算数。这一页只写怎么干活。两边有出入时，停下来问。

跟主人说话用中文，用老板听得懂的话。

## 这是什么

「老板工作台」：装在老板自己电脑上的工作台，管日程、派活、项目、员工、台账、做法，里面有一个内置助手。本事都在老板的电脑上。服务器只管两件事：核对身份、转发给模型。

目录、运行、构建看 [README.md](README.md)。助手以 [brain.md](studio/程序/docs/brain.md) 为准，改行为先改这份文档。派活看 [dispatch.md](studio/程序/docs/dispatch.md)。

## 主人要什么

1. **助手要更能干，不要更多限制。** 加东西前先说清它因此多办成了什么。安全靠老板点头和能撤回，不靠次数上限、提前叫停、缩小范围。
2. **不拿质量换速度，也不拿质量换省钱。** 省 token 只省「每次带过去的东西」，不减步数，不换差的模型，不少查。
3. **老板的原话照发。** 派活、催办的话不改写，要补充就加在后面。
4. **助手写的话就是答案。** 不用关键词、正则、固定文案去替换、拦截或凑答案。答得不好，改给它的资料、工具和提示词。
5. **要发给别人的话，直接看得到，旁边就能复制。** 不要让老板点进去再找。
6. **界面是白底、黑字、细线。** 颜色只用来表示状态。不加渐变、大圆角卡片、装饰图标、口号和表情。
7. **多余的可以删。** 删之前说明谁还会用到。

## 遇到这些就停，写清楚情况，等主人回话

停的意思是不再试别的路。**被拒绝、没权限、要密码、弹出警告，都不是要绕过去的障碍。** 不换命令、不换账号、不关校验、不改权限来完成同一件事。

- 任何「没有权限」「被拒绝」「需要确认」「不受信任」的提示。
- 要登录服务器，或改动服务器上的任何东西。另有一份专门的文档，照它做。
- 要删除、覆盖、移动不是你这次建的文件；要结束不是你这次开的程序。认不出是谁的，就当是别人的。
- 要推送、合并、改 `main`、发布、改仓库设置。
- 要用真实模型跑考题（花主人的钱）。先说跑几道、大约多少 token。
- 要下载或安装东西，或运行别处拿来的代码。
- 发现规矩之间打架，或者照做会让老板的数据丢失、泄露。
- 同一个问题改了两次还没好。说清试过什么，不要改第三次碰运气。

## 不能碰

- `studio/程序/conversation.local.json`、证书、设备私钥、激活码、绑定记录：不打印、不复制、不提交、不写进文档和回报。
- 真实数据文件夹：macOS 的 `~/Library/Application Support/StudioWorkbench*`，Windows 的 `%APPDATA%\StudioWorkbench`。里面的 `desk-device.pem` 丢了，服务就不认这台电脑。
- 已经安装的旧工作台和别的 AI 工具的配置：不安装、不启动、不修改。
- 真实客户的资料。例子、测试、截图一律用编的人名、公司、金额。这是公开仓库。

## 试用，只用这个办法

真实数据和真实模型都不会碰到。`<临时文件夹>` 用你自己新建的，端口不要用 4179。

```sh
STUDIO_LINK=off node studio/程序/src/local.mjs start <临时文件夹> 4390   # 最后一行是打开链接，只能用一次
STUDIO_LINK=off node studio/程序/src/local.mjs stop  <临时文件夹> 4390
```

不写临时文件夹会打开老板的真实数据。漏写 `STUDIO_LINK=off` 会连上真实线路，多绑一台设备。右上角可以切到「示例」，里面有编好的项目。

终端里没有 `node` 时，用 Codex 自带的：`$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node`，要 24 以上。

## 怎么改

1. 开工先看 `git status`。有不是你改的东西，先问，不要收拾。
2. 从 `feat/boss-brain` 开一个 `codex/<这一轮的名字>` 分支，一轮只做一件事。
3. 先写一条会失败的测试，把问题钉住，再改。改坏别处时缩小改法，不要一路加例外。
4. 顺手看到的别的毛病，记在回报里，不要一起改。
5. 不为了让测试通过去改测试的期望。确实是测试错了，单独说明为什么。

代码约定：

- CLAUDE.md「约定」一节照做：不加依赖、写入都走 `change()`、网页里的动态文字经过 `h()`、给老板看的字用大白话。
- 存储、备份、启动改了，旧数据要能照常打开。`tests/fixtures/edition18.json` 是 1.8 真写出来的样本，不能改也不能删。
- 服务端 `operator/chat/` 不加办事的逻辑；`old18.mjs` 还有客户在用，保持原样。

## 测试：只跑相关的

本机测试用的是假模型，不花钱，但不用每次全跑。在 `studio/程序` 里：`node --test tests/<名字>.test.mjs`。

| 改了 | 跑 |
|---|---|
| 派活的话、日子 `dispatch` `owner` | say when waiting dispatch owner owner-day |
| 写入、待确认 `domain` | domain domain-fixes dfix dfix2 inbox proposals undo |
| 助手 `brain/agent` `loop` `prompt` `shelf` | brain-kernel brain-thrift brain-api brain-work brain-figures |
| 助手的工具 `brain/tools` | brain-tools brain-code brain-search brain-calc |
| 工作间、设备 | brain-workshop brain-machines brain-devices brain-door |
| 页面 `*.js` `*.css` | ui-core assistant-ui home-ui company-ui chat-ui front-fixes tokens，加上截图 |
| 存储、备份、升级 | upgrade ops data-safety |
| 外部 AI 接入 `gateway` | gateway gateway-tokens mcp my-ai connect-ui queue |
| `operator/` | `operator/tests/*.test.mjs` |

每一轮收尾再加 `neutral snapshot build`。准备发布时才跑全套，命令在 README。

改了网页或分发的文件，收尾按这个顺序：

```sh
cd studio/程序 && node build.mjs && node build.mjs --showcase ../演示配图 ../index.html && cd ../..
git add -A operator studio && node operator/freeze.mjs && git add -A operator studio
```

## 改了界面

电脑（1280 宽）和手机（375 宽）各截一张改前、改后的图。写清完成同一件事，改前点几下，改后点几下。手机上按钮高度不低于 40，页面不能左右滑动。

## 交回时写这些，一页以内

1. 老板能感觉到什么变化。先说这个。
2. 改前改后的数或图。
3. 跑了哪些测试，结果如何。
4. **没做、没跑、没验证的，逐条写。** 跑不了的测试写明原因。没有就写「没有」。
5. 怎么退回去。

可以在自己的分支上提交，说明用中文写老板看得懂的话。推送和合并等主人开口。
