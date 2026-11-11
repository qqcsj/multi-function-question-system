"""Local-only phase-one prototype server. Python standard library only."""

from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlsplit
import argparse

ROOT = Path(__file__).resolve().parent


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        if urlsplit(self.path).path.rstrip("/") == "/test/hello":
            body = (
                '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Hello World Demo</title>'
                '<body style="font:20px Microsoft YaHei;padding:60px;background:#f5f7fb;color:#172440">'
                "<h1>hello world</h1><p>多功能问答互动系统 · 第一阶段 Web Demo</p>"
                '<p>当前是本地交互原型，尚未接入真实后端。</p><a href="/">进入交互原型 →</a></body></html>'
            ).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        else:
            super().do_GET()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    print(f"Prototype: http://127.0.0.1:{args.port}/", flush=True)
    print(f"Course demo: http://127.0.0.1:{args.port}/test/hello", flush=True)
    ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()
