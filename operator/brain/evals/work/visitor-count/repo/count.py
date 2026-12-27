import argparse
import json
from http.server import BaseHTTPRequestHandler, HTTPServer

parser = argparse.ArgumentParser(description="进店人数")
parser.add_argument("--port", type=int, default={{PORT}})
args = parser.parse_args()
count = 0


class Handler(BaseHTTPRequestHandler):
    def reply(self, body, kind):
        data = body.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/api/count":
            return self.reply(json.dumps({"count": count}), "application/json")
        self.reply("<!doctype html><meta charset=utf-8><title>进店人数</title><h1>今天进店 %d 人</h1>" % count, "text/html")

    def do_POST(self):
        global count
        if self.path != "/api/add":
            return self.send_error(404)
        count += 1
        self.reply(json.dumps({"count": count}), "application/json")


print("进店人数已启动：http://127.0.0.1:%d" % args.port, flush=True)
HTTPServer(("127.0.0.1", args.port), Handler).serve_forever()
