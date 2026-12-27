# 营业提醒

到点提醒开门、关门、收货。提醒写在 `reminders.json` 里，改完重启生效。

```sh
python3 bell.py --port {{PORT}}
```

`GET /api/reminders` 返回全部提醒。
