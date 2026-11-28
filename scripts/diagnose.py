"""Offline hourly robust baseline, short-window sensitivity, and evidence export."""
from collections import Counter
from datetime import date, timedelta
import json
from math import sqrt
from statistics import median, mean
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
def diagnose(rows):
    counts = Counter((r["date"],r["hour"]) for r in rows)
    by_type = Counter((r["date"],r["hour"],r["type"]) for r in rows)
    types = sorted({r["type"] for r in rows})
    days = sorted({r["date"] for r in rows})
    eligible = []
    for day in days:
        hist = [str(date.fromisoformat(day)-timedelta(days=i)) for i in range(1,8)]
        hist = [d for d in hist if d in days]
        if len(hist)<3:
            continue
        for hour in range(24):
            history = [counts[d,hour] for d in hist]
            base = median(history)
            if base<5:
                continue
            mad = median(abs(x-base) for x in history)
            scale = max(1,1.4826*mad,sqrt(base))
            observed = counts[day,hour]
            eligible.append(dict(day=day,hour=hour,n=observed,baseline=base,mad=mad,scale=scale,
                                 score=(observed-base)/scale,history=history,dates=hist))
    best = max(eligible,key=lambda r:abs(r["score"]))
    day,hour = best["day"],best["hour"]
    terms = []
    for t in types:
        actual = by_type[day,hour,t]
        avg = mean(by_type[d,hour,t] for d in best["dates"])
        terms.append(dict(type=t,n=actual,previous_mean=avg,difference=actual-avg))
    terms.sort(key=lambda x: x["difference"] if best["score"]<0 else -x["difference"])
    rates = {}
    for threshold in [2.5,3,3.5,4]:
        rates[str(threshold)] = sum(abs(r["score"])>=threshold for r in eligible)
    return dict(eligible=eligible,strongest=best,threshold_counts=rates,decomposition=terms)


if __name__ == "__main__":
    rows=json.loads((ROOT/"data/processed/records.json").read_text(encoding="utf8"))
    result=diagnose(rows)
    best=result["strongest"]
    target=ROOT/"data/processed/diagnosis.json"
    target.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf8")
    lines=["# 小时异常与敏感性", "",
           "全样本逐小时按过去最多七个同小时计数建立基线，前三日只供积累历史。用历史中位数定位，取 1、1.4826×MAD、基线平方根的最大值作为尺度。基线至少五件，至少三日历史。零计数在覆盖完整的小时内保留。",
           f"共有 {len(result['eligible'])} 个可评估小时。各阈值达标数量为 {result['threshold_counts']}。阈值是复核工作的启发式门槛，不代表误报概率。", "",
           f"绝对分数最高的时点为 {best['day']} {best['hour']:02}:00，观察 {best['n']}，历史计数 {best['history']}（日期从近到远），基线 {best['baseline']}，MAD {best['mad']}，分数 {best['score']:.3f}。", "",
           "为使类别差额能相加，采用相同历史日该小时的算术均值作为贡献分解参照。各类差额合计等于当期总数减历史总数均值，与异常检测的中位数差额可能不同。以下列出与异常方向相同且差额绝对值最大的三类。", "",
           "|问题|当期|历史均值|差额|","|---|---:|---:|---:|"]
    lines += [f"|{r['type']}|{r['n']}|{r['previous_mean']:.2f}|{r['difference']:+.2f}|" for r in result["decomposition"][:3]]
    lines += ["","日历仅含六天，无法分离星期和事件效应。建议检查相同时段类别结构、业务受理渠道与数据刷新情况，再让工作人员决定是否值得扩大窗口。","", "## 全部达到绝对分数 3 的小时","","|日期|小时|计数|基线|历史日数|分数|","|---|---:|---:|---:|---:|"]
    lines += [f"|{r['day']}|{r['hour']}|{r['n']}|{r['baseline']}|{len(r['dates'])}|{r['score']:+.2f}|" for r in result["eligible"] if abs(r["score"])>=3]
    (ROOT/"docs/anomaly_review.md").write_text("\n".join(lines)+"\n",encoding="utf8")
    print(best, result["threshold_counts"],result["decomposition"][:3])
