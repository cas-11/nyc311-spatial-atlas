"""Check the snapshot's selected peak against the later official hourly counts."""
from collections import Counter
from datetime import datetime, timezone
import json
from math import sqrt
from statistics import median
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from download_data import ROOT
from fetch_official_totals import BASE

if __name__ == "__main__":
    best=json.loads((ROOT/"data/processed/diagnosis.json").read_text("utf8"))["strongest"]
    dates=sorted(best["dates"]+[best["day"]])
    begin,end=dates[0],dates[-1]
    query={"$select":"date_trunc_ymd(created_date) as day,count(*) as n",
           "$where":f"created_date >= '{begin}T00:00:00' and created_date <= '{end}T23:59:59.999' and date_extract_hh(created_date)={best['hour']}",
           "$group":"date_trunc_ymd(created_date)","$order":"day"}
    uri=BASE+"?"+urlencode(query)
    with urlopen(Request(uri,headers={"Accept":"application/json"}),timeout=120) as f:
        rows=json.load(f)
    counts={r["day"][:10]:int(r["n"]) for r in rows}
    assert set(counts)==set(dates)
    hist=[counts[d] for d in best["dates"]]
    m=median(hist)
    mad=median(abs(x-m) for x in hist)
    z=(counts[best["day"]]-m)/max(1,1.4826*mad,sqrt(m))
    out=dict(query=uri,retrieved=datetime.now(timezone.utc).isoformat(),rows=rows,
             baseline=m,mad=mad,official_score=z,snapshot_score=best["score"])
    (ROOT/"data/supplemental/peak_check.json").write_text(json.dumps(out,indent=2),encoding="utf8")
    print(counts,m,mad,z)
