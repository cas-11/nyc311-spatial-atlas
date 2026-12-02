"""Seasonally matched, backward-only screening of the 2025 official daily aggregate."""
from collections import defaultdict
from datetime import date, timedelta
import json
from pathlib import Path
from statistics import median
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.dates import MonthLocator, DateFormatter

ROOT = Path(__file__).resolve().parents[1]


def analyze(days):
    alerts = []
    for day, count in sorted(days.items()):
        reference = [days.get(day-timedelta(weeks=w)) for w in range(1,9)]
        if None in reference:
            continue
        baseline = median(reference)
        mad = median(abs(p-baseline) for p in reference)
        scale = max(1, 1.4826*mad, baseline**0.5)
        alerts.append(dict(day=str(day),count=count,prior=reference,baseline=baseline,mad=mad,
                           delta=count-baseline,score=(count-baseline)/scale))
    return sorted(alerts,key=lambda x:-abs(x["score"]))


def main():
    src=json.loads((ROOT/"data/supplemental/official_daily_2025.json").read_text(encoding="utf8"))
    days={date.fromisoformat(r["day"][:10]):int(r["n"]) for r in src["rows"]}
    assert len(days)==365 and max(days)-min(days)==timedelta(days=364)
    alerts=analyze(days)
    months=defaultdict(list)
    for d,n in sorted(days.items()):
        months[d.strftime("%Y-%m")].append(n)
    stats={m:dict(total=sum(ns),days=len(ns),mean=sum(ns)/len(ns)) for m,ns in months.items()}
    result=dict(n=sum(days.values()),months=stats,eligible=len(alerts),max_day=str(max(days,key=days.get)),
                min_day=str(min(days,key=days.get)),sensitivity={str(k):sum(abs(a["score"])>=k for a in alerts) for k in (2.5,3,3.5,4)},
                review=[a for a in alerts if abs(a["score"])>=3])
    (ROOT/"docs/annual_summary.json").write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf8")
    plt.rcParams.update({"font.sans-serif":["Microsoft YaHei","Noto Sans CJK SC","DejaVu Sans"],"axes.unicode_minus":False,"axes.spines.right":False,"axes.spines.top":False,"pdf.fonttype":42})
    fig,(a,b)=plt.subplots(2,1,figsize=(9,4.7),sharex=True,layout="constrained",height_ratios=[2,1])
    ds=sorted(days)
    a.plot(ds,[days[d] for d in ds],color="#669999",lw=.85,label="每日计数")
    trend=sorted(alerts,key=lambda x:x["day"])
    a.plot([date.fromisoformat(x["day"]) for x in trend],[x["baseline"] for x in trend],color="#243F58",lw=1,label="过去八个同星期几的中位数")
    a.set(ylabel="请求量（件）",title="2025 年纽约市 311 全市登记量与同星期基准")
    a.legend(loc="upper left",fontsize=8,ncol=2,frameon=False)
    b.axhline(0,color="#526875",lw=.6)
    for level in (-3,3):
        b.axhline(level,color="#6E7579",lw=.75,ls="--")
    for x in trend:
        s=x["score"]
        b.plot(date.fromisoformat(x["day"]),s,marker="^" if s>=3 else "v" if s<=-3 else ".",color="#A64F27" if s>=3 else "#2C6487" if s<=-3 else "#758889",ms=4 if abs(s)>=3 else 2)
    b.set(ylabel="标准化偏离",xlabel="创建月份（2025 年）")
    b.xaxis.set_major_locator(MonthLocator())
    b.xaxis.set_major_formatter(DateFormatter("%m"))
    a.set_xlim(min(ds),max(ds))
    for ext in ("png","pdf"):
        fig.savefig(ROOT/"figures"/f"annual.{ext}",dpi=230,bbox_inches="tight")
    plt.close(fig)
    top_score = alerts[0]
    top_delta = max(alerts, key=lambda alert: abs(alert["delta"]))
    report=["# 官方全年逐日计数与季节基准","",f"全年总计 {result['n']:,} 件。最高日 {result['max_day']}（{max(days.values()):,} 件），最低日 {result['min_day']}（{min(days.values()):,} 件）。",
            f"每个目标日仅用此前八个相同星期几；首56日留作历史。{len(alerts)} 日可评价，阈值敏感性为 {result['sensitivity']}。分母取 1、1.4826 × MAD 和基线平方根三者最大值。",
            (f"按标准化偏离分数的绝对值排序，{top_score['day']} 居首。实际 {top_score['count']:,} 件，"
             f"基线 {top_score['baseline']:,} 件，件数差 {top_score['delta']:+,.1f} 件，MAD {top_score['mad']:,}，"
             f"标准化偏离分数 {top_score['score']:+.2f}。八个参考值从近至远为 {top_score['prior']}。"),
            (f"按与基线的件数差绝对值排序，{top_delta['day']} 居首。实际 {top_delta['count']:,} 件，"
             f"基线 {top_delta['baseline']:,} 件，件数差 {top_delta['delta']:+,.1f} 件。"),"",
            "读图时上图保留实际件数，下面的上下三角标识达到正负阈值的候选日。节日、气候、登记机制与服务条件都可能造成偏离。日期重合无法识别原因。全年日表缺少类别或分区明细，不能把八月六日的区域结果推广到其他月份。","",
            "|月份|观测天数|全月请求量|日均请求量|","|---|---:|---:|---:|"]
    report += [f"|{m}|{v['days']}|{v['total']:,}|{v['mean']:,.1f}|" for m,v in stats.items()]
    (ROOT/"docs/annual_summary.md").write_text("\n".join(report)+"\n",encoding="utf8")


if __name__=="__main__":
    main()
