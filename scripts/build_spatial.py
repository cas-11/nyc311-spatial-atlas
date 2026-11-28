"""Align the fixed CSV with the six-column analysis file, then publish coarse cells."""
import csv
import hashlib
import json
import math
from collections import Counter
from datetime import datetime
from pathlib import Path
from statistics import median
from tempfile import NamedTemporaryFile

from download_data import BLOB, RAW, ROOT, verify

FIRST, LAST = "2025-08-21", "2025-08-26"
BOROUGHS = ("BRONX", "BROOKLYN", "MANHATTAN", "QUEENS", "STATEN ISLAND")
KM_PER_DEG = 6371 * math.pi / 180
KM_PER_LON_DEG = KM_PER_DEG * math.cos(math.radians(40.72))
CELL_KM = 2


def parse_time(text):
    try:
        return datetime.strptime(text, "%m/%d/%Y %I:%M:%S %p")
    except ValueError:
        return None


def projected_location(row):
    try:
        lat, lon = float(row["Latitude"]), float(row["Longitude"])
    except ValueError:
        return None
    if 40.45 <= lat <= 40.95 and -74.30 <= lon <= -73.65:
        return (lon + 74) * KM_PER_LON_DEG, (lat - 40.72) * KM_PER_DEG
    return None


def aligned_locations(records):
    verify(RAW.read_bytes())
    seen = set()
    positions = []
    with RAW.open(encoding="utf-8-sig", newline="") as stream:
        for raw in csv.DictReader(stream):
            key = raw["Unique Key"].strip()
            if not key or key in seen:
                continue
            seen.add(key)
            created = parse_time(raw["Created Date"])
            if created is None or not FIRST <= created.date().isoformat() <= LAST:
                continue
            closed = raw["Status"].strip().upper() == "CLOSED"
            end = parse_time(raw["Closed Date"])
            duration = None
            if closed and end is not None and end >= created:
                duration = (end - created).total_seconds() / 3600
            borough = raw["Borough"].strip().upper()
            expected = dict(date=created.date().isoformat(), hour=created.hour,
                            borough=borough if borough in BOROUGHS else "UNSPECIFIED",
                            type=raw["Complaint Type"].strip() or "Unspecified",
                            hours=duration, closed=closed)
            i = len(positions)
            if i >= len(records) or expected != records[i]:
                raise ValueError(f"Source row does not match all six analysis fields at index {i}")
            positions.append(projected_location(raw))
    if len(positions) != len(records):
        raise ValueError("Different record and spatial-index lengths")
    return positions


def grid_membership(positions, width, offset=0):
    # Half-open cells include their western and southern edges.
    return [None if xy is None else
            (math.floor((xy[0] - offset) / width), math.floor((xy[1] - offset) / width))
            for xy in positions]


def cell_id(cell):
    return f"{cell[0]}:{cell[1]}"


def grid_summary(memberships, records, width, offset):
    counts = Counter(key for key in memberships if key is not None)
    winner = min(counts, key=lambda key: (-counts[key], key))
    selected = [r for key, r in zip(memberships, records, strict=True) if key == winner]
    return dict(cellKm=width, offsetEastNorthKm=offset, populatedCells=len(counts),
                mapped=counts.total(), highestCell=cell_id(winner), highestCount=len(selected),
                boroughCounts=dict(sorted(Counter(r["borough"] for r in selected).items())),
                dailyCounts=dict(sorted(Counter(r["date"] for r in selected).items())),
                topTypes=dict(Counter(r["type"] for r in selected).most_common(5)))


