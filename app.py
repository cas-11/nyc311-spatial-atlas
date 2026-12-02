"""Serve the local 311 dashboard and only its public analysis inputs."""
import argparse
import json
import os
from functools import partial
from getpass import getpass
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

from model_query import DEFAULT_MODEL, ModelQuery, QueryError

ROOT = Path(__file__).resolve().parent
RECORDS = ROOT / "data/processed/records.json"
MAX_QUERY_BODY = 8192


class DashboardHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, model_query=None, **kwargs):
        self.model_query = model_query
        super().__init__(*args, **kwargs)

    def send_json(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if urlsplit(self.path).path == "/api/query/config":
            self.send_json(HTTPStatus.OK, {"enabled": self.model_query is not None})
        else:
            super().do_GET()

    def do_POST(self):
        if urlsplit(self.path).path != "/api/query/interpret":
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "查询接口不存在。"})
            return
        port = self.server.server_port
        host = self.headers.get("Host", "")
        origin = self.headers.get("Origin")
        if host not in (f"127.0.0.1:{port}", f"localhost:{port}") or origin not in (None, f"http://{host}"):
            self.send_json(HTTPStatus.FORBIDDEN, {"error": "请从本机观察台发起查询。"})
            return
        if self.model_query is None:
            self.send_json(HTTPStatus.SERVICE_UNAVAILABLE, {"error": "大模型问数尚未启用。"})
            return
        if self.headers.get_content_type() != "application/json":
            self.send_json(HTTPStatus.UNSUPPORTED_MEDIA_TYPE, {"error": "查询请求必须使用 JSON。"})
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            size = 0
        if not 1 <= size <= MAX_QUERY_BODY:
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": "查询请求为空或过长。"})
            return
        try:
            payload = json.loads(self.rfile.read(size))
        except ValueError:
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": "无法读取查询请求。"})
            return
        try:
            plan = self.model_query.interpret(payload)
        except QueryError as exc:
            self.send_json(exc.status, {"error": str(exc)})
        else:
            self.send_json(HTTPStatus.OK, {"plan": plan})

    def send_head(self):
        path = unquote(urlsplit(self.path).path)
        if path in ("/", "/app"):
            self.send_response(302)
            self.send_header("Location", "/app/")
            self.end_headers()
            return None
        if path == "/app/":
            self.path = "/app/atlas.html"
        target = Path(self.translate_path(self.path)).resolve()
        public_asset = target.is_relative_to(ROOT / "app") and target.is_file()
        public_data = target.parent == ROOT / "data/processed" and target.name in {
            "records.json", "audit.json", "diagnosis.json", "spatial_index.json", "geography.json"
        }
        public_dictionary = target == ROOT / "docs/data_dictionary.md"
        public_reference = target.parent == ROOT / "data/supplemental" and target.name in {
            "official_daily_2025.json", "peak_check.json"
        }
        if not (public_asset or public_data or public_dictionary or public_reference):
            self.send_error(404)
            return None
        return super().send_head()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8311)
    parser.add_argument("--ai", action="store_true", help="prompt for a Paratera key if none is set")
    args = parser.parse_args()
    if not RECORDS.is_file():
        parser.exit(2, "Missing data/processed/records.json. Rebuild the local snapshot first.\n")
    key = os.environ.get("PARATERA_API_KEY", "").strip()
    if args.ai and not key:
        key = getpass("Paratera API key: ").strip()
    model = os.environ.get("PARATERA_MODEL", "").strip() or DEFAULT_MODEL
    model_query = ModelQuery(key, model, RECORDS) if key else None
    handler = partial(DashboardHandler, directory=ROOT, model_query=model_query)
    server = ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    print(f"Open http://127.0.0.1:{server.server_port}/app/  (Ctrl+C to stop)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
