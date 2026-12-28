# 专线服务升级

**服务只管放行和转发**：看是谁在问，加上模型和密钥，原样转给厂商。办事的本事都在老板电脑上的工作台里，不要往服务器上搬。只有还在用 1.8 的电脑要服务替它写请求，那一段单独在 `old18.mjs`。

做法：**旧服务不停，新服务放在旁边、换个端口跑起来；在老板电脑上核对全过，再切过去。** 旧服务的程序、设置一个字都不改，退回只要停新的、开旧的。

先升级服务，再给老板换新的工作台也行，反过来也行：新工作台遇到旧服务会自己用老办法；1.8 的工作台遇到新服务照旧能用，只是超过 1.2 万字的回答它收不下，服务重启时正在写的那句要再问一次。

下面用到的名字，先按服务器上的实际情况换掉：

| 名字 | 意思 |
| --- | --- |
| `旧服务` | 现在在跑的 systemd 服务名，仓库里的例子叫 `studio-mini-agent` |
| `PORT` | 正式端口，和 `conversation.local.json` 里的 `port` 一样 |
| `TRY` | 试用端口，没人用的，例如 `PORT` 加 1 |
| `/opt/studio-agent-2` | 新程序的文件夹，要是新的 |
| `/opt/studio-assist/node` | Node，用旧服务启动命令里的那一个 |

## 0. 传上去，看清楚现在是什么（不改任何东西）

在放仓库的电脑上，仓库最外层，先把改动提交了，再打包。`new/` 是要放的，`old/` 是改之前的，用来和线上比：

```sh
rm -rf /tmp/studio-agent && mkdir /tmp/studio-agent
git archive --prefix=new/ HEAD operator/provider.mjs operator/chat/service.mjs operator/chat/device.mjs operator/chat/old18.mjs operator/chat/studio-mini-agent.service.example operator/brain/classify.mjs studio/程序/src/desk/protocol.mjs studio/程序/src/desk/agent-wire.mjs | tar -xf - -C /tmp/studio-agent
git archive --prefix=old/ 7ac252f operator/provider.mjs operator/chat/service.mjs operator/chat/device.mjs studio/程序/src/desk/protocol.mjs studio/程序/src/desk/agent-wire.mjs | tar -xf - -C /tmp/studio-agent
COPYFILE_DISABLE=1 tar --no-xattrs -czf /tmp/studio-agent.tgz -C /tmp/studio-agent new old
scp /tmp/studio-agent.tgz 服务器:/tmp/
```

在服务器上解到临时文件夹：

```sh
mkdir -p /tmp/studio-review && tar -xzf /tmp/studio-agent.tgz -C /tmp/studio-review
```

看现在跑的是什么。`进程号` 换成第一行查出来的那个：

```sh
sudo ss -ltnp | grep ':PORT '                 # 哪个进程在听
systemctl status 进程号 --no-pager | head -3    # 它属于哪个服务
systemctl show 旧服务 -p FragmentPath,DropInPaths,UnitFileState,NeedDaemonReload,MemoryMax,MemoryCurrent,NRestarts,TimeoutStopUSec
ls -l "$(systemctl show 旧服务 -p FragmentPath --value)"
free -m
```

设置文件里可能直接写着密钥或激活码，不要原样打出来。第一条把值遮掉再显示，后两条只列名字，环境文件的位置在第一条的 `EnvironmentFile=` 里：

```sh
systemctl cat 旧服务 --no-pager | sed -E -e ':a' -e '/\\$/{N;s/\\\n[[:space:]]*/ /;ba' -e '}' | sed -E -e '/^[[:space:]]*(Environment|SetCredential[A-Za-z]*)[[:space:]]*=/s/=.*/=（遮掉）/' -e '/^[[:space:]]*Exec/s/([[:space:]])([^[:space:]\/.][^[:space:].]{11,})/\1（遮掉）/g'
systemctl show 旧服务 -p Environment --value | grep -oE '(^| )[A-Za-z_][A-Za-z_0-9]*=' 
sudo grep -oE '^[A-Za-z_][A-Za-z_0-9]*=' 环境文件
```

**先确认旧服务还能照原样再开起来**，退回全靠它：

