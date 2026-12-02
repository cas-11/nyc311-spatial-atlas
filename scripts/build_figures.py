"""Rebuild static case figures and their numerical evidence from the demo snapshot."""
from collections import Counter, defaultdict
import csv
from datetime import date, timedelta
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.ticker import FuncFormatter, PercentFormatter
import numpy as np
from clean_data import parse_time
from download_data import RAW, verify

ROOT = Path(__file__).resolve().parents[1]
BORO = {"BRONX":"布朗克斯", "BROOKLYN":"布鲁克林", "MANHATTAN":"曼哈顿",
        "QUEENS":"皇后区", "STATEN ISLAND":"斯塔滕岛"}
COLORS = ["#146B73", "#4778A1", "#A35823", "#785C88", "#65784D", "#A0AAB2"]
EDA_FIELDS = {
    "Closed Date": "结束日期",
    "Latitude": "纬度",
    "Longitude": "经度",
    "Complaint Type": "诉求类别",
    "Status": "工单状态",
}


def save(fig, name):
    directory = ROOT / "figures"
    directory.mkdir(exist_ok=True)
    for ext in ("png", "pdf"):
        fig.savefig(directory / f"{name}.{ext}", dpi=230, bbox_inches="tight", facecolor="white")
    plt.close(fig)


def window_missing(first, last, expected_counts):
    """Count empty CSV fields after the same key and date checks as preprocessing."""
    verify(RAW.read_bytes())
    seen = set()
    days = Counter()
    missing = Counter()
    with RAW.open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            key = row["Unique Key"].strip()
            if not key or key in seen:
                continue
            seen.add(key)
            created = parse_time(row["Created Date"])
            if created is None or not first <= created.date() <= last:
                continue
            days[created.date()] += 1
            for field in EDA_FIELDS:
                missing[field] += not row[field].strip()
    if days != expected_counts:
        raise ValueError("EDA source dates/counts do not match the processed snapshot.")
    return missing


def eda_figure(types, boroughs, days):
    total = days.total()
    first, last = min(days), max(days)
    missing = window_missing(first, last, days)
    top = sorted(types.items(), key=lambda item: (-item[1], item[0]))[:15]
    head = sum(count for _, count in top)
    areas = sorted(BORO, key=lambda key: -boroughs[key])
    areas.append("UNSPECIFIED")

    fig = plt.figure(figsize=(9.55, 6.3), layout="constrained")
    layout = fig.add_gridspec(2, 2, width_ratios=(1.13, 1), height_ratios=(.92, 1.08))
    category = fig.add_subplot(layout[:, 0])
    field = fig.add_subplot(layout[0, 1])
    area = fig.add_subplot(layout[1, 1])
    number = FuncFormatter(lambda value, position: f"{value:,.0f}")
    ink = "#183942"

    category.set_title("A  诉求类别频数", loc="left", weight="bold")
    category.set_xlabel(
        f"登记量（件）\n前 15 类 {head:,} 件，其余 {len(types) - len(top)} 类 {total - head:,} 件"
    )
    category.barh(range(len(top)), [count for _, count in top], color=COLORS[0], height=.60)
    category.set_yticks(range(len(top)), [label for label, _ in top], fontsize=10.5)
    category.set_xlim(0, max(count for _, count in top) * 1.21)
    category.xaxis.set_major_formatter(number)
    for i, (_, count) in enumerate(top):
        category.annotate(f"{count:,}", (count, i), xytext=(4, 0), textcoords="offset points",
                          va="center", color=ink, fontsize=10)

    field.set_title("B  原始字段缺失率", loc="left", weight="bold")
    field.set_xlabel("空字段占六日全部登记的比例")
    field.set_yticks(range(len(EDA_FIELDS)), list(EDA_FIELDS.values()))
    field.set_xlim(0, max(missing.values()) / total * 1.49)
    field.xaxis.set_major_formatter(PercentFormatter(1, decimals=0))
    for i, key in enumerate(EDA_FIELDS):
        rate = missing[key] / total
        field.barh(i, rate, color=COLORS[2], height=.56)
        field.annotate(f"{rate:.2%}（{missing[key]:,}）", (rate, i), xytext=(4, 0),
                       textcoords="offset points", va="center", color=ink, fontsize=10)

    area.set_title("C  行政区登记规模", loc="left", weight="bold")
    area.set_xlabel("登记量（件）")
    area.set_yticks(range(len(areas)), [BORO.get(key, "未指定") for key in areas])
    area.set_xlim(0, max(boroughs.values()) * 1.25)
    area.xaxis.set_major_formatter(number)
    for i, key in enumerate(areas):
        count = boroughs[key]
        area.barh(i, count, color=COLORS[1] if key in BORO else COLORS[5], height=.56)
        area.annotate(f"{count:,}", (count, i), xytext=(4, 0), textcoords="offset points",
                      va="center", color=ink, fontsize=10)

    for axis in (category, field, area):
        axis.invert_yaxis()
        axis.tick_params(axis="y", length=0)
        axis.grid(axis="x", alpha=.18)
        axis.set_axisbelow(True)
    fig.suptitle(f"{first:%Y-%m-%d} 至 {last:%m-%d}　镜像窗口 {total:,} 件",
                 fontsize=14, weight="bold", color=ink)
    save(fig, "eda")
    print(f"EDA n={total}; categories={len(types)}; top15={head}; "
          f"tail={total - head}; raw missing={dict(missing)}; boroughs={dict(boroughs)}")


