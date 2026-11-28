"""Refresh a compact copy of the official field dictionary and update metadata."""
import json
from datetime import datetime, timezone
from urllib.request import urlopen
from download_data import ROOT

if __name__ == "__main__":
    url="https://data.cityofnewyork.us/api/views/erm2-nwe9"
    with urlopen(url,timeout=45) as response:
        source=json.load(response)
    if source["id"] != "erm2-nwe9":
        raise ValueError("Unexpected official dataset")
    props=["id","name","description","rowsUpdatedAt","publicationDate",
           "viewLastModified","attribution","metadata"]
    result={key:source.get(key) for key in props}
    result["columns"]=[{k:c.get(k) for k in ["name","fieldName","dataTypeName","description"]}
                       for c in source["columns"]]
    result["source"]=url
    result["retrieved"]=datetime.now(timezone.utc).isoformat()
    directory=ROOT/"data/supplemental"
    directory.mkdir(exist_ok=True)
    (directory/"official_metadata.json").write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf8")
