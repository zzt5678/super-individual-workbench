import argparse
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

parser = argparse.ArgumentParser(description="营业提醒")
parser.add_argument("--port", type=int, default={{PORT}})
args = parser.parse_args()
reminders = json.loads((Path(__file__).resolve().parent / "reminders.json").read_text(encoding="utf-8"))


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/api/reminders":
            kind, body = "application/json", json.dumps({"reminders": reminders}, ensure_ascii=False)
        else:
            rows = "".join("<li>%s %s</li>" % (r["at"], r["text"]) for r in reminders)
            kind, body = "text/html", "<!doctype html><meta charset=utf-8><title>营业提醒</title><h1>营业提醒</h1><ul>%s</ul>" % rows
        data = body.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


print("营业提醒已启动：http://127.0.0.1:%d" % args.port, flush=True)
ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()