def run():
    rows = json.loads((ROOT / "data/processed/records.json").read_text(encoding="utf-8-sig"))
    plt.rcParams.update({"font.family":"sans-serif", "font.sans-serif":["Microsoft YaHei","Noto Sans CJK SC","SimHei","DejaVu Sans"],
                         "axes.unicode_minus":False, "axes.spines.top":False, "axes.spines.right":False,
                         "axes.edgecolor":"#83949C", "axes.labelcolor":"#183942", "font.size":10,
                         "legend.frameon":False, "pdf.fonttype":42})
    days = Counter(date.fromisoformat(r["date"]) for r in rows)
    types = Counter(r["type"] for r in rows)
    cell = Counter((r["borough"].upper(),r["type"]) for r in rows)
    boro = Counter(r["borough"].upper() for r in rows)
    eda_figure(types, boro, days)
    values = defaultdict(list)
    durations = defaultdict(list)
    for r in rows:
        if r["closed"] and r["hours"] is not None and r["hours"] >= 0:
            durations[r["type"]].append(r["hours"])
            values[(r["borough"].upper(), r["type"])].append(r["hours"])
    first, last = min(days), max(days)
    dates = [first + timedelta(i) for i in range((last-first).days+1)]
    counts = [days.get(d, np.nan) for d in dates]
    fig, (ax, hourly) = plt.subplots(1,2,figsize=(9.5,3.35), layout="constrained")
    ax.plot(dates, counts, color=COLORS[0], lw=1.6, marker="o", ms=3,label="明细快照")
    official = json.loads((ROOT/"data/supplemental/official_daily_2025.json").read_text(encoding="utf8"))
    by_day = {r["day"][:10]:int(r["n"]) for r in official["rows"]}
    comparator = [by_day[d.isoformat()] for d in dates]
    ax.plot(dates, comparator, color=COLORS[1],ls="--",marker="s",ms=3,label="官方全市计数")
    peak = max(days, key=days.get)
    ax.scatter([peak],[days[peak]],color=COLORS[2],zorder=4)
    ax.set(ylabel="请求量（件）",xlabel="请求创建日期（当地时间）",ylim=(0,max(comparator)*1.12))
    ax.set_title("同窗逐日对照",loc="left")
    ax.legend(fontsize=8,loc="lower right")
    ax.grid(axis="y",alpha=.18)
    import matplotlib.dates as mdates
    ax.xaxis.set_major_formatter(mdates.DateFormatter("%m-%d"))
    hours_by_day = Counter((r["date"],r["hour"]) for r in rows)
    profiles = {}
    for weekend, label, color, shape in [(False,"周一至周五",COLORS[0],"o"),(True,"周末",COLORS[2],"s")]:
        group = [d for d in sorted(days) if (d.weekday()>=5)==weekend]
        if group:
            profile = [sum(hours_by_day[str(d),h] for d in group)/len(group) for h in range(24)]
            hourly.plot(range(24),profile,lw=1.35,marker=shape,ms=2.5,color=color,label=f"{label}（{len(group)} 天）")
            profiles[label] = dict(days=len(group),counts=profile)
    hourly.set(title="各小时平均请求量",xticks=[0,4,8,12,16,20,23],xlabel="创建小时（当地时间）",ylabel="件 / 观测日",ylim=(0,None))
    hourly.grid(axis="y",alpha=.18)
    hourly.legend(fontsize=8)
    save(fig,"time")
    top = [t for t,n in types.most_common(5)]
    areas = [b for b in BORO if boro[b]]
    fig, ax = plt.subplots(figsize=(9,4),layout="constrained")
    base = np.zeros(len(areas))
    for i, t in enumerate([*top,None]):
        heights = np.array([100*cell[b,t]/boro[b] if t else 100*(boro[b]-sum(cell[b,k] for k in top))/boro[b] for b in areas])
        ax.barh(range(len(areas)),heights,left=base,color=COLORS[i],label=t or "其他类别",height=.57)
        base += heights
    ax.set(yticks=range(len(areas)),yticklabels=[BORO[b] for b in areas],xlim=(0,100),xlabel="占该行政区全部样本的比例（%）")
    ax.invert_yaxis()
    ax.legend(loc="upper center",bbox_to_anchor=(.5,-.24),ncol=3,fontsize=8)
    ax.set_title("五区诉求构成  ·  按全样本频数选择前五类",loc="left")
    save(fig,"structure")
    eligible = [k for k,n in types.most_common() if len(durations[k])>=10][:5]
    # Test whether merging all labels containing "Noise" would conceal heterogeneity.
    if "Noise" not in eligible and len(durations["Noise"]) >= 10:
        eligible.append("Noise")
    fig, ax = plt.subplots(figsize=(9,3.8),layout="constrained")
    quant = {}
    for i,k in enumerate(eligible):
        q = np.percentile(durations[k],[25,50,75,90])
        quant[k] = dict(n=len(durations[k]),q25=q[0],median=q[1],q75=q[2],p90=q[3])
        ax.plot([q[0],q[3]],[i,i],lw=1,color="#547783")
        ax.plot([q[0],q[2]],[i,i],lw=6,color=COLORS[0],solid_capstyle="butt")
        ax.plot(q[1],i,marker="o",mfc="white",mec="#144D53")
        ax.plot(q[3],i,marker="|",color="#172F37")
    ax.set(yticks=range(len(eligible)),yticklabels=[f"{k}  (n={len(durations[k]):,})" for k in eligible],
           xlabel="结案耗时（小时，0 至 1 小时线性，此后为对数刻度）")
    ax.set_xscale("symlog",linthresh=1)
    ticks = [v for v in (0,.5,1,2,4,8,16,32,64,128,256) if v < max(s["p90"] for s in quant.values())*1.1]
    ax.set_xticks(ticks,labels=[str(v) for v in ticks])
    ax.set_xlim(left=0)
    ax.invert_yaxis()
    ax.grid(axis="x",alpha=.2)
    ax.set_title("已结案有效记录  ·  粗线为四分位区间，圆点为中位数，右端为 P90",loc="left",fontsize=11)
    save(fig,"duration")
    common = [t for t,_ in types.most_common() if all(len(values[b,t])>=20 for b in areas)][:6]
    total = sum(len(values[b,t]) for b in areas for t in common)
    weights = {t:sum(len(values[b,t]) for b in areas)/total for t in common}
    comparison = {}
    for b in areas:
        if not common:
            break
        local = [v for t in common for v in values[b,t]]
        comparison[b] = dict(n=len(local),crude=np.mean(np.array(local)<=24),
                             standardized=sum(weights[t]*np.mean(np.array(values[b,t])<=24) for t in common))
    bounds = {}
    for t in eligible:
        known = durations[t]
        in24 = sum(h <= 24 for h in known)
        missing = types[t] - len(known)
        bounds[t] = dict(total=types[t],valid=len(known),within24=in24,unknown=missing,
                         observed=in24/len(known),lower=in24/types[t],upper=(in24+missing)/types[t])
    result = {"records":len(rows),"start":str(first),"end":str(last),"observed_days":len(days),"bounds":bounds,
              "peak":[str(peak),days[peak]],"category_count":len(types),"categories":types.most_common(10),
              "borough":dict(boro),"hourly":profiles,"top_shares":{b:{t:cell[b,t]/boro[b] for t in top} for b in areas},
              "duration_quantiles":quant,"standard_weights":weights,"within24":comparison}
    (ROOT/"docs/cases.json").write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf-8")
    report = ["# 案例复算表","所有数值均由展示记录重新计算。没有记录的日子在时间图中断开。已剔除原始快照首尾日期。","",
              f"- 记录数 {len(rows):,}，共 {len(days)} 个观测日，范围 {first} 至 {last}。",
              f"- 图 time 的最高观测日是 {peak}，共 {days[peak]:,} 件。峰值和异常候选分别计算。",
              f"- 图 structure 的分母是各行政区内的记录，未指定区不参与五区对比。类别总数 {len(types)}。",
              "- 图 duration 从请求量最大的类别中选择至少有十项有效时长的五类，并加入原始标签 Noise，检验按噪声宽泛合并的解释风险。采用线性插值经验分位数。","",
              "|类别|有效数|Q1（h）|中位数（h）|Q3（h）|P90（h）|","|---|---:|---:|---:|---:|---:|"]
    for k,v in quant.items():
        report.append(f"|{k}|{v['n']:,}|{v['q25']:.2f}|{v['median']:.2f}|{v['q75']:.2f}|{v['p90']:.2f}|")
    report.extend(["","## 类别构成敏感性","选取五区各有至少20个有效耗时、按全样本请求量排序的至多六类。共同权重为这些类别在五区有效耗时中的合并占比。粗比例与加权比例均限制在相同入选类别。指标为有效结案记录中耗时不超过24小时的比例。未知行政区、未结案记录不入分母。","",
                   "入选类别权重："+"，".join(f"{k} {v:.2%}" for k,v in weights.items()),"",
                   "|区|有效数|本区构成|统一构成|变化（百分点）|","|---|---:|---:|---:|---:|"])
    for b,v in comparison.items():
        report.append(f"|{BORO[b]}|{v['n']}|{v['crude']:.2%}|{v['standardized']:.2%}|{100*(v['standardized']-v['crude']):+.2f}|")
    report.append("\n这是对构成差异的描述性敏感性分析。即使统一类别权重，区内复杂度、渠道和快照时点仍可能不同。")
    report.extend(["","## 未观测结案时长带来的识别范围",
                   "目标量为入选类别所有已创建请求中最终在24小时内结案的比例。对当前没有有效耗时的记录，分别按全未达成和全达成计算保守下界与上界。此情景范围并非抽样置信区间。若补充精确冻结时间与逐单跟踪信息，还能进一步收窄。","",
                   "|类别|总量|已知24小时内|未知|仅有效时长中比例|保守下界|保守上界|","|---|---:|---:|---:|---:|---:|---:|"])
    for k,v in bounds.items():
        report.append(f"|{k}|{v['total']}|{v['within24']}|{v['unknown']}|{v['observed']:.2%}|{v['lower']:.2%}|{v['upper']:.2%}|")
    (ROOT/"docs/cases.md").write_text("\n".join(report)+"\n",encoding="utf-8")


if __name__ == "__main__":
    run()
