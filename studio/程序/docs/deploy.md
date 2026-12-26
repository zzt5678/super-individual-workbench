# 把员工填写端放到公网（部署人员用）

员工填写端（`src/receipt-host.mjs`）是一个独立的小服务：只有填写页 `/`、读取本单 `/card`、交回 `/submit` 三个入口，不含管理端的任何接口。每张回单的链接带 256 位随机凭据，库里只存它的摘要；交回、退回重开、换人、撤回或过期后链接立即失效。

先选最省事的一种：

| 场景 | 做法 | 前置条件 |
|---|---|---|
| 员工都在所里，连同一个 Wi-Fi | 在工作台设置里打开「同一网络的手机访问」，填写链接自动换成电脑的内网地址 | 电脑开着、不休眠；路由器没有开「访客隔离/AP 隔离」 |
| 员工在外面也要交 | 本文下面的公网部署 | 一台能被公网访问的机器、一个域名、HTTPS 证书，并核对部署地的要求 |
| 不想维护服务器 | 继续用「复制派活消息」，员工在微信里按格式直接回复，老板粘贴回工作台 | 无 |

## 1. 先说清楚的前提（如实）

- 上线前请核对部署地和服务商的要求，并从员工实际使用的网络测试连接和回单流程。
- **微信内打开**：备案过的域名在微信里通常能正常打开，但微信有自己的安全策略，域名被举报或被误判时会被拦截，部署后请用几台员工手机实测。
- 本文的配置**没有在真实公网环境里验证过**，按步骤做完请自己走一遍「派活 → 员工手机提交 → 老板验收」。
- 管理端（老板用的那部分）**不要**直接放到公网。老板在外面要用，请按 [mobile.md](mobile.md) 走私网，或者只在所里用。

## 2. 推荐结构

```
员工手机 ──HTTPS──> 反向代理（Caddy 或 Nginx，同一台机器）──> 127.0.0.1:4181 填写端
                                                                │
                                                         同一个进程、同一个数据库
                                                                │
老板浏览器 ──私网或本机──────────────────────────────────> 127.0.0.1:4179 管理端
```

填写端只接受来自本机（127.0.0.1）的连接，所以反向代理必须和工作台在同一台机器上；如果工作台在所里、代理在云上，要用一条终点在工作台本机的隧道（例如 frp、SSH 反向隧道），隧道同样受备案规则约束。

## 3. 启动受控工作站

在工作台所在机器上（Node.js 24），把下面的域名换成你自己的：

```sh
cd /path/to/studio/程序
STUDIO_KEY="$(openssl rand -hex 32)"      # 固定的主理人密钥，只给老板本人；也可以不设，默认用数据目录里的 install.key
export STUDIO_KEY
STUDIO_STAFF_PORT=4181 \
STUDIO_STAFF_ORIGIN=https://reply.example.org \
node src/server.mjs
```

- `STUDIO_STAFF_ORIGIN` 必须是 `https://`、不带路径，且不能和管理端地址相同。设置后，工作台生成的填写链接就是 `https://reply.example.org/#<凭据>`，界面上会显示为「对外链接」。
- 数据位置默认和双击版相同（见 [ops-api.md](ops-api.md) 第 2 节），也可以用 `STUDIO_DATA` 指定。**不要**让双击版和受控版同时打开同一个数据目录。
- 密钥要固定：用 `STUDIO_KEY` 环境变量，或者保留数据目录里的 `install.key`。不要每次启动换一个，否则老板的浏览器每次都要重新输入。
- 让它常驻：macOS 可以用 `launchd` 的用户级 LaunchAgent，Linux 用 `systemd --user`，都不需要管理员权限之外的东西；具体文件按客户机器写，并在重启后实测。

## 4. 反向代理示例

### Caddy（自动申请证书）

```
reply.example.org {
	encode gzip
	reverse_proxy 127.0.0.1:4181 {
		header_up Host {host}
	}
	request_body {
		max_size 12MB
	}
}
```

### Nginx

```
server {
    listen 443 ssl http2;
    server_name reply.example.org;
    ssl_certificate     /etc/ssl/reply.example.org/fullchain.pem;
    ssl_certificate_key /etc/ssl/reply.example.org/privkey.pem;
    client_max_body_size 12m;
    location / {
        proxy_pass http://127.0.0.1:4181;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_read_timeout 60s;
    }
}
server { listen 80; server_name reply.example.org; return 301 https://$host$request_uri; }
```

要点：

- 必须把原始 Host（`reply.example.org`）传给填写端，它会核对 Host 和 Origin，不一致就拒绝。不要为了「先跑通」去掉这些检查。
- 只代理填写端口 4181。**不要**代理 4179。
- 附件上限 8 MB，Base64 后约 11 MB，代理的请求体上限设 12 MB 左右。
- 填写端自带防缓存、禁止嵌入、内容安全策略等响应头，代理不要覆盖。
- 请让代理带上 `X-Forwarded-For`（Caddy 默认会带，Nginx 用上面那一行）。填写端按代理最后加上的那个地址统计「凭据猜错」的次数，同一个地址十分钟内猜错 30 次会被暂停十分钟；没带这个头时，经本机代理来的请求不计数（链接凭据有 256 位，猜不中）。地址不对、链接已交回或已过期都只拒绝，不计数，所以不会因为有人乱发请求就让全所交不了回单。

## 5. 上线检查

1. 在工作台派一件测试工作，复制填写链接，用一台不连公司 Wi-Fi 的手机在微信里打开。
2. 填写并提交，确认工作台里出现「待验收」，命令日志（`GET /api/v1/journal`）里有一条 `staff:<姓名>` 的 `d-reply`。
3. 再打开同一个链接，应提示「填写页已经交回、过期或撤回」。
4. 用浏览器直接访问 `https://reply.example.org/api/v1/state`，应返回「这里只接收工作回单」。
5. 查看数据目录 `logs/` 里没有报错；自动备份在 `backups/` 里按天生成。

## 6. 信任边界（老板应知道）

- 链接被转发到群里，拿到的人可以以该员工的名义交一次。交回后链接失效；验收时请核对实际交付人。
- 附件会核对常见格式的文件头（PDF、PNG、JPEG、WebP、GIF、Office 文档），下载时一律作为附件保存，不会在工作台里直接打开执行。
- 同一来源连续输错链接凭据 30 次后，十分钟内拒绝再试。
- 恢复备份后，所有已发出的填写链接作废，需要重新复制。
