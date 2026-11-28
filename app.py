"""Serve the local 311 dashboard and only its public analysis inputs."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent


class DashboardHandler(SimpleHTTPRequestHandler):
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
    port = parser.parse_args().port
    if not (ROOT / "data/processed/records.json").is_file():
        parser.exit(2, "Missing data/processed/records.json. Rebuild the local snapshot first.\n")
    server = ThreadingHTTPServer(("127.0.0.1", port), partial(DashboardHandler, directory=ROOT))
    print(f"Open http://127.0.0.1:{server.server_port}/app/  (Ctrl+C to stop)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
