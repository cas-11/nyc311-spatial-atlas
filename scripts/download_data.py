"""Fetch the exact public CSV blob and verify the bytes before replacement."""
from pathlib import Path
from datetime import datetime, timezone
import hashlib
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
BLOB = "321511dc53f609037c7bbde2eb5f66ca4147a60f"
SIZE = 31858400
URL = "https://api.github.com/repos/madelineswallows/NYC-311-Data-Cleaning/git/blobs/" + BLOB
RAW_URL = (
    "https://raw.githubusercontent.com/madelineswallows/NYC-311-Data-Cleaning/"
    "1d0fc85b41cbc0115cbd2c2370f96820c337b6ab/data/raw/"
    "311_Service_Requests_from_2010_to_Present_20250828.csv"
)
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
    with urlopen(RAW_URL, timeout=120) as response:
        raw = response.read(SIZE + 1)
    verify(raw)
    with NamedTemporaryFile(dir=RAW.parent, suffix=".part", delete=False) as output:
        pending = Path(output.name)
    try:
        pending.write_bytes(raw)
        pending.replace(RAW)
    finally:
        pending.unlink(missing_ok=True)
    print("Verified", datetime.now(timezone.utc).isoformat(), hashlib.sha256(raw).hexdigest())


if __name__ == "__main__":
    download()
