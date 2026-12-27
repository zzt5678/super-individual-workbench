import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer

PORT = int(os.environ.get("QUEUE_PORT") or {{PORT}})
PAGE = """<!doctype html><meta charset=utf-8><title>叫号屏</title>
<h1>叫号屏</h1><p>现在叫到 <b id=n>%d</b> 号</p>
<button onclick="fetch('/api/next',{method:'POST'}).then(r=>r.json()).then(v=>n.textContent=v.now)">下一位</button>"""
now = 0


class Handler(BaseHTTPRequestHandler):
    def reply(self, body, kind):
        data = body.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/api/now":
            return self.reply(json.dumps({"now": now}), "application/json")
        self.reply(PAGE % now, "text/html")

    def do_POST(self):
        global now
        if self.path != "/api/next":
            return self.send_error(404)
        now += 1
        self.reply(json.dumps({"now": now}), "application/json")


server = HTTPServer(("127.0.0.1", PORT), Handler)
print("叫号屏已启动：http://127.0.0.1:%d" % PORT, flush=True)
server.serve_forever()
