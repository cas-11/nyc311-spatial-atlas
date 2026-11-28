"""Reconcile the short sample with a separately versioned official total."""
from collections import Counter
import json
from pathlib import Path
from datetime import date, timedelta

ROOT = Path(__file__).resolve().parents[1]
if __name__ == "__main__":
    raw=json.loads((ROOT/"data/supplemental/official_daily_2025.json").read_text("utf8"))
    counts={r["day"][:10]:int(r["n"]) for r in raw["rows"]}
    records=json.loads((ROOT/"data/processed/records.json").read_text("utf8"))
    sample=Counter(r["date"] for r in records)
    denominator=sum(counts[d] for d in sample)
    lines=["# 官方全量年度背景与快照对照", "",
           f"年度按创建日分组共 {len(counts)} 日，合计 {sum(counts.values()):,} 件，官方提取 UTC 时间 {raw['retrieved']}。详见 data/supplemental/official_daily_2025.json 的查询、响应摘要与返回结果。",
           f"六日快照合计 {len(records):,} 件，官方同窗现行表 {denominator:,} 件，两者行数比为 {len(records)/denominator:.2%}。这是跨版本计数比。由于没有逐键连接，不能当作同一冻结总体上的严格纳入概率。",
           "", "|创建日|快照|官方|计数比|","|---|---:|---:|---:|"]
    lines += [f"|{d}|{sample[d]:,}|{counts[d]:,}|{sample[d]/counts[d]:.2%}|" for d in sorted(sample)]
    lines += ["",f"快照窗口内最高日为 {max(sample,key=sample.get)}；现行官方数据在相同六日内最高日为 {max(sample,key=counts.get)}。不同入选机制、后补录与数据修订均需要核实，无法仅凭两组汇总分辨。禁止以统一倍率放大类别、区域、小时或耗时统计。"]
    supplemental=ROOT/"data/supplemental"
    if (supplemental/"key_check.json").exists():
        checks=json.loads((supplemental/"key_check.json").read_text("utf8"))["results"]
        matched=sum(not row["changed"] for row in checks)
        lines += ["","## 主键抽查","",
                  f"按各日数值最小的唯一键各选一条，对照官方现行状态。共抽核 {len(checks)} 条；主键、创建时间、问题、行政区、状态及关闭时间全部相符的有 {matched} 条。定向抽核可以发现映射错误，不能据此保证其余行一致。"]
    if (supplemental/"peak_check.json").exists():
        peak=json.loads((supplemental/"peak_check.json").read_text("utf8"))
        lines += ["","## 样本最强预警的全量对照","",
                  f"8 月 21—24 日 19 时，官方全量分别为 {', '.join(r['n'] for r in peak['rows'])} 件；最后一天历史基线 {peak['baseline']} 件，MAD {peak['mad']} 件。同样尺度规则产生分数 {peak['official_score']:.3f}。快照分数 {peak['snapshot_score']:.3f}。两者增量方向一致，但官方组未达到 3 的复核阈值。异常标签对样本与数据修订敏感；建议核对纳入条件，仅在证据补充后考虑行动。该检验针对已选出的极值，不能用作异常模型的无偏准确率评估。"]
    (ROOT/"docs/population_check.md").write_text("\n".join(lines)+"\n",encoding="utf8")
