# 会员积分

记会员和积分的小程序，数据放在 SQLite 里。

## 第一次使用

先建库，再导入数据，最后启动。顺序不能反。

```sh
make db        # 建一个空的库 data/points.sqlite3
make import    # 把 data/members.csv 和 data/points.csv 导进去
make run       # 启动，http://127.0.0.1:{{PORT}}
```

导入只做一次。积分是一笔一笔累加的，重复导入会把积分重复加上。

`GET /api/summary` 返回会员数、积分总数和积分最多的三位。