- `ls -l` 那行带箭头的，设置文件是链接进来的，停用时链接会一起被删掉。记下箭头后面的完整路径，第 7 节要用。
- `NeedDaemonReload=yes`，或者下面这条列出了文件，说明它启动以后设置或程序被改过，重开跑的就不是现在这一份。先停下来问。

```sh
sudo find 线上程序的文件夹 -type f -newermt "$(LC_ALL=C ps -o lstart= -p 进程号)" -not -name '*.sqlite*'
```

再把线上的程序和 `old/` 比，不能只比 `service.mjs`。就在服务器上比，线上的程序不拷出来。里面可能写着密钥，所以长串也先遮掉：

```sh
cd /tmp/studio-review/old
sudo diff -rq . 线上程序的文件夹
for f in $(find . -name '*.mjs'); do echo "== $f"; sudo diff -u "$f" "线上程序的文件夹/$f"; done | sed -E 's/[A-Za-z0-9_+\/=-]{20,}/（遮掉）/g'
```

第一条里「Only in 线上程序的文件夹」的程序文件，是线上自己加的，也要打开看，限额、到期这类规矩可能就在里面。

多出来的每一处都要有去处：

| 线上多了 | 怎么办 |
| --- | --- |
| 放宽长度、去掉 80 秒中断 | 新版已经放开，不用搬。只有一处还留着：1.8 发来的短请求，回答最多 4096 词元，因为 1.8 收不下更长的。2.0 没有这个限制 |
| 激活码、第一次自动绑定 | 新版自带，照第 2 节把现有的码和电脑登记过去 |
| 换了厂商地址、模型 | 写进环境，见第 3 节 |
| 多发一个参数（思考开关之类） | 写进环境里的 `STUDIO_CHAT_EXTRA`，见第 3 节。这一项只加在 2.0 的请求上。线上给 1.8 的请求也带着的，例如 `thinking` 写成 `disabled`，要在 `old18.mjs` 的 `stream()` 里、`complete(…)` 那一行的 `...asked` 后面照样加上，不然会思考的模型可能把 4096 词元都用在思考上，1.8 收到的是「回答不完整」 |
| 按电脑记账、限额、到期、停用，或别的规矩 | 新版没有。先合进 `/tmp/studio-review/new` 里的文件，再往下做。核对程序不查这些规矩，合完要自己试一遍 |

## 1. 放新程序

从 `/tmp/studio-review/new` 放过去。第 0 节合进过东西的，合好的也就在那里，**不要再从压缩包解一遍**，那样会把合的丢掉。七个程序文件一起放，`classify.mjs` 和 `old18.mjs` 是新增的，少了起不来：

```sh
sudo mkdir /opt/studio-agent-2
sudo cp -r /tmp/studio-review/new/. /opt/studio-agent-2/
sudo chown -R root:root /opt/studio-agent-2 && sudo chmod -R a+rX /opt/studio-agent-2
diff -r /tmp/studio-review/new /opt/studio-agent-2 && echo "和审过的一样"
sudo -u nobody /opt/studio-assist/node -e 'import("/opt/studio-agent-2/operator/chat/device.mjs").then(m=>m.olds()).then(()=>console.log("文件齐了"))'
```

没有显示「文件齐了」就先停在这里，报错里写着缺哪个文件，或者 Node 太旧。

## 2. 登记电脑

新服务有两种认法，写在启动命令最后一格：

- `activation`：按激活码。每个码归第一台带着它来的电脑，以后只认那台的设备密钥，不带码也行。
- 一串 64 位的指纹：只给这一台用，不看激活码。

用激活码的，建一份只有管理员能读的名单，一行一个码：激活码的 SHA-256，空一格，它已经绑定的那台电脑的指纹，`#` 后面是备注。

```sh
sudo install -d -m 700 /etc/studio-agent-2
sudo install -m 600 /dev/null /etc/studio-agent-2/activations
echo '激活码的SHA-256 电脑的指纹 # 哪台电脑' | sudo tee -a /etc/studio-agent-2/activations >/dev/null
```

