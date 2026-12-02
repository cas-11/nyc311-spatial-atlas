"""Render manuscript diagrams and the grid-sensitivity comparison from frozen evidence."""
import json
from pathlib import Path

import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch
from matplotlib.ticker import PercentFormatter

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "figures"
INK = "#163C46"
TEAL = "#277567"
SOFT = "#EAF3EF"
LINE = "#A5B7B2"

plt.rcParams.update({
    "font.family": "Microsoft YaHei",
    "pdf.fonttype": 42,
    "axes.unicode_minus": False,
    "axes.spines.top": False,
    "axes.spines.right": False,
})


def save_diagram(fig, filename):
    fig.savefig(OUTPUT / filename, bbox_inches="tight", pad_inches=0.03)
    plt.close(fig)


def card(ax, x, y, width, height, title, detail, *,
         background="#F6F8F7", border=LINE):
    ax.add_patch(FancyBboxPatch(
        (x, y), width, height, boxstyle="round,pad=0.025", edgecolor=border,
        facecolor=background, lw=0.85,
    ))
    ax.text(x + .18, y + height - .29, title, color=INK, weight="bold", size=12, va="center")
    ax.text(x + .18, y + height - .54, detail, color="#344E54", size=10,
            va="top", linespacing=1.25)


def arrow(ax, start, end, *, dashed=False):
    ax.annotate("", end, start, arrowprops={
        "arrowstyle": "->", "color": TEAL, "lw": 1.25,
        "linestyle": "--" if dashed else "-",
        "shrinkA": 0, "shrinkB": 0,
    })


def architecture():
    fig, ax = plt.subplots(figsize=(9.4, 4.75))
    fig.subplots_adjust(left=0, right=1, top=1, bottom=0)
    ax.set(xlim=(0, 15), ylim=(0, 7.15))
    ax.axis("off")
    rows = [
        ("离线预处理", "Python", [
            ("六日镜像 CSV", "校验字节、按唯一键去重\n筛选窗口及生成特征"),
            ("官方年度及时点汇总", "保存日计数与核查时点\n建立同星期历史参照"),
            ("官方边界与建筑几何", "投影、岸线简化\n屋顶高度单位换算"),
        ]),
        ("本地静态数据", "文件与空间索引", [
            ("六列明细与格索引", "工单与 2 km 格逐行对齐\n保留未定位标记"),
            ("年度及官方核查", "逐日总量、基线与阈值\n同小时复算证据"),
            ("独立地理参照", "五区轮廓与街区建筑\n屋顶离地高度"),
        ]),
        ("浏览器端计算", "原生 JavaScript", [
            ("切片与规则解析", "日期、区、类别取交集\n提问转为限定操作"),
            ("确定性统计", "计数、分位数、偏离分数\n按当前数据范围计算"),
            ("空间聚合与投影", "重算各格件数与排行\nCanvas 深度排序与拾取"),
        ]),
    ]
    for i, (layer, unit, contents) in enumerate(rows):
        y = 5.78 - 1.54 * i
        card(ax, .15, y, 2.10, 1.15, layer, unit, background=SOFT)
        for j, (title, description) in enumerate(contents):
            card(ax, 2.50 + j * 4.15, y, 3.95, 1.15, title, description)
        arrow(ax, (1.20, y - .08), (1.20, y - .33))

    card(ax, .15, 1.16, 2.10, 1.15, "交互视图", "用户显式切换", background=SOFT)
    card(ax, 2.50, 1.16, 5.65, 1.15, "二维统计观察台",
         "联动图表、证据面板与受限中文问数")
    card(ax, 9.16, 1.16, 5.59, 1.15, "Canvas 三维空间沙盘",
         "地图、排行与明细联动，另有独立建筑层")
    ax.annotate("", (9.05, 1.75), (8.25, 1.75),
                arrowprops={"arrowstyle": "<->", "color": TEAL, "lw": 1.25})
    ax.text(8.64, .61, "两端通过导航传递日期、行政区和类别",
            va="center", ha="center", size=11, color=INK)
    save_diagram(fig, "architecture.pdf")


