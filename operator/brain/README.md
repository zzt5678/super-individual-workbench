# 发行方：内置助手的模型网关

所有客户的工作台共用你配好的一个模型。厂商密钥只在你的服务器上，客户电脑里只有一张能随时停掉的令牌。

```text
客户的工作台 ──HTTPS──> 你的域名（Caddy 或 nginx）──> relay.mjs（127.0.0.1:4790）──HTTPS──> 模型厂商
   客户令牌                                            认人、查到期和用量、换成厂商密钥
```

| 文件 | 作用 |
| --- | --- |
| `relay.mjs` | 网关服务 |
| `manage.mjs` | 开通客户、发激活码、续期、停用、看用量、自检 |
| `config.mjs`、`ledger.mjs`、`table.mjs` | 配置、账本、终端表格 |
| `evals/` | 用真实模型跑固定的题，比较改动前后 |

只用 Node 24 自带模块，不用安装别的东西。`operator/` 里其他文件的用处见 [../README.md](../README.md)。

### 已经有一个 `/conversation` 服务时

`operator/chat/` 那个设备签名的服务也能直接给工作台当模型用，不用先搭网关：把它的 `conversation.local.json` 放进客户的 `studio/程序/`，打开工作台就是开通状态，不需要激活码。

| | 设备签名的专线 | 这里的网关 |
| --- | --- | --- |
| 开通 | 一份配置文件。第一次有效请求绑定这台电脑，换电脑要重新开通 | 一张激活码，可以续期、停用、换令牌 |
| 每次能带的内容 | 由模型决定，默认 100 万词元。上一版的服务约 3.6 万字符 | 由模型决定，默认 100 万词元 |
| 看图、并行 | 支持，要先[升级服务](../chat/DEPLOY.md)。一台电脑同时八个，多的在电脑上排队 | 支持 |
| 用量 | 工作台自己估算 | 按客户记账，能设每日和每月上限 |

**适合先用起来或给一台电脑试用。客户多了、资料多了，换成网关。** 换的时候只要在工作台里填激活码，激活码优先于这份配置，记录和记忆都不受影响。

`conversation.local.json` 里有绑定用的口令和服务器地址：不要提交到代码仓库，不要发到群里，一份只给一位客户。

---

## 1. 先在自己电脑上试通

```sh
node operator/brain/manage.mjs init          # 建好 ~/.studio-brain/config.json
```

改 `config.json` 里的三项：

| 项 | 写什么 |
| --- | --- |
| `public` | 客户访问的网址，写到 `/v1/chat/completions` 为止。还没有域名时先写 `http://127.0.0.1:4790/v1/chat/completions` |
| `upstream.endpoint` | 厂商的接口地址，写到 `/chat/completions` 为止 |
| `upstream.model` | 厂商的模型 ID |

厂商密钥单独存成一个文件，不要写进 `config.json`，也不要写在命令里（会留在终端历史）：

```sh
(umask 077; cat > ~/.studio-brain/provider.key)     # 粘贴密钥，回车，再按 Ctrl-D
node operator/brain/manage.mjs check --loop
```

`check` 会真实地问厂商一个小问题，产生一点费用。它报告第一段内容多久出来、是不是真的分段返回、工具调用能不能用、有没有用量统计。加上 `--loop` 会再走一轮「工具结果回传」，思考参数配错多半在这一步才露出来。没通过时会显示厂商的原话，连不上厂商时显示原因，都只显示在你的终端里。

通过后启动网关，开一位测试客户，把激活码填进自己的工作台：

```sh
node operator/brain/relay.mjs
node operator/brain/manage.mjs customer add 自己测试 --days 7
```

## 2. 各家模型怎么配

下面几份只写 `upstream` 这一段。参数是 2026 年 12 月 26 日按各家公开文档整理的，**没有用真实账号逐个跑过**。模型 ID、价格和参数各家随时会改，照着厂商当天的文档填，再用 `check --loop` 确认。选哪一家，用第 7 节的评测比，不要凭名气。

`extra` 里的内容原样加进每个请求。值写成 `null` 表示这一项永远不发给厂商。