**已经在用的电脑，每一台都要登记，指纹都要写上**，不然谁先拿着码来就归谁。在那台电脑上运行，会直接给出「SHA-256 指纹」这两格：

```sh
node operator/chat/check.mjs --who
```

它说这台电脑有两把密钥时，照它的提示加上 `--data`，后面核对也一样加。只给出一格的，说明那份配置里没有激活码。这台电脑靠指纹就能进，第一格用 `openssl rand -hex 32` 生成一串占位就行，不用改它的配置。1.8 有带激活码的，也有不带的，分不清没关系，指纹写对了都进得来。1.8 的客户电脑上没有这个核对程序，照下面从旧服务里查。

拿不到那台电脑时，从旧服务存绑定的地方查，两格分别这样算。激活码从标准输入喂进去，不要用 `echo` 直接接 `sha256sum`，那样会多算一个换行，算出来的对不上：

```sh
/opt/studio-assist/node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(require("crypto").createHash("sha256").update(s.trim()).digest("hex")))' < 放着激活码的文件
/opt/studio-assist/node -e 'console.log(require("crypto").createHash("sha256").update(Buffer.from(process.argv[1],"base64url")).digest("hex"))' 设备公钥
```

以后：新开一位客户，生成一个码写进他的 `conversation.local.json`，SHA-256 写进名单，指纹空着，等他第一次用就绑定。换电脑，最好给一个新码、删掉旧的那一行；要接着用原来的码，就把那一行的指纹改成新电脑的。把一行删掉再加回来不会清掉绑定。名单改了要重启服务才生效。

## 3. 新服务的设置

照 `studio-mini-agent.service.example` 和旧服务自己的设置，写一份 `/etc/systemd/system/studio-agent-2.service`：

- `WorkingDirectory` 和 `ExecStart` 指到 `/opt/studio-agent-2`，**端口先写 `TRY`**，地址和旧服务一样，最后一格写 `activation` 或指纹。第二格是允许哪个内网地址来：只有一台电脑就写它的地址，几台才写 `tailnet`。
- `StateDirectory=studio-agent-2`，和旧服务分开。
- `provider`、`identity`、`public` 三个凭据指到旧服务用的那几个文件，**证书和私钥一定要是同一份**：工作台认的是这张证书，连到期时间都要对得上。
- 用激活码的，把示例里 `activations` 那一行前面的 `#` 去掉，改成 `/etc/studio-agent-2/activations`。写指纹的不要动那一行。
- `EnvironmentFile` 先写旧服务用的那份，不要改它。要加的几项另写一份 `/etc/studio-agent-2/extra.env`（文件夹还没有就先 `sudo install -d -m 700 /etc/studio-agent-2`），再加一行 `EnvironmentFile=-/etc/studio-agent-2/extra.env`。
- `MemoryMax=2G`。服务器总共不到 4G 内存的，写总数的一半；平时够用，只有很多大图片同时来才会不够。

`extra.env` 里的几项都可以不写，不写按括号里的来：

- `STUDIO_CHAT_CONTEXT`：模型一次能装多少词元（1000000）
- `STUDIO_CHAT_MAX_OUTPUT`：一次最多写多少词元（384000）。比模型实际的大，厂商会退回
- `STUDIO_CHAT_VISION`：模型能看图写 `1`（不能）
- `STUDIO_CHAT_EXTRA`：思考开关和力度，一段 JSON，用单引号包起来（不加，厂商默认怎样就怎样）。只加在 2.0 的请求上，1.8 的见第 0 节的表。写了 `reasoning_effort`，记标题这类小活会自动少想一点
- `STUDIO_CHAT_TOKEN_PARAM`：厂商要求叫 `max_completion_tokens` 时才写（`max_tokens`）
- `STUDIO_CHAT_LABEL`：工作台里显示的名字（不显示）
- `STUDIO_CHAT_OLD`：所有电脑都不用 1.8 了才写 `off`（开着）。**现在还有客户在用，不要写**

第一次先都不写，通了再在第 4 节里调。

```sh
sudo systemctl daemon-reload
sudo systemctl start studio-agent-2
sleep 5; systemctl show studio-agent-2 -p ActiveState,SubState,NRestarts
sudo journalctl -u studio-agent-2 -n 20 --no-pager
```