def workflow():
    fig, ax = plt.subplots(figsize=(9.35, 4.65))
    fig.subplots_adjust(left=0, right=1, top=1, bottom=0)
    ax.set(xlim=(0, 15), ylim=(0, 7.4))
    ax.axis("off")
    card(ax, .14, 5.98, 3.32, 1.10, "看｜限定观察范围",
         "核对来源和分母，选日期、\n行政区、类别", background=SOFT)
    card(ax, 3.96, 5.98, 5.65, 1.10, "问｜解析中文问题",
         "词法识别与模板匹配\n拦截类别、日期的显式冲突", background=SOFT)
    card(ax, 10.77, 5.98, 4.08, 1.10, "提示调整问法",
         "已识别冲突、服务不可用\n或没有通过校验的条件", background="#F8F1E9", border="#BD9A79")
    arrow(ax, (3.50, 6.53), (3.91, 6.53))
    arrow(ax, (9.67, 6.53), (10.70, 6.53))
    ax.text(10.19, 6.77, "未通过", ha="center", size=9, color=TEAL)

    card(ax, 10.77, 3.95, 4.08, 1.43, "可选的大模型解析接口",
         "仅在未匹配模板且启用时使用\n候选 JSON 经操作、字段及取值\n白名单校验")
    arrow(ax, (9.65, 6.15), (10.72, 5.18), dashed=True)
    arrow(ax, (12.81, 5.45), (12.81, 5.94), dashed=True)
    card(ax, 3.96, 3.95, 5.65, 1.20, "计算｜采用同一套本地统计",
         "按已识别条件取记录交集，再计算\n计数、时长分布或历史偏离")
    arrow(ax, (6.78, 5.93), (6.78, 5.22))
    ax.text(6.98, 5.55, "模板命中", va="center", size=10, color=TEAL)
    arrow(ax, (10.71, 4.52), (9.67, 4.52), dashed=True)
    ax.text(10.19, 4.77, "通过", ha="center", size=9, color=TEAL)

    card(ax, 3.96, 2.20, 10.89, 1.13, "辨｜对照图表及证据",
         "答案列出来源、覆盖日期、实际条件与命中数，读者也可带共同筛选切换视图。",
         background=SOFT)
    arrow(ax, (6.78, 3.89), (6.78, 3.39))
    card(ax, 3.96, .46, 10.89, 1.13, "行｜依据建议发起人工复查",
         "查看定位缺口与划格差异，按官方同口径核对异常后再调整复查优先级。",
         background=SOFT)
    arrow(ax, (6.78, 2.13), (6.78, 1.66))
    save_diagram(fig, "workflow.pdf")


def grid_comparison():
    evidence = json.loads((ROOT / "docs/spatial_case.json").read_text(encoding="utf8"))
    grids = evidence["grids"]
    mapped = evidence["mapped"]
    if any(grid["mapped"] != mapped for grid in grids):
        raise ValueError("Each grid must describe the same observations.")
    fig, ax = plt.subplots(figsize=(9, 2.6), layout="constrained")
    labels = []
    for i, grid in enumerate(grids):
        fraction = grid["highestCount"] / mapped
        color = TEAL if i == 0 else "#65878A"
        labels.append(f'{grid["cellKm"]} km 格  /  东、北各偏移 {grid["offsetEastNorthKm"]} km')
        ax.barh(i, fraction, height=0.44, color=color)
        ax.text(fraction + 0.001, i, f'{fraction:.2%} · {grid["highestCount"]:,} 件',
                va="center", fontsize=10, color=INK)
        ax.text(0.084, i, f'{grid["populatedCells"]} 格', va="center", ha="right", color=INK)
    ax.set(yticks=range(len(grids)), yticklabels=labels, xlim=(0, 0.088),
           xlabel="最高格件数占全部可定位工单的比例")
    ax.set_xticks([0, .02, .04, .06, .08])
    ax.xaxis.set_major_formatter(PercentFormatter(1, decimals=0))
    ax.set_title("同一组工单的三种分格结果", loc="left", color=INK, fontsize=14, weight="bold", pad=11)
    ax.text(0.084, -0.47, "有登记格数", ha="right", va="bottom", fontsize=9, color=INK)
    ax.invert_yaxis()
    ax.spines["left"].set_visible(False)
    ax.tick_params(axis="y", length=0, pad=9)
    ax.grid(axis="x", color="#718B8D", alpha=0.18)
    ax.set_axisbelow(True)
    fig.savefig(OUTPUT / "spatial-sensitivity.pdf", bbox_inches="tight")
    plt.close(fig)


if __name__ == "__main__":
    architecture()
    workflow()
    grid_comparison()
