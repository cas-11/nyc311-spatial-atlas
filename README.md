# 纽约市 311 服务诉求的三维时空可视分析

课程项目的可运行源码。应用从 2025 年 8 月 21–26 日的历史登记记录构建 2 km 统计网格，将六日空间分布、逐日变化、类别与分区小时候选放在同一个可交互界面中。Python 提供本机服务，原生 JavaScript 使用 Canvas 投影三维几何。

![六日诉求空间图集](screenshots/atlas-city.png)

## 从公开数据运行

环境：Python 3.12 和 Git。首次准备需联网取回约 32 MB 的固定 CSV。如果已经下载该文件，可将它放到 `data/raw/mirror.csv`，脚本会先核验固定 Git blob。首次构建后可全程离线演示。

```sh
git clone https://github.com/cas-11/nyc311-spatial-atlas.git
cd nyc311-spatial-atlas
python scripts/download_data.py
python scripts/clean_data.py
python scripts/build_spatial.py
python scripts/build_geography.py
python app.py
```

打开 [空间图集](http://127.0.0.1:8311/app/) 或 [统计观察台](http://127.0.0.1:8311/app/index.html)。程序只监听本机。可用 `--port 8312` 更改端口。

## 可以核对的三个结果

- 六日共 50,975 件，50,080 件可定位，895 件缺坐标。点击排行第一的网格 `8:0` 后，六日总量为 1,164 件，其中 8 月 22 日有 219 件。切换 2D 与 3D 可比较同一个格。
- 选择 Highway Condition，筛选总量为 44 件，可定位为 0 件。坐标缺失具有类别差异。[空间核算](docs/spatial_audit.md)
- 恢复全部筛选后查询分区异常，首位是布朗克斯 8 月 26 日 23 时，39 件对历史中位数 131 件。该候选有待同范围的官方复核。

切换至 Flatiron 建筑参照时，右栏显示 101 栋建筑的屋顶离地高度分布。可点选建筑或按 DOITT 编号查看属性。返回统计层后，系统恢复原日期、类别、选格和视角。建筑层与 311 工单切片分别计数。

![曼哈顿 Flatiron 街区的真实屋顶高度参照](screenshots/atlas-buildings.png)

## 数据与复现

[历史 CSV 镜像](https://github.com/madelineswallows/NYC-311-Data-Cleaning) 的固定对象为 `321511dc53f609037c7bbde2eb5f66ca4147a60f`。清洗与空间构建在本机完成，浏览器仅读取展示字段和粗粒度格索引。[311 官方目录](https://data.cityofnewyork.us/d/erm2-nwe9) · [字段字典](docs/data_dictionary.md)

纽约市 DCP 行政区岸线和 OTI 建筑轮廓来自纽约市开放数据。归档中保留了区域边界与 Flatiron 小窗口的地理响应，以及用于核查 311 全市计数的官方聚合结果。建筑视角只表达屋顶距地高度，历史工单不与单栋建筑关联。[地理请求及 SHA-256](data/supplemental/geography/sources.json) · [建筑字段定义](https://github.com/CityOfNewYork/nyc-geo-metadata/blob/main/Metadata/Metadata_BuildingFootprints.md)

## 统计观察台与中文问数

总览展示六日记录，年度参照展示 2025 年全市官方逐日计数，共 3,655,042 件。异常诊断中，8 月 24 日 19 时的样本分数为 7.954，官方同口径复算为 2.642。问数页面显示结果的统计口径、实际覆盖和命中量。用“2025年哪些地区的噪声投诉数量较多？”可以核对 15,924 件泛噪声记录的分区图。用“Noise - Residential噪声各区诉求量”可以核对 6,553 件精确类别记录。

默认以本地规则解析和计算。若要使用可选的大模型解析，在本机运行 `python app.py --ai` 并按提示设置自己的服务凭据。可通过服务端环境变量 `PARATERA_API_KEY` 提供凭据，通过 `PARATERA_MODEL` 选择可用模型。未匹配本地模板的问题可由模型提出候选查询条件。服务端校验允许的操作与条件，由浏览器使用本地数据进行统计。启用模型解析时，问句、当前筛选和类别等元数据会发送到配置的服务。明确冲突的问句会直接提示修正。

- [观察台操作手册](docs/interface.md)
- [六日 EDA](figures/eda.pdf) · [分层架构](figures/architecture.pdf) · [智能辅助分析流程](figures/workflow.pdf)
- [年度日表复算](docs/annual_summary.md) · [浏览器验收记录及计时](review/browser_acceptance.json)

## 测试与制图

完成数据准备后，在项目根目录执行以下命令。

```sh
python scripts/validate_data.py
python scripts/verify_results.py
node --test tests/ui_metrics.cjs
```

观察台和三维沙盘的浏览器测试使用 Node.js 22+、Playwright 1.62.1 和本机 Chrome。通过 `npm install --no-save --no-package-lock playwright@1.62.1` 安装运行依赖，可用 `CHROME_PATH` 指定 Chrome 程序位置。两个脚本会启动本地服务并更新截图。模型用例使用模拟响应。

```sh
node tests/ui_browser.cjs
node tests/atlas_browser.cjs
```

制图依赖见 `requirements.txt`。安装后可复算年度基线、生成 EDA 和分析图，并重建架构和流程图。图表使用微软雅黑。

```sh
python -m pip install -r requirements.txt
python scripts/analyze_year.py
python scripts/build_figures.py
python scripts/build_paper_diagrams.py
```
