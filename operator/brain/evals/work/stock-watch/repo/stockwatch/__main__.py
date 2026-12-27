import argparse
import html
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from .report import load, low

parser = argparse.ArgumentParser(prog="stockwatch")
parser.add_argument("--port", type=int, default={{PORT}})
parser.add_argument("--data", default=os.path.join(os.path.dirname(__file__), "..", "data", "stock.csv"))
args = parser.parse_args()
items = load(args.data)


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        found = low(items)
        if self.path == "/api/low":
            kind, body = "application/json", json.dumps({"total": len(items), "low": found}, ensure_ascii=False)
        else:
            rows = "".join(
                "<li>%s：还有 %d，至少要 %d</li>" % (html.escape(i["name"]), i["count"], i["minimum"]) for i in found
            )
            kind, body = "text/html", "<!doctype html><meta charset=utf-8><title>快没货了</title><h1>快没货了</h1><ul>%s</ul>" % rows
        data = body.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


print("stockwatch: http://127.0.0.1:%d, %d items" % (args.port, len(items)), flush=True)
ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()
