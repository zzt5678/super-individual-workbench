# 专线服务升级：原样转发

先升级服务，再给老板换新的工作台也行，反过来也行：新工作台遇到旧服务会自己用老办法，半小时后再试一次；旧工作台遇到新服务照旧能用。

## 0. 先看服务器上现在是什么

仓库里的 `operator/chat/service.mjs` **不检查** `X-Studio-Activation` 请求头，工作台却会带上它。线上那份如果多了激活核对（或前面还有一层在核对），不能直接盖掉：先把线上的文件取回来和仓库里改之前的（提交 `7ac252f`）比一下，把多出来的那几行合进新文件再放。

在放仓库的电脑上，进到仓库最外层，`服务器` 换成你平时 ssh 用的名字：

```sh
scp 服务器:/opt/studio-mini-agent/operator/chat/service.mjs /tmp/online-service.mjs
git show 7ac252f:operator/chat/service.mjs | diff - /tmp/online-service.mjs && echo 一样
```

显示「一样」就是没有改过，可以直接换。然后在服务器上留一份备份（已经有同名的，先把旧的改个名）：

```sh
sudo cp -a /opt/studio-mini-agent /opt/studio-mini-agent.bak
```

## 1. 要放上去的文件

放在 `/opt/studio-mini-agent/` 下，路径和仓库里一样：

| 文件 | |
| --- | --- |
| `operator/provider.mjs` | 改了 |
| `operator/chat/service.mjs` | 改了 |
| `operator/chat/device.mjs` | 改了 |
| `operator/brain/classify.mjs` | **新增**，少了它服务起不来 |
| `studio/程序/src/desk/protocol.mjs` | 改了 |
| `studio/程序/src/desk/agent-wire.mjs` | 改了。不换也能启动，但旧格式的长内容还是会被拒收 |

六个一起放。在放仓库的电脑上，仓库最外层：

```sh
COPYFILE_DISABLE=1 tar -czf /tmp/studio-agent.tgz operator/provider.mjs operator/chat/service.mjs operator/chat/device.mjs operator/brain/classify.mjs studio/程序/src/desk/protocol.mjs studio/程序/src/desk/agent-wire.mjs
scp /tmp/studio-agent.tgz 服务器:/tmp/
```

在服务器上放好，再看一眼文件齐不齐、服务读不读得到。这一步不碰正在跑的服务：

```sh
sudo tar -xzf /tmp/studio-agent.tgz -C /opt/studio-mini-agent --no-same-owner
sudo chmod -R a+rX /opt/studio-mini-agent/operator /opt/studio-mini-agent/studio
sudo -u nobody /opt/studio-assist/node -e 'import("/opt/studio-mini-agent/operator/chat/device.mjs").then(()=>console.log("文件齐了"))'
```

没有显示「文件齐了」就先别重启，报错里写着缺哪个文件。

证书、私钥、厂商密钥、设备指纹、地址端口、`requests.sqlite` 都不动。

## 2. 环境（`/etc/studio-assist/provider.env`）

原有的 `STUDIO_CHAT_ENDPOINT`、`STUDIO_CHAT_MODEL` 不动。下面几行都可以不写，不写按括号里的来：

- `STUDIO_CHAT_CONTEXT`：模型一次能装多少词元（1000000）
- `STUDIO_CHAT_MAX_OUTPUT`：一次最多写多少词元（384000）。比模型实际的大，厂商会退回
- `STUDIO_CHAT_VISION`：模型能看图写 `1`（不能）
- `STUDIO_CHAT_EXTRA`：思考开关和力度，一段 JSON，用单引号包起来（不加）。写了 `reasoning_effort`，记标题这类小活会自动少想一点
- `STUDIO_CHAT_TOKEN_PARAM`：厂商要求叫 `max_completion_tokens` 时才写（`max_tokens`）
- `STUDIO_CHAT_LABEL`：工作台里显示的名字（不显示）

服务文件（`/etc/systemd/system/studio-mini-agent.service`）里 `MemoryMax` 从 `256M` 改成 `1G`，不然几个大请求一起来会被系统停掉。

## 3. 重启

```sh
sudo systemctl daemon-reload
sudo systemctl restart studio-mini-agent
systemctl is-active studio-mini-agent
```

要显示 `active`。快写完的回答再等 4 秒，其余的断开，工作台会自己重发。第一次重启时，旧程序会等正在写的回答写完，可能要一分多钟，挑没人用的时候做。

环境里漏了接口地址、模型名，或者哪一项写错了，服务起不来，`journalctl -u studio-mini-agent -n 20` 里有是哪一项。一时改不好就先按第 5 节退回去。

## 4. 看它是不是真的通了

1. 在工作台里问一句要查两样东西的话，例如「今天有哪些待办，另外还有谁欠钱」。
2. `journalctl -u studio-mini-agent -n 20`：有 `"status":"tool"` 或 `"reply"`，没有 `"why"`。日志里不会有对话内容。
3. 老板电脑的数据目录里出现 `brain-facts.json`，里面的 `context`、`maxOutput`、`vision` 和上面写的一样。没有这个文件，说明还在走老办法（多半是新文件没放对，或线上前面那层拦了新格式）。刚升级完要等半小时，或者重开一次工作台。
4. `"why"` 是什么意思：`upstream_refused` 参数不对，多半是 `STUDIO_CHAT_EXTRA` 或 `STUDIO_CHAT_MAX_OUTPUT`；`upstream_key` 密钥；`upstream_balance` 没钱了；`upstream_busy` 限流；`upstream_reasoning` 旧对话没有思考内容，工作台会自己换形式重发，偶尔一次不用管；`connect:…` 连不上厂商。

## 5. 退回去

```sh
sudo systemctl stop studio-mini-agent
sudo mv /opt/studio-mini-agent /opt/studio-mini-agent.new
sudo mv /opt/studio-mini-agent.bak /opt/studio-mini-agent
sudo systemctl start studio-mini-agent
```

`provider.env` 和 `MemoryMax` 不用改回去，旧程序不看多出来的几行。工作台也不用动，下一句话就会自己换回老办法，把内容写短了发。
