"""Official row spot check. One smallest numerical key per retained day."""
import csv
import json
from datetime import datetime, timezone
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from download_data import ROOT, RAW
from fetch_official_totals import BASE

if __name__ == "__main__":
    representatives = {}
    with RAW.open(encoding="utf-8-sig",newline="") as f:
        for r in csv.DictReader(f):
            created = datetime.strptime(r["Created Date"],"%m/%d/%Y %I:%M:%S %p")
            day=str(created.date())
            if not "2025-08-21" <= day <= "2025-08-26":
                continue
            key=int(r["Unique Key"])
            if key < int(representatives.get(day,{}).get("unique_key",10**20)):
                end=datetime.strptime(r["Closed Date"],"%m/%d/%Y %I:%M:%S %p") if r["Closed Date"] else None
                representatives[day]=dict(unique_key=str(key),created_date=created.isoformat(),
                    closed_date=end.isoformat() if end else None,borough=r["Borough"],
                    complaint_type=r["Complaint Type"],status=r["Status"])
    sample=list(representatives.values())
    keys=",".join("'"+r["unique_key"]+"'" for r in sample)
    query={"$select":",".join(sample[0]),"$where":"unique_key in ("+keys+")","$limit":"6"}
    uri=BASE+"?"+urlencode(query)
    with urlopen(Request(uri,headers={"Accept":"application/json"}),timeout=120) as f:
        latest={str(r["unique_key"]):r for r in json.load(f)}
    result=[]
    for row in sorted(sample,key=lambda r:r["created_date"]):
        current=latest.get(row["unique_key"])
        if current is not None:
            for field in ["closed_date","created_date"]:
                if current.get(field):
                    current[field]=datetime.fromisoformat(current[field]).isoformat()
            different=[k for k in row if row.get(k)!=current.get(k)]
        else:
            different=["missing_record"]
        result.append(dict(archived=row,official=current,changed=different))
    target=ROOT/"data/supplemental/key_check.json"
    target.write_text(json.dumps(dict(retrieved=datetime.now(timezone.utc).isoformat(),query=uri,results=result),indent=2),encoding="utf8")
    print([(r["archived"]["unique_key"],r["changed"]) for r in result])