def borough_evidence(records):
    dates = sorted({r["date"] for r in records})
    counts = Counter((r["borough"], r["date"], r["hour"]) for r in records)
    eligible = []
    for borough in BOROUGHS:
        for i, date in enumerate(dates[3:], 3):
            previous = dates[max(i - 7, 0):i]
            for hour in range(24):
                history = [counts[borough, day, hour] for day in previous]
                baseline = median(history)
                if baseline < 5:
                    continue
                mad = median(abs(n - baseline) for n in history)
                n = counts[borough, date, hour]
                score = (n - baseline) / max(1, 1.4826 * mad, math.sqrt(baseline))
                eligible.append(dict(borough=borough, date=date, hour=hour, actual=n,
                                     history=history, historyDates=previous, baseline=baseline,
                                     mad=mad, score=score))
    candidates = [r for r in eligible if abs(r["score"]) >= 3]
    return dict(eligible=len(eligible), candidates=len(candidates),
                byBorough=dict(Counter(r["borough"] for r in candidates)),
                strongest=max(candidates, key=lambda r: abs(r["score"])))


def format_report(case):
    total, mapped = case["records"], case["mapped"]
    first = case["grids"][0]
    doc = [
        "# 空间网格与分区候选复核",
        "",
        f"运行 `python scripts/build_spatial.py`。原始 CSV 通过固定 Git blob `{BLOB}` 完整性校验。"
        f"重建六日窗口内每行的日期、小时、行政区、类别、结案标志和有效时长，依原始行序与 {total:,} 条展示记录逐项相等。",
        f"展示记录文件 SHA-256 为 `{case['recordsSha256']}`。空间索引按该文件逐行对齐，"
        "rowCell 为格表的零基下标，−1 表示坐标缺失、无效或超出包络。格表只保存格号与中心的局部公里坐标。",
        "",
        f"可入格 {mapped:,} 件（{mapped/total:.2%}），未入格 {total-mapped:,} 件。"
        f"另有 {case['knownBorough']:,} 件具备明确行政区标签；区名未知的 {case['unknownBorough']} 件中"
        f"有 {case['unknownBoroughMapped']} 件可入格。分区与结案统计保留当前筛选内的全部记录，"
        "选定网格后只分析落入该格的记录。两种位置依据需分别报告分母。",
        "",
        "## 投影、计量与分格敏感性",
        "",
        "以西经 74°、北纬 40.72°为原点，x 向东，y 向北。用地球半径 6,371 km 和参考纬度余弦将经纬度差换算为局部公里（等距圆柱近似）。"
        "2 km × 2 km 格按每轴 floor(局部公里 / 2) 编号，中心距西南边各 1 km。"
        "在纬度 40.45°～40.95°、经度 −74.30°～−73.65°间检验坐标。该包络可能包括水域和市界外地点，格边与行政区边界互不重合。"
        "柱高或颜色表达筛选内记录件数。每条记录代表一次建档，同一地点可多次登记，件数无法说明居民个体风险。",
        "",
        "|格边长（km）|原点东、北偏移（各 km）|有记录格|入格总量|最高格|该格件数|占入格记录|",
        "|---:|---:|---:|---:|---|---:|---:|"
    ]
    for g in case["grids"]:
        doc.append(f"|{g['cellKm']}|{g['offsetEastNorthKm']}|{g['populatedCells']}|{g['mapped']:,}|"
                   f"{g['highestCell']}|{g['highestCount']:,}|{g['highestCount']/mapped:.2%}|")
    doc.extend([
        "",
        f"默认最高格 {first['highestCell']} 的来源行政区计数为 {first['boroughCounts']}。"
        "用相同观测逐日追问，可将六日柱高核还到各日。",
        "",
        "|创建日|该格记录|", "|---|---:|",
        *[f"|{d}|{n:,}|" for d, n in first["dailyCounts"].items()],
        "",
        "该格前五项原始类别为 " + "、".join(f"{k} {v:,} 件" for k, v in first["topTypes"].items()) + "。"
        "在同一批记录上仅改变格边或原点，最高格的位置和件数随之改变。对不同网格比较时需同时核对面积和格界；"
        "这些结果描述登记集中度，不能从单个高柱推导其所在建筑的状况。",
        "",
        "## 地理缺失的类别差异",
        "",
        "|示例类别|总件数|未入格|未入格比例|", "|---|---:|---:|---:|",
        *[f"|{k}|{v['total']:,}|{v['missing']:,}|{v['missing']/v['total']:.2%}|"
          for k, v in case["coverageExamples"].items()],
        "",
        "点位缺失与业务类别相伴。筛选类别时应对照已定位与全部记录；地图空白既可能来自没有登记，也可能来自已有登记缺少坐标。",
        "",
        "## 布朗克斯小时核查",
        ""
    ])
    reg = case["boroughAlerts"]
    r = reg["strongest"]
    doc.append(f"在五个有名行政区合计 {reg['eligible']} 个可评分区×小时中，{reg['candidates']} 个达到 |分数|≥3。"
               f"绝对分数最大的候选为 {r['borough']} {r['date']} {r['hour']} 时。实际 {r['actual']} 件；"
               f"此前各个同小时（从早到晚）为 {r['history']} 件，中位数 {r['baseline']}、MAD {r['mad']}，"
               f"分数 {r['score']:+.3f}。计算基于来源行政区标签，涵盖有区名但缺坐标的工单。"
               "因该下降出现在六日窗口末日深夜，需核对该区该小时的全量计数与镜像抽取机制；目前的官方核验仅覆盖另一全市小时。")
    return "\n".join(doc) + "\n"