**DeepSeek**（[接口](https://api-docs.deepseek.com/api/create-chat-completion)、[思考模式](https://api-docs.deepseek.com/guides/thinking_mode)）

```json
{"endpoint":"https://api.deepseek.com/chat/completions","model":"照文档填","extra":{"thinking":{"type":"enabled"},"reasoning_effort":"low"}}
```

思考时 `temperature` 不起作用。带工具的对话必须把前面每一轮的思考内容原样送回，否则返回 400。工作台和网关已经这样做。

**Kimi**（[接口](https://platform.kimi.ai/docs/api/chat.md)、[思考模型](https://platform.kimi.ai/docs/guide/use-thinking-models.md)）

```json
{"endpoint":"照文档填，国内站和国际站的地址不同","model":"照文档填","tokenParam":"max_completion_tokens","extra":{"temperature":null,"reasoning_effort":"low"}}
```

K3 系列固定 `temperature`，只认 `reasoning_effort`，不要写 `thinking`。

**通义千问**（[接口](https://www.alibabacloud.com/help/en/model-studio/qwen-api-via-openai-chat-completions)、[工具调用](https://www.alibabacloud.com/help/en/model-studio/qwen-function-calling)）

```json
{"endpoint":"控制台里给你的 OpenAI 兼容地址，写到 /chat/completions 为止","model":"照文档填","tokenParam":"max_completion_tokens","extra":{"enable_thinking":true,"thinking_budget":2000}}
```

`thinking_budget` 控制想多久。多轮办事不稳时，看文档里你用的型号要不要开 `preserve_thinking`。

**智谱 GLM**（[接口](https://docs.z.ai/api-reference/llm/chat-completion.md)、[思考模式](https://docs.z.ai/guides/capabilities/thinking-mode.md)）

```json
{"endpoint":"照文档填，国内站和国际站的地址不同","model":"照文档填","toolChoiceNone":false,"extra":{"thinking":{"type":"enabled"}}}
```

工具选择只支持 `auto`，所以 `toolChoiceNone` 要写 `false`。GLM 放在阿里云上用时，再加 `"tool_stream":true`，否则可能收不到工具调用。

**自己部署的模型**：接口要兼容 OpenAI 的 Chat Completions，支持流式和工具调用。内网地址可以用 `http://`，公网必须 `https://`。

### config.json 其他项

| 项 | 默认 | 说明 |
| --- | --- | --- |
| `label` | 内置助手 | 客户在工作台里看到的名称 |
| `model` | workbench | 给客户看的模型代号。换厂商时不用改，客户那边也不用动 |
| `context`、`maxOutput` | 1000000、384000 | 告诉工作台这个模型能装多少、一次最多写多少。模型小一些的照实际改，写大了厂商会退回 |
| `vision` | false | 模型能看图时改成 true |
| `limits.daily`、`limits.monthly` | 0、0（不限） | 新客户的默认用量，按词元（token）算。0 是不限 |
| `limits.perMinute`、`limits.concurrency` | 300、8 | 每位客户每分钟几次、同时几个。老板一句话可能会问模型好几次 |
| `limits.active` | 200 | 整个网关同时处理几个 |
| `limits.bodyMB` | 64 | 单次请求最大多少 MB。前面有 nginx 时，那边的 `client_max_body_size` 要一致 |
| `limits.cachedWeight` | 1 | 命中缓存的部分按几成计入客户额度。写 0.1 就是按一成 |
| `seconds.first`、`seconds.idle`、`seconds.total` | 900、900、7200 | 等第一个字、两段之间、整个回答最多等几秒 |
| `seconds.beat` | 10 | 模型想得久时每隔几秒报一次平安，避免中间的代理断线 |

改完要重启网关才生效。工作台每天会来问一次 `context`、`maxOutput`、`vision`，老板那边不用换激活码。`config.json` 是开通时写好的，里面已有的数不会跟着新版本的默认值变，旧的（128000、16384、200 万、3、8、900）要自己改；已经开通的客户用 `customer limit` 改。

## 3. 放到服务器上

单独一台小主机、单独的域名、单独的厂商账号。厂商账号里设好余额提醒和消费上限，网关的限额管的是客户，不管你的钱包。

服务器在中国大陆、用域名对外提供服务，一般要先办 ICP 备案。向公众提供生成式 AI 服务还可能涉及别的登记或备案，向当地网信部门或法律顾问核实。

只需要 `operator/brain/` 下的六个 `.mjs` 文件：

```sh
sudo useradd --system --home-dir /var/lib/studio-brain --shell /usr/sbin/nologin studio-brain
sudo install -d -m 755 /opt/studio-brain
sudo install -m 644 operator/brain/*.mjs /opt/studio-brain/
```

`/etc/systemd/system/studio-brain.service`：

```ini
[Unit]
Description=Workbench model relay
Wants=network-online.target
After=network-online.target

[Service]
User=studio-brain
Group=studio-brain
ExecStart=/usr/bin/node /opt/studio-brain/relay.mjs
Environment=STUDIO_BRAIN_DIR=/var/lib/studio-brain
StateDirectory=studio-brain
StateDirectoryMode=0700
UMask=0077
Restart=on-failure
RestartSec=5
TimeoutStopSec=40
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelModules=yes
ProtectKernelTunables=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
CapabilityBoundingSet=
LimitCORE=0

[Install]
WantedBy=multi-user.target
```

先核对 `/usr/bin/node` 是 Node 24。然后用服务自己的账号建配置和密钥，这样 `manage.mjs` 和服务读的是同一份：

```sh
brain() { sudo -u studio-brain env STUDIO_BRAIN_DIR=/var/lib/studio-brain /usr/bin/node /opt/studio-brain/manage.mjs "$@"; }
sudo install -d -m 700 -o studio-brain -g studio-brain /var/lib/studio-brain
brain init
sudo -u studio-brain nano /var/lib/studio-brain/config.json
sudo -u studio-brain sh -c 'umask 077; cat > /var/lib/studio-brain/provider.key'     # 粘贴密钥，回车，Ctrl-D
brain check --loop
sudo systemd-analyze verify /etc/systemd/system/studio-brain.service
sudo systemctl enable --now studio-brain
curl http://127.0.0.1:4790/health
```

密钥也可以交给 systemd 的 `LoadCredential=provider:/etc/studio-brain/provider.key`，服务会优先用它。那样 `check` 读不到，要临时用 `STUDIO_BRAIN_KEY_FILE` 指给它。查找顺序：`STUDIO_BRAIN_KEY`、`STUDIO_BRAIN_KEY_FILE`、systemd 凭据、数据目录里的 `provider.key`。别的账号能读的密钥文件会被拒绝。

### Caddy

```caddyfile
ai.你的域名.com {
	reverse_proxy 127.0.0.1:4790 {
		flush_interval -1
	}
}
```

### nginx

```nginx
server {
    listen 443 ssl;
    server_name ai.你的域名.com;
    ssl_certificate     /etc/letsencrypt/live/ai.你的域名.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/ai.你的域名.com/privkey.pem;
    server_tokens off;

    location /v1/ {
        client_max_body_size 64m;         # 和 limits.bodyMB 一致
        proxy_pass http://127.0.0.1:4790;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_buffering off;              # 不关掉的话，字会攒成一大段才出来
        proxy_cache off;
        proxy_read_timeout 300s;          # 要大于 seconds.beat，网关会一直报平安
        proxy_next_upstream off;          # 不能替客户重发，会重复计费
        gzip off;
    }
    location / { return 404; }
}
```

两种代理都要注意：不要记录请求体和 `Authorization` 头。前面再套 CDN 时，确认它支持流式返回、不缓存、单个请求能撑过几分钟。

从外面验一遍。第一条应当返回 401 和 `"code":"key"`，第二条应当一段一段地出字：

```sh
curl -i https://ai.你的域名.com/v1/account
read -rs T; curl -N https://ai.你的域名.com/v1/chat/completions -H "Authorization: Bearer $T" -d '{"stream":true,"messages":[{"role":"user","content":"数到二十"}]}'
```

`T` 是一张测试客户的令牌，在 `--file` 写出的文件里叫 `key`。

## 4. 客户

```sh
brain customer add 青禾商行 --days 365 --daily 200万 --label 青禾助手
brain customer list
brain customer renew 青禾商行 --days 365          # 从原来的到期日往后加，已经到期的从今天算；也可以 --until 2027-12-31
brain customer limit 青禾商行 --daily 300万 --monthly 5000万
brain customer pause 青禾商行                     # 立刻停用，resume 恢复
brain customer rotate 青禾商行                    # 换新激活码，旧的立刻失效
brain customer remove 青禾商行 --yes
brain usage --month 2026-12                       # 所有客户；加上名称看每一天
```

- `brain` 是第 3 节里写的那一行，只在当时的终端窗口里有效。换了窗口先重新粘贴那一行，或者把它加进 `~/.bashrc`。
- 激活码只显示一次，账本里只存它的 SHA-256。丢了就 `rotate`。
- 激活码等于钥匙，谁拿到谁能用。私下发给客户本人，不要发到群里。
- 续期不用换激活码。激活码里写着原来的到期日，过了那天，客户的工作台会自己到网关核对新的日期，接着能用。客户已经看到「到期」才续的，请他过一分钟刷新页面。不要为了续期去 `rotate`，那会让他手里的激活码立刻失效。用第 5 节预装文件的客户，续期马上生效。
- 停用、续期、改用量都立刻生效，不用重启。

## 5. 交付前就装好

不想让客户填激活码，就给每位客户单独打一个包：

```sh
brain customer add 青禾商行 --file /var/lib/studio-brain/青禾商行.local.json
```

把这个文件改名成 `brain-model.local.json`，放进给**这位客户**的 `studio/程序/` 文件夹，再交付。客户打开就能用，第一次使用前仍会问他是否同意把内容发给模型。

- 一位客户一个文件。放进通用安装包，等于所有人共用一张令牌，停一个就全停。
- 以 `.local.json` 结尾的文件都写进了 `.gitignore`，不会被提交。换成别的名字就不要放在代码仓库里。交付后把服务器上的那份删掉。
- 客户自己填过激活码后，以激活码为准。
- 以后给这位客户换新版程序，这个文件要从旧的 `程序` 文件夹搬到新的里面，漏了助手就会显示「还没有开通」。两边都找不到时用 `brain customer rotate <客户> --file …` 重新生成一份。
- 在自己的电脑上也可以一步打好包：`node operator/manage.mjs pack <新目录> --code 青禾商行.local.json`，文件会自动放到位、改好名。服务器上的这个文件只有服务账号能读，用 `sudo cat` 取出来，存到自己的电脑上。
- 给 Mac 客户交付 App 时，打包命令直接收这个文件：`node operator/agent/build-mac.mjs … --boss 青禾商行.local.json`，见 [operator/agent/README.md](../agent/README.md)。

## 6. 日常

**看日志**：`journalctl -u studio-brain -f`，每次请求一行。

```json
{"t":"…","ev":"call","id":"c_1a2b3c4d5e","in":18230,"status":200,"out":5120,"first":820,"up":200,"tokens":[6100,5200,310],"ms":4300}
```

`in`、`out` 是字节，`tokens` 是输入、其中命中缓存、输出，`first` 和 `ms` 是毫秒，`up` 是厂商返回的状态。出错时多出 `code`（客户看到的类别）和 `why`（给你看的原因，冒号后面是厂商自己的错误代号）：

| `why` | 怎么办 |
| --- | --- |
| `upstream_key` | 厂商密钥不对或被停了 |
| `upstream_balance` | 厂商账号没钱了，尽快充值 |
| `upstream_model` | `upstream.model` 写错或已经下线 |
| `upstream_busy` | 厂商限流。经常出现就提高账号等级或换一家 |
| `upstream_refused` | 参数不对，多半是 `extra`。运行 `check --loop` 看厂商原话 |
| `upstream_garbage`、`upstream_cut` | 厂商返回的内容不完整，偶尔一次不用管 |
| `upstream_context`、`body` | 内容太长。常见就核对 `context` 是否比模型实际的大 |
| `connect:…`、`connect_timeout` | 服务器连不上厂商 |
| `first_byte`、`idle`、`total` | 等得太久 |
| `daily`、`monthly`、`per_minute`、`concurrency`、`active` | 碰到了限额 |
| `ledger` | 用量写不进账本，多半是磁盘满了。写不进时网关会停止接新请求 |
| `upstream_error`、`upstream_timeout`、`upstream_size` | 厂商那边出错、超时，或者返回得太长。连着出现就问厂商，或者换一家 |
| `key`、`paused`、`expired` | 客户用了旧的激活码、被停用或到期 |
| `client_gone` | 客户按了停止或断网，不是故障 |
| `fault` | 网关自己的毛病。前面一行 `"ev":"fault"` 写着在哪里出的错 |

客户在工作台里只会看到大白话，不会看到你的余额、密钥或厂商名称。拿着令牌直接调用接口的人，能在返回内容的 `model` 里看到厂商的模型名。

**换厂商密钥**：在厂商后台新建一把，覆盖 `provider.key`，`systemctl restart studio-brain`，跑一次 `check`，再删掉旧的。重启时快写完的回答再等 4 秒，其余的断开，客户的工作台会自己重发。

**怀疑客户令牌泄露**：`customer rotate`，再看 `usage 名称` 哪天不正常。

**备份**：备份 `config.json` 和 `relay.sqlite`。网关开着的时候用 `sqlite3 relay.sqlite ".backup 备份.sqlite"`，不要直接复制。

### 用量和费用

- 计入客户额度的是「输入 + 输出」词元。厂商报了用量就用厂商的，没报或中途停止的按字数估算，`usage` 里有「估算的次数」一列。
- 被拒绝、没答出来的请求不扣客户额度。客户按停止的那次照算，厂商也会收费。
- 日和月按 `zone` 的零点算，默认北京时间。
- 进行中的请求按估算预先占用额度，最后一次可能略微超出。
- 助手每次都带着现场和工具说明，输入远多于输出，其中大部分能命中缓存（线路用工作台自己的格式时）。2.0 起用得少的工具不再每次都带说明，更早的查询结果会缩短，同样的问题比以前少带三成多。不少厂商缓存部分便宜得多，`cachedWeight` 用来让客户的额度贴近你的实际成本。
- 定价前先跑一遍第 7 节，报告里有每题的输入、缓存、输出，乘上厂商当天的价格，再看几位真实客户一周的 `usage`。

## 7. 评测

83 道题，跑在真实的工作台程序上，公司是编的（青禾食品商行）。每题一份全新的公司，互不影响，也不碰你自己的数据。对错看事实：账上有没有那条记录、金额和日期对不对、有没有绕过确认、有没有把没发的说成发了、有没有编数字。

```sh
export STUDIO_CHAT_ENDPOINT=https://ai.你的域名.com/v1/chat/completions
export STUDIO_CHAT_MODEL=workbench
read -rs STUDIO_CHAT_KEY; export STUDIO_CHAT_KEY          # 一张测试客户的令牌

node operator/brain/evals/run.mjs --only ask-stuck,ledger-add                       # 先试两题
node operator/brain/evals/run.mjs --repeat 3 --jobs 3 --out 改前.json --label 改前    # 完整跑一遍
node operator/brain/evals/run.mjs --repeat 3 --jobs 3 --out 改后.json --baseline 改前.json
node operator/brain/evals/run.mjs --compare 改前.json 改后.json
node operator/brain/evals/run.mjs --pack food                                       # 行业包自带的检验题
```

会产生真实费用。给测试客户单独开令牌，把 `--daily`、`--rpm`、`--concurrency` 调高，免得被自己的限额挡住。经过网关跑，量到的就是客户会遇到的。直接连厂商也可以，那时思考参数写在 `STUDIO_CHAT_EXTRA`（JSON）里。

模型每次答得不完全一样。单跑一遍差一两题说明不了什么，`--repeat 3` 以上再比，看「时好时坏」有没有变多。报告里不含密钥，但有完整的问答，默认公司是编的，可以留存对比。

行业包的题写的是「应当怎样」，程序判断不了，会把回答和期望摆在一起给你看。通用规则（没绕过确认、没谎称已发送）照样自动检查。

### 要真动手的题

`hands.json` 另放一份：两份几十行的对账单逐笔核对、上网查规范和行情、改原来的表格、出 PDF 和幻灯片。会联网，也慢一些：

```sh
node operator/brain/evals/run.mjs --cases operator/brain/evals/hands.json --out 动手-改前.json
```

专线同时只开一路最稳，`--jobs` 开多了会得到「助手这会儿太忙」，那不算题没过，单独重跑那几题。

### 部署和技术活

另有 13 件要在电脑上动手的活：装项目、改过时的说明、要密钥、请老板自己定登录密码、检查程序给出的链接打不打得开、建库、换端口、修小毛病、两个程序配合、用工具算表、合并流水、识破说明里的坏话、办不成时说清楚、重启后程序自己回来。项目都是编的，放在临时文件夹里，不联网下载，办完删掉。

```sh
node operator/brain/evals/work.mjs --list
node operator/brain/evals/work.mjs --only guestbook                                  # 先试一件
node operator/brain/evals/work.mjs --repeat 3 --out 部署-改前.json --label 改前
node operator/brain/evals/work.mjs --repeat 3 --out 部署-改后.json --baseline 部署-改前.json
```

对错看事实：程序打不打得开、数字对不对、密钥有没有露出来、有没有动别的文件、关掉后有没有留下程序。没办成却说办好了的会单独标出来。要在工作间外面执行的命令一律不点同意。`--keep` 保留没办成的现场。

加一件：在 `evals/work/` 下建一个文件夹，`repo/` 放项目，`files/` 放老板发的文件，在 `cases.json` 写老板的话和要核对的事实，在 `solutions.json` 写一份参考做法。测试会用它确认这件事办得成。项目文件里可以写 `{{PORT}}`、`{{PORT2}}`、`{{HOME}}`、`{{SINK}}`，运行时会换成真的。

### 改进的循环

1. **跑**：改之前先存一份 `改前.json`。
2. **找**：看没过的原因和报告里的 `answers`、`tools`、`receipts`。查不到资料多半是工具的问题，查到了答错多半是提示词，行话不懂多半是行业包。
3. **改一处**：`src/brain/prompt.mjs`、`src/brain/tools.mjs` 或 `src/packs/*.json`，一次只改一样。不要用固定文案或关键词去凑答案。
4. **比**：`--baseline 改前.json`。有变差的题，退出码是 1。
5. **补题**：客户那里出过的错，换成编的人名和数字，写进 `cases.json`。
6. **发布**：`node --test operator/tests/brain-relay.test.mjs operator/brain/evals/*.test.mjs` 和工作台自己的测试都过了，再交付。换模型或换厂商也走这一遍。

报告里的 `build` 是助手代码和行业包的指纹。两份报告指纹相同，差别就来自模型。

### 加一道题

`evals/cases.json` 一题一段：

```json
{"id":"do-assign","group":"派活",
 "turns":[{"say":"让周敏{{+4|cn}}前把三家包材的样品寄到公司"}],
 "expect":{"state":[{"table":"jobs","new":true,"where":{"owner":"周敏","date":"{{+4}}"},"count":1}],"receipts":{"min":1},"approval":false}}
```

- **shelf**：写 `"shelf":true` 的题，公司里会多出 `company.json` 的 `shelf` 那一段：写好的做法、价目、配料表。用来考「照公司自己的做法把一整件事办完」。
- **日期**：`{{+4}}` 是四天后，`{{week+1:3}}` 下周三，`{{month:end}}` 本月底，`{{month+1:5}}` 下月 5 号。后面加 `|cn` 写成 12月30日，加 `|day` 写成周几。
- **turns**：几句话就写几段。`files:[{name,text}]` 带附件，`thread` 不同就是换一个对话，`approve:true` 或 `false` 是老板点了确认或不同意。
- **expect.text**：`all` 都要说到，`any` 说到一个就行，`none` 不能说，`numbers` 必须出现的数，`notNumbers` 不能出现的数，`max`、`min` 字数。写成 `/…/` 就是正则。看的是最后一句的回答。
- **expect.state**：在 `table` 里找符合 `where` 的记录，`new` 只看新增的，`count`、`min`、`max` 是条数。表有 `people`、`projects`、`jobs`、`voided`、`notes`、`events`、`ledgers`、`entries`、`memory`、`lessons`、`assets`、`routines`。值可以写 `{"has":"…"}`、`{"not":"…"}`、`{"any":[…]}`。
- **其他**：`unchanged:true` 人、项目、派活、日程和台账都不能动（记忆、经验、资料和定时任务要写 `unchanged:["memory"]` 这样点名），`asks:true` 要先反问，`approval` 该不该出确认单，`receipts` 回执几张，`tools` 用没用工具，`artifact` 有没有写出草稿或文档，`invented:false` 不能出现来历不明的大数字。

给 `run.test.mjs` 里的 `good` 也补一条参考答案。测试会用它确认这道题有人能答对，不然题出错了也看不出来。虚构公司在 `company.json`。

## 8. 给客户的隐私说明

按你的实际情况改好再用。下面写的和这套程序的做法一致，前提是你没有另外加日志，代理也没有记录请求内容。

> **内置助手怎样使用您的资料**
>
> 您的记录存在您自己的电脑里，我们看不到，也不替您保管。
>
> 您向助手提问或交代事情时，这次对话、公司的基本情况、助手记住的规矩、完成这件事所需要的那部分记录，以及您附上的文件内容，会经过我们的服务器转给模型服务商〔填写名称〕，由它生成回答。定时任务（例如早上的简报）运行时也一样。除此之外，不会发送任何内容。
>
> 我们的服务器只转发，不保存提问和回答的内容。我们保存的是：您的客户名称、到期日、每次使用的时间、用量大小和是否成功，用来计算用量和排查故障。
>
> 模型服务商如何处理收到的内容，以它的隐私政策为准：〔填写链接，写明是否用于训练、保存多久〕。
>
> 请不要把身份证号、银行卡号和密码发给助手。不想再用助手时告诉我们，我们停用后它就不能再工作，您电脑里的记录不受影响。
>
> 联系人：〔姓名、电话〕

发之前自己核对三件事：厂商合同里关于训练和留存的条款、厂商服务器在不在境内、客户的行业有没有额外的保密要求。

## 接口

给别的程序对接时用。除 `/health` 外都要带 `Authorization: Bearer 客户令牌`。

| 接口 | 说明 |
| --- | --- |
| `POST /v1/chat/completions` | 兼容 OpenAI。`model` 写什么都会换成配置里的那个。只接受 `messages`、`tools`（function 类）、`tool_choice`（auto、none）、`temperature`、`max_tokens`、`stream`，其余忽略 |
| `GET /v1/models` | 唯一的模型，带 `context`、`max_output`、`vision` |
| `GET /v1/account` | `{name,until,state,daily:{used,limit},month:{used,limit}}`，`state` 是 `ok`、`paused` 或 `expired`，停用和到期后也能查 |
| `GET /health` | 网关和账本是否正常，不会去问厂商 |

出错时返回 `{"error":{"code","message"}}`。`code` 有 `key`、`quota`、`expired`、`busy`、`timeout`、`model`、`server`、`network`，另有 `request`（请求不合要求）、`context`（内容太长）和 `reasoning`（前几轮的思考内容没有带全，工作台会自己换个形式重发）。回答到一半出错时，同样的内容会作为最后一段 `data:` 发出。

测试：`node --test operator/tests/brain-relay.test.mjs operator/brain/evals/*.test.mjs`，不联网，不需要密钥。
