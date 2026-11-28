"""Fetch the exact public CSV blob and verify the bytes before replacement."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import hashlib
import json
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
BLOB = "321511dc53f609037c7bbde2eb5f66ca4147a60f"
SIZE = 31858400
URL = "https://api.github.com/repos/madelineswallows/NYC-311-Data-Cleaning/git/blobs/" + BLOB
RAW = ROOT / "data/raw/mirror.csv"


def verify(raw):
    expected = f"blob {SIZE}\0".encode()
    if len(raw) != SIZE or hashlib.sha1(expected + raw).hexdigest() != BLOB:
        raise ValueError("Incomplete download or Git blob digest mismatch")


def download():
    RAW.parent.mkdir(parents=True, exist_ok=True)
    if RAW.exists():
        verify(RAW.read_bytes())
        print("Verified local source")
        return
    with tempfile.TemporaryDirectory() as temp:
        def get(start):
            end = min(SIZE, start + 1024 * 1024) - 1
            path = Path(temp) / str(start)
            subprocess.run(["curl", "-fLsS", "--retry", "3", "--max-time", "180",
                            "-H", "Accept: application/vnd.github.raw+json",
                            "-r", f"{start}-{end}", URL, "-o", str(path)], check=True)
            part = path.read_bytes()
            if len(part) == SIZE:
                part = part[start:end + 1]
            if len(part) != end - start + 1:
                raise ValueError(f"Incomplete byte range {start}-{end}")
            return part
        with ThreadPoolExecutor(max_workers=5) as pool:
            raw = b"".join(pool.map(get, range(0, SIZE, 1024 * 1024)))
    verify(raw)
    temp_path = RAW.with_suffix(".partial")
    temp_path.write_bytes(raw)
    temp_path.replace(RAW)
    print("Verified", datetime.now(timezone.utc).isoformat(), hashlib.sha256(raw).hexdigest())


if __name__ == "__main__":
    download()