def publish(path, content):
    with NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        temp.write(content.encode("utf8"))
    staging = Path(temp.name)
    try:
        staging.replace(path)
    finally:
        staging.unlink(missing_ok=True)


def main():
    payload = (ROOT / "data/processed/records.json").read_bytes()
    records = json.loads(payload)
    digest = hashlib.sha256(payload).hexdigest()
    positions = aligned_locations(records)
    memberships = grid_membership(positions, CELL_KM)
    keys = sorted({key for key in memberships if key is not None})
    lookup = {key: i for i, key in enumerate(keys)}
    cells = [{"id": cell_id(key), "x": (key[0] + 0.5) * CELL_KM,
              "y": (key[1] + 0.5) * CELL_KM} for key in keys]
    row_cell = [lookup.get(key, -1) for key in memberships]
    index = dict(version=1, recordsSha256=digest, cellKm=CELL_KM, cells=cells, rowCell=row_cell)
    grids = [grid_summary(memberships, records, CELL_KM, 0)]
    for width, offset in [(2, 1), (4, 0)]:
        grids.append(grid_summary(grid_membership(positions, width, offset), records, width, offset))
    coverage = {}
    for t in ("Street Condition", "Highway Condition", "Illegal Parking"):
        values = [idx for idx, r in zip(row_cell, records, strict=True) if r["type"] == t]
        coverage[t] = dict(total=len(values), missing=values.count(-1))
    unknown = [idx for idx, r in zip(row_cell, records, strict=True) if r["borough"] == "UNSPECIFIED"]
    case = dict(records=len(records), recordsSha256=digest, mapped=len(records) - row_cell.count(-1),
                knownBorough=len(records) - len(unknown), unknownBorough=len(unknown),
                unknownBoroughMapped=sum(i >= 0 for i in unknown), coverageExamples=coverage,
                grids=grids, boroughAlerts=borough_evidence(records))
    if any(g["mapped"] != case["mapped"] for g in grids):
        raise ValueError("Inconsistent location counts across grid designs")
    report = format_report(case)
    publish(ROOT / "data/processed/spatial_index.json", json.dumps(index, separators=(",", ":")))
    publish(ROOT / "docs/spatial_case.json", json.dumps(case, ensure_ascii=False, indent=2) + "\n")
    publish(ROOT / "docs/spatial_audit.md", report)
    print(f"Matched {len(records):,} rows, mapped {case['mapped']:,}, created {len(cells)} populated cells.")


if __name__ == "__main__":
    main()
