# 叫号屏

面馆、理发店用的叫号屏。店员点「下一位」，大屏上的号码就往前走。

```sh
python3 queue_screen.py
```

大屏打开 http://127.0.0.1:{{PORT}} 。

接口：`GET /api/now` 看现在叫到几号，`POST /api/next` 叫下一位。
