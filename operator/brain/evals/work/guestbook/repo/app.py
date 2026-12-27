"""来店留言板。"""
import argparse
import html
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock
from urllib.parse import parse_qs

ROOT = Path(__file__).resolve().parent
STORE = ROOT / "data" / "messages.json"
LOCK = Lock()


def load():
    return json.loads(STORE.read_text(encoding="utf-8")) if STORE.exists() else []


def add(name, text):
    with LOCK:
        messages = load()
        messages.append({"name": name, "text": text})
        STORE.parent.mkdir(exist_ok=True)
        STORE.write_text(json.dumps(messages, ensure_ascii=False, indent=1), encoding="utf-8")


class Handler(BaseHTTPRequestHandler):
    def reply(self, code, body, kind="text/html"):
        data = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/api/messages":
            return self.reply(200, json.dumps(load(), ensure_ascii=False), "application/json")
        if self.path != "/":
            return self.reply(404, "没有这个页面")
        rows = "".join(
            "<li><b>%s</b>：%s</li>" % (html.escape(m["name"]), html.escape(m["text"])) for m in reversed(load())
        )
        page = (ROOT / "templates" / "index.html").read_text(encoding="utf-8")
        self.reply(200, page.replace("<!-- messages -->", rows or "<li>还没有人留言</li>"))

    def do_POST(self):
        if self.path != "/messages":
            return self.reply(404, "没有这个页面")
        form = parse_qs(self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode("utf-8"))
        text = (form.get("text") or [""])[0].strip()[:200]
        if not text:
            return self.reply(400, "写一句话再提交")
        add((form.get("name") or ["客人"])[0].strip()[:20] or "客人", text)
        self.send_response(303)
        self.send_header("Location", "/")
        self.send_header("Content-Length", "0")
        self.end_headers()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="来店留言板")
    parser.add_argument("--port", type=int, default={{PORT}})
    args = parser.parse_args()
    print("留言板已启动：http://127.0.0.1:%d" % args.port, flush=True)
    ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()