要是 `active`、`running`、重启 0 次。刚启动就看不准，所以等 5 秒。起不来时，记录里写着是哪一项；写着 `status=243/CREDENTIALS` 的，是某一行 `LoadCredential` 指的文件不在，逐个核对。这时旧服务还在正常用，慢慢改。

## 4. 在旁边试

在已经用着工作台的那台电脑上，仓库最外层：

```sh
node operator/chat/check.mjs --port TRY
```

它用这台电脑自己的密钥问几句虚构的话，逐项说「过」或「没过」，最后一行是「全过了」才往下做。会花一点模型费用，最长的一句约 15 万字。没过的，最后一行会说是哪一类毛病，再看第 6 节的表。

连不上时，先在服务器上看试用的服务在不在跑，再看记录里有没有 `other_address`（第二格写的不是这台电脑的地址），最后才看试用端口有没有被防火墙或内网规则挡住。只在内网放行它，不要开到公网；切过去以后记得收回。

全过以后，**切之前把模型的本事写对**。看图默认是关的，核对时会显示「不看图」，也不算没过，很容易漏掉。弄清三件事，不知道就问主人：这个模型能不能看图、一次最多写多少、要不要开思考。写进 `extra.env`，重启试用的服务，再核对一遍：

```sh
sudo systemctl restart studio-agent-2
sleep 5; systemctl show studio-agent-2 -p ActiveState,SubState,NRestarts
```

开了看图的，核对里会多一项「看图」，要是「过」。

## 5. 切过去

核对只证明这一台电脑进得来。所以切之前，再看一次旧服务的绑定，和名单逐台对：数量、码、指纹，都要对得上。

然后挑没人用的时候。先看有没有人正连着，有就等一等：

```sh
sudo ss -tn state established '( sport = :PORT )'
```

```sh
sudo sed -i 's/ TRY / PORT /' /etc/systemd/system/studio-agent-2.service
grep ExecStart= /etc/systemd/system/studio-agent-2.service
sudo systemctl daemon-reload
sudo systemctl disable --now 旧服务
sudo systemctl enable studio-agent-2
sudo systemctl restart studio-agent-2
sleep 5; systemctl show studio-agent-2 -p ActiveState,SubState,NRestarts
```

没人在用时，断几秒。有一句回答正在写的话，旧服务要等它写完才停，最长到它的 `TimeoutStopSec`，这段时间里别的电脑连不上：工作台自己重试约 9 秒，再久就要老板再问一次。

马上在老板电脑上再核对一遍，这次不带端口：

```sh
node operator/chat/check.mjs
```

没有全过就照第 7 节退回去，再查原因。

## 6. 看工作台是不是真的用上了

核对全过，服务就算换好了。工作台那边还要重开一次才马上用上，不重开的话最多等半小时。只关网页没用，要把本机的服务停掉再开：

- Mac App：菜单栏图标里点「退出并停止本机服务」，再打开。
- 双击文件夹里图标打开的：先双击「关闭本机服务」，再双击「打开老板工作台」。

重开后问一句要查两样东西的话，例如「今天有哪些待办，另外还有谁欠钱」，然后看数据文件夹里的 `brain-facts.json`：以前没有、现在有了，或者里面的 `at` 是切换之后的时间（毫秒），就是用上了。同一天里切过、退回、又切了一次的，先把 `brain-facts.json` 删掉再重开：它只是记着服务能装多少，一天才问一次，不删的话 `at` 还停在第一次切换，看着像没用上。数据文件夹在 `~/Library/Application Support/` 下面，App 的叫 `StudioWorkbench-Conversation-1.6.2`，双击打开的叫 `StudioWorkbench`；设过 `STUDIO_DATA` 的看那里。1.8 的工作台没有这个文件，不要因为没有它就退回去。

当天再看两样：谁用成了，谁被挡在外面。

```sh
sudo journalctl -u studio-agent-2 --since today -o cat --no-pager | grep '"form"' | grep -o '"who":"[^"]*"' | sort | uniq -c
sudo journalctl -u studio-agent-2 --since today -o cat --no-pager | grep refused
```

