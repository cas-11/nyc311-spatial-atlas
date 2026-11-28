"""Rebuild the public analysis view and a row-accounting audit (Python 3.12)."""
import csv
import hashlib
import json
from collections import Counter
from datetime import datetime
from pathlib import Path
from download_data import RAW, ROOT, URL, BLOB, verify

DISTRICTS = {"BRONX", "BROOKLYN", "MANHATTAN", "QUEENS", "STATEN ISLAND"}
FIELDS = ["Unique Key", "Created Date", "Closed Date", "Complaint Type",
          "Borough", "Status", "Latitude", "Longitude"]


def parse_time(value):
    try:
        return datetime.strptime(value, "%m/%d/%Y %I:%M:%S %p")
    except ValueError:
        return None


def clean(raw, out, docs):
    source = raw.read_bytes()
    verify(source)
    audit = Counter()
    missing = Counter()
    seen = set()
    records = []
    status_counts = Counter()
    with raw.open(encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        columns = reader.fieldnames
        for r in reader:
            audit["raw"] += 1
            for field in FIELDS:
                if not r[field].strip():
                    missing[field] += 1
            key = r["Unique Key"].strip()
            if not key or key in seen:
                audit["duplicate" if key else "no_key"] += 1
                continue
            seen.add(key)
            created = parse_time(r["Created Date"])
            if not created:
                audit["bad_created"] += 1
                continue
            try:
                lat, lon = float(r["Latitude"]), float(r["Longitude"])
                if not (40.45 <= lat <= 40.95 and -74.30 <= lon <= -73.65):
                    audit["outside_nyc_envelope"] += 1
            except ValueError:
                audit["missing_or_bad_coordinates"] += 1
            borough = r["Borough"].strip().upper()
            if borough not in DISTRICTS:
                audit["unknown_borough"] += 1
                borough = "UNSPECIFIED"
            status = r["Status"].strip().upper()
            status_counts[status] += 1
            closed = status == "CLOSED"
            end = parse_time(r["Closed Date"])
            if r["Closed Date"].strip() and not end:
                audit["bad_closed_date"] += 1
            duration = (end - created).total_seconds() / 3600 if end else None
            if duration is not None and duration < 0:
                audit["negative_duration"] += 1
            if closed and not end:
                audit["closed_no_end"] += 1
            if end and not closed:
                audit["end_with_nonclosed_status"] += 1
            records.append(dict(date=created.date().isoformat(), hour=created.hour,
                                borough=borough, type=r["Complaint Type"].strip() or "Unspecified",
                                hours=duration if closed and duration is not None and duration >= 0 else None,
                                closed=closed))
    days = Counter(r["date"] for r in records)
    start, stop = min(days), max(days)
    retained = [r for r in records if start < r["date"] < stop]
    audit["boundary_excluded"] = len(records) - len(retained)
    audit["retained"] = len(retained)
    out.mkdir(parents=True, exist_ok=True)
    docs.mkdir(parents=True, exist_ok=True)
    (out / "records.json").write_text(json.dumps(retained, ensure_ascii=False, separators=(",", ":"), allow_nan=False), encoding="utf8")
    groups = Counter(r["borough"] for r in retained)
    types = Counter(r["type"] for r in retained)
    audit["valid_hours"] = sum(r["hours"] is not None for r in retained)
    audit["closed_retained"] = sum(r["closed"] for r in retained)
    audit["observed_hour_cells"] = len({(r["date"], r["hour"]) for r in retained})
    result = dict(source=URL, blob=BLOB, sha256=hashlib.sha256(source).hexdigest(),
                  acquired= datetime.fromtimestamp(raw.stat().st_mtime).astimezone().isoformat(),
                  source_columns=columns, audit=audit, missing={k:missing[k] for k in FIELDS},
                  source_days=dict(sorted(days.items())), raw_status=status_counts,
                  retained_borough=groups, retained_type=dict(types.most_common()))
    (out / "audit.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf8")
    lines = ["# 快照质量与探索性分析", "",
             f"原始 CSV {audit['raw']:,} 行、{len(columns)} 列。SHA-256 为 `{result['sha256']}`。固定 Git blob 为 `{BLOB}`。",
             f"本机原文件最后写入时间 {result['acquired']}；数据截至镜像作者导出时。两个时间点含义不同。",
             f"原表创建日 {start} 至 {stop}。唯一键重复 {audit['duplicate']} 条，缺键 {audit['no_key']} 条，建档时间解析失败 {audit['bad_created']} 条。",
             f"去掉首尾日期共 {audit['boundary_excluded']:,} 条。分析视图共 {len(retained):,} 条，{len(types)} 种原始问题类型，覆盖 {audit['observed_hour_cells']} 个有记录的日期×小时组合。",
             f"状态结案 {audit['closed_retained']:,} 条，其中可计算有效耗时 {audit['valid_hours']:,} 条。",
             f"原表负时长 {audit['negative_duration']} 条，结案缺终点 {audit['closed_no_end']} 条，非结案有终点 {audit['end_with_nonclosed_status']} 条。缺失或非法坐标对 {audit['missing_or_bad_coordinates']} 条，纽约粗略包络外 {audit['outside_nyc_envelope']} 条。地理检查只作标记，不删诉求。",
             "", "|原始字段|缺失条数|缺失率|", "|---|---:|---:|"]
    lines += [f"|{k}|{missing[k]}|{missing[k]/audit['raw']:.2%}|" for k in FIELDS]
    for title, freq in [("原表每日记录",dict(sorted(days.items()))), ("分析窗口地域分布",groups), ("分析窗口前十类别",dict(types.most_common(10)))]:
        lines += ["", f"## {title}", "", "|取值|条数|", "|---|---:|"] + [f"|{k}|{v:,}|" for k,v in freq.items()]
    lines += ["", "原始样本入选概率未知，无法以此估计全年总量。缺失地理坐标可能集中于特定业务类型。行政区采用来源已有标签，未以地址反向识别。窗口两端各舍去一日仅用于减少截断影响。每日存在记录与全天各小时均有记录，都不能证明与官方全量严格一致。"]
    (docs / "eda_quality.md").write_text("\n".join(lines)+"\n", encoding="utf8")
    print(audit, groups, types.most_common(5))


if __name__ == "__main__":
    clean(RAW, ROOT / "data/processed", ROOT / "docs")
