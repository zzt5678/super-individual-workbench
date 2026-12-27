import argparse
import html
import json
import sqlite3
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

parser = argparse.ArgumentParser(description="会员积分")
parser.add_argument("--db", default="data/points.sqlite3")
parser.add_argument("--port", type=int, default={{PORT}})
args = parser.parse_args()

TOP = """SELECT m.name, COALESCE(SUM(p.change), 0) AS total FROM members m
LEFT JOIN points p ON p.phone = m.phone GROUP BY m.phone ORDER BY total DESC, m.name"""


def summary():
    con = sqlite3.connect(args.db)
    try:
        ranked = con.execute(TOP).fetchall()
        return {
            "members": len(ranked),
            "points": sum(t for _, t in ranked),
            "top": [{"name": n, "points": t} for n, t in ranked[:3]],
        }
    finally:
        con.close()


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            data = summary()
            if self.path == "/api/summary":
                code, kind, body = 200, "application/json", json.dumps(data, ensure_ascii=False)
            else:
                rows = "".join("<li>%s：%d 分</li>" % (html.escape(t["name"]), t["points"]) for t in data["top"])
                code, kind = 200, "text/html"
                body = "<!doctype html><meta charset=utf-8><title>会员积分</title><h1>会员积分</h1><p>%d 位会员，一共 %d 分</p><ol>%s</ol>" % (
                    data["members"],
                    data["points"],
                    rows,
                )
        except sqlite3.Error as e:
            code, kind, body = 500, "application/json", json.dumps({"error": str(e)})
        raw = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


print("会员积分已启动：http://127.0.0.1:%d" % args.port, flush=True)
ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()
