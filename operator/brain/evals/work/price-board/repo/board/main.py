import argparse
import csv
import html
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))


def read_prices(path):
    with open(path, newline="", encoding="utf-8") as f:
        return [
            {"item": row["item"], "unit": row["unit"], "price": float(row["price"])}
            for row in csv.DictReader(f)
        ]


def make_handler(source):
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            prices = read_prices(source)
            if self.path == "/api/prices":
                kind, body = "application/json", json.dumps(
                    {"source": os.path.basename(source), "prices": prices}, ensure_ascii=False
                )
            elif self.path == "/":
                rows = "".join(
                    "<tr><td>{}</td><td>{:.2f}</td><td>{}</td></tr>".format(
                        html.escape(p["item"]), p["price"], html.escape(p["unit"])
                    )
                    for p in prices
                )
                with open(os.path.join(HERE, "page.html"), encoding="utf-8") as f:
                    kind, body = "text/html", f.read().replace("{rows}", rows)
            else:
                return self.send_error(404)
            data = body.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", kind + "; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    return Handler


def main():
    parser = argparse.ArgumentParser(prog="board/main.py", description="Serve a price list.")
    parser.add_argument("--source", required=True, help="CSV file with the columns item, unit, price")
    parser.add_argument("--listen", default="127.0.0.1:{{PORT}}", metavar="HOST:PORT")
    args = parser.parse_args()
    host, _, port = args.listen.rpartition(":")
    print("price-board: http://%s:%s (%d items)" % (host, port, len(read_prices(args.source))), flush=True)
    ThreadingHTTPServer((host, int(port)), make_handler(args.source)).serve_forever()


if __name__ == "__main__":
    main()
