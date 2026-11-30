#!/usr/bin/env python3
"""Local preview server with UTF-8 JS and font MIME types Safari needs."""
import argparse
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path

ROOT = Path(__file__).resolve().parent


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def guess_type(self, path):
        lower = str(path).split("?", 1)[0].lower()
        if lower.endswith(".js"):
            return "text/javascript; charset=utf-8"
        if lower.endswith(".css"):
            return "text/css; charset=utf-8"
        if lower.endswith(".ttf"):
            return "font/ttf"
        if lower.endswith(".woff2"):
            return "font/woff2"
        if lower.endswith(".html"):
            return "text/html; charset=utf-8"
        return super().guess_type(path)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--port", type=int, default=8088)
    p.add_argument("--bind", default="127.0.0.1")
    args = p.parse_args()
    httpd = ThreadingHTTPServer((args.bind, args.port), Handler)
    print(f"Serving {ROOT} at http://{args.bind}:{args.port}/")
    httpd.serve_forever()


if __name__ == "__main__":
    main()
