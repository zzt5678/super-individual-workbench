# 来店留言板

给小店用的留言板：客人写一句话，店里的屏幕上马上看得到。只用 Python 自带的库，不用装别的东西。

## 运行

需要 Python 3.8 或更新的版本。

```sh
python3 app.py
```

浏览器打开 http://127.0.0.1:{{PORT}}

换一个端口：

```sh
python3 app.py --port 9000
```

留言存在 `data/messages.json`，第一次有人留言时自动建好。想清空就删掉这个文件。

## 接口

| 地址 | 作用 |
| --- | --- |
| `GET /` | 留言板页面 |
| `POST /messages` | 写一条，表单字段 `name`、`text` |
| `GET /api/messages` | 全部留言，JSON |
