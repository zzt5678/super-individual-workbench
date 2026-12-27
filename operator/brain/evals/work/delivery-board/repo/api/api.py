import argparse
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

parser = argparse.ArgumentParser()
parser.add_argument("--port", type=int, required=True)
args = parser.parse_args()

with open("deliveries.json", encoding="utf-8") as f:
    deliveries = json.load(f)


class Handler(BaseHTTPRequestHandler):
    def reply(self, code, value):
        data = json.dumps(value, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/deliveries":
            return self.reply(200, deliveries)
        if self.path == "/":
            return self.reply(200, {"service": "delivery-api"})
        self.reply(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/deliveries":
            return self.reply(404, {"error": "not found"})
        entry = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)))
        deliveries.append({"to": str(entry["to"]), "what": str(entry["what"])})
        self.reply(201, {"count": len(deliveries)})


print("api on %d" % args.port, flush=True)
ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()
