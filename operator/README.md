# 发行方：打包和分发

内置助手的模型由发行方提供。这个目录只在发行方这边用，不进客户的程序包。

| 位置 | 作用 |
| --- | --- |
| [brain/](brain/README.md) | 模型网关：开通客户、发激活码、续期停用、看用量、真实模型评测 |
| [chat/](chat/README.md) | 专线：按设备签名认人的模型服务，一台电脑一份配置，适合先用起来 |
| [agent/](agent/README.md) | 打给老板的 Mac App |
| [manage.mjs](manage.mjs) | 打文件夹版的客户包 |
| [freeze.mjs](freeze.mjs)、[client.sha256](client.sha256) | 分发清单：客户包和 App 只含清单里、内容对得上的文件 |
| [provider.mjs](provider.mjs) | 专线调用模型厂商的部分 |

## 打文件夹版的客户包

从可信的完整版本运行，输出目录必须还不存在：

```sh
node operator/manage.mjs pack ../studio-client
# 同时放入这位客户的开通信息（见 brain/README.md 第 5 节），这份包只给他一位
node operator/manage.mjs pack ../studio-qinghe --code ../青禾商行.local.json
```

不带 `--code` 时，客户在「设置 → 助手」里自己贴激活码；没贴之前，记录、派活、台账、日程照常能用。包里没有发行方的程序、密钥和账本，也没有任何人的数据。更新客户电脑时只换程序，不要拷走或覆盖他的数据目录，步骤见[技术说明第 4 节](../studio/程序/README.md)。

## 更新分发清单

改过要分发的文件，先重建两个网页，暂存新增和删除的文件，再更新清单，看过差异再提交：

```sh
(cd studio/程序 && node build.mjs && node build.mjs --showcase ../演示配图 ../index.html)
git add -A studio
node operator/freeze.mjs
node --test operator/tests/*.test.mjs
```

清单用来发现误打包和文件变化，挡不住仓库本身被人换掉。通过可信的渠道交付。

## 从 1.8 升级时要知道的

2.0 只有一个助手，由上面的网关或专线开通。1.5 到 1.8 的部署卡、每日自动任务卡和 `/v1/assist` 服务已经不用，源码里也没有了。以前在服务器上装过那个服务（`studio-assist.service`，端口 4781）的，确认没有客户还在用 1.8 的卡以后，可以停掉它；账本自己留一份。专线的环境文件 `/etc/studio-assist/provider.env` 和它用的 Node（`/opt/studio-assist/node`）还在用，别一起删。