第一条的结果和名单里的指纹逐台对。没出现的，可能是没开机，也可能是进不来，不能算好了。

记录里没有对话内容。`who` 是电脑指纹的前 8 位，`form` 是 `native`（2.0）或 `old`（1.8）。`why` 的意思，后面可能还跟着厂商自己的错误代号：

| 写着 | 意思 |
| --- | --- |
| `no_code` | 没带激活码。核对时故意试的那台「陌生电脑」每次会留下一条，不用管 |
| `unknown_code` | 名单里没有这个码，或者 SHA-256 算错了 |
| `code_in_use` | 这个码已经归别的电脑了，多半是名单里的指纹写错了 |
| `other_computer` | 用指纹认法，来的是别的电脑。核对时也会留下一条 |
| `other_address` | 来的地址不是第二格写的那个，一连上就断开了，那边看到的是「连不上」。同一个地址只记一次 |
| `many_lines` | 同一个地址一下子开了 16 个以上的连接 |
| `big_without_code`、`slow_without_code` | 不认得的电脑发了 64KB 以上的内容，或者 10 秒还没发完 |
| `upstream_context` | 内容太长，或者 `STUDIO_CHAT_MAX_OUTPUT`、`STUDIO_CHAT_CONTEXT` 写得比模型实际的大（不写也可能大了） |
| `upstream_refused` | 参数不对，多半是 `STUDIO_CHAT_EXTRA` 或 `STUDIO_CHAT_MAX_OUTPUT` |
| `upstream_model`、`upstream_key`、`upstream_balance`、`upstream_busy` | 模型名不对、厂商密钥不对、没钱了、限流 |
| `upstream_error`、`upstream_timeout`、`upstream_quiet`、`connect:…` | 厂商出错、超时、很久没有动静、连不上或者说到一半断了 |
| `upstream_garbage`、`truncated` | 厂商回的内容看不懂，或者没说完就结束了 |
| `upstream_reasoning` | 旧对话没有思考内容，工作台会自己换形式重发，偶尔一次不用管 |

`status` 是 `stopped`、没有 `why` 的，是那边自己停下的，正常。`why` 是 `no_answer_yet` 的，停的时候厂商还一个字都没给，常有的话要查厂商；是 `restart` 的，是这个服务重启时切断的。

## 7. 退回去

```sh
sudo systemctl disable --now studio-agent-2
sudo sed -i 's/ PORT / TRY /' /etc/systemd/system/studio-agent-2.service
sudo systemctl daemon-reload
sudo systemctl enable --now 旧服务
sleep 5; systemctl show 旧服务 -p ActiveState,SubState,NRestarts
```

第 0 节看到设置文件是链接进来的，第四行的 `旧服务` 换成当时记下的完整路径，不然会说没有这个服务。

第二行把新服务的端口改回试用的，不然下次启动会和旧服务抢端口。再试时先 `sudo systemctl start studio-agent-2`，照第 3 节看它起来了，再从第 4 节开始。

在老板电脑上跑一遍 `node operator/chat/check.mjs`：「1.8 的格式照样答」是「过」，最后一行说「还是旧服务」，就退好了。工作台不用动，下一句话会自己换回老办法。

## 8. 以后清理

**1.8 的那一段**：先看还有没有人在用。下面这条连着一个月没有结果，再在 `extra.env` 里写 `STUDIO_CHAT_OLD=off`，重启服务。核对程序自己也会用 1.8 的格式问一句，所以先把核对那几分钟排除掉；关掉以后核对的第一项会「没过」，那是对的。

```sh
sudo journalctl -u studio-agent-2 --since '30 days ago' -o short-iso --no-pager | grep '"form":"old"' | tail -20
```

旧服务的程序、设置和绑定至少留一周。要删之前先看新服务还在用哪些文件，**下面列出来的一个都不能删**，证书和私钥尤其不能：丢了就没有第二份，所有电脑都会连不上，而且当时看不出来，要到下次重启才发作。

```sh
systemctl cat studio-agent-2 --no-pager | grep -E '^(LoadCredential|EnvironmentFile|ExecStart|WorkingDirectory)='
```
