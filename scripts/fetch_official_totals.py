"""Refresh the frozen citywide daily series used by the annual reference view."""
from collections import Counter
from datetime import date, timedelta, datetime, timezone
import hashlib
import json
import os
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
BASE = "https://data.cityofnewyork.us/resource/erm2-nwe9.json"
QUERY = {"$select":"date_trunc_ymd(created_date) as day,count(*) as n",
         "$where":"created_date >= '2025-01-01T00:00:00' AND created_date < '2026-01-01T00:00:00'",
         "$group":"date_trunc_ymd(created_date)", "$order":"day", "$limit":"400"}


def main():
    headers = {"Accept":"application/json"}
    if os.environ.get("SOCRATA_APP_TOKEN"):
        headers["X-App-Token"] = os.environ["SOCRATA_APP_TOKEN"]
    uri = BASE+"?"+urlencode(QUERY)
    req = Request(uri, headers=headers)
    with urlopen(req, timeout=150) as response:
        raw = response.read()
    rows = json.loads(raw)
    expected = {str(date(2025,1,1)+timedelta(days=i)) for i in range(365)}
    if len(rows)!=365 or {r["day"][:10] for r in rows} != expected:
        raise ValueError("Official daily coverage is incomplete")
    if any(int(r["n"])<=0 for r in rows):
        raise ValueError("Empty day in citywide aggregate")
    directory=ROOT/"data/supplemental"
    directory.mkdir(exist_ok=True)
    result=dict(retrieved=datetime.now(timezone.utc).isoformat(),query=uri,
                source_response_sha256=hashlib.sha256(raw).hexdigest(),rows=rows)
    tmp=directory/"official_daily_2025.tmp"
    tmp.write_text(json.dumps(result,indent=2),encoding="utf8")
    tmp.replace(directory/"official_daily_2025.json")
    print("Official 2025 daily counts saved separately.")


if __name__=="__main__":
    main()
