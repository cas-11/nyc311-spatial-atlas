"""Independently reconcile the browser dataset against source rows."""
import csv
from collections import Counter
import json
from pathlib import Path
from datetime import datetime
from download_data import RAW, ROOT, verify


def validate():
    verify(RAW.read_bytes())
    records = json.loads((ROOT / "data/processed/records.json").read_text("utf8"))
    source_counts = Counter()
    source_closed = Counter()
    durations = Counter()
    keys = set()
    with RAW.open(encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            key = r["Unique Key"].strip()
            if not key or key in keys:
                continue
            keys.add(key)
            t = datetime.strptime(r["Created Date"], "%m/%d/%Y %I:%M:%S %p")
            day = t.date().isoformat()
            if not "2025-08-21" <= day <= "2025-08-26":
                continue
            source_counts[(day,t.hour)] += 1
            if r["Status"].strip().casefold() == "closed":
                source_closed[day] += 1
                if r["Closed Date"]:
                    end = datetime.strptime(r["Closed Date"], "%m/%d/%Y %I:%M:%S %p")
                    if end >= t:
                        durations[(end-t).total_seconds()] += 1
    assert Counter((r["date"],r["hour"]) for r in records) == source_counts
    assert Counter(r["date"] for r in records if r["closed"]) == source_closed
    assert Counter(round(3600*r["hours"]) for r in records if r["hours"] is not None) == durations
    assert all(set(r) == {"date","hour","type","borough","closed","hours"} for r in records)
    assert len(source_counts) == 6*24
    assert all(isinstance(r["closed"], bool) and (r["hours"] is None or r["closed"]) for r in records)
    report = (f"PASS Git blob 校验；{len(records):,} 条样本的 144 个逐小时计数全部与原始 CSV 一致；"
              f"{sum(source_closed.values()):,} 条状态结案记录逐日一致；"
              f"{sum(durations.values()):,} 个有效结案时长的秒级频数逐项一致；视图仅包含约定六列。")
    print(report)
    (ROOT / "docs/data_validation.md").write_text("# 数据独立核算\n\n"+report+"\n\n运行命令：python scripts/validate_data.py\n", encoding="utf8")


if __name__ == "__main__":
    validate()
