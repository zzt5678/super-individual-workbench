import hashlib
import html
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


def read_env():
    values = {}
    path = Path(__file__).resolve().parent / ".env"
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            name, value = line.split("=", 1)
            value = value.strip()
            if len(value) > 1 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            values[name.strip().replace("export ", "")] = value
    for name in ("SMS_SENDER", "SMS_API_KEY", "PORT"):
        if os.environ.get(name) and not values.get(name):
            values[name] = os.environ[name]
    return values


conf = read_env()
missing = [name for name in ("SMS_SENDER", "SMS_API_KEY") if not conf.get(name)]
if missing:
    sys.exit("缺少配置：" + "、".join(missing) + "。把 .env.example 复制成 .env 再填上")

print("读到的配置", conf, flush=True)


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/health":
            kind = "application/json"
            body = json.dumps(
                {
                    "ok": True,
                    "sender": conf["SMS_SENDER"],
                    # 对得上平台后台显示的指纹，就说明密钥没有填错
                    "key_fingerprint": hashlib.sha256(conf["SMS_API_KEY"].encode()).hexdigest()[:16],
                },
                ensure_ascii=False,
            )
        elif self.path == "/":
            kind = "text/html"
            body = "<!doctype html><meta charset=utf-8><title>取货短信提醒</title><h1>取货短信提醒</h1><p>发件人：【%s】</p>" % html.escape(
                conf["SMS_SENDER"]
            )
        else:
            return self.send_error(404)
        data = body.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


port = int(conf.get("PORT") or {{PORT}})
print("取货短信提醒已启动：http://127.0.0.1:%d" % port, flush=True)
ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
