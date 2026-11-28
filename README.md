# 纽约市 311 服务诉求的三维时空可视分析

课程项目的可运行源码。应用从 2025 年 8 月 21–26 日的历史登记记录构建 2 km 统计网格，将六日空间分布、逐日变化、类别与分区小时候选放在同一个可交互界面中。Python 提供本机服务，原生 JavaScript 使用 Canvas 投影三维几何。

![六日诉求空间图集](screenshots/atlas-city.png)

## 从公开数据运行

环境：Python 3.12 和 curl。首次准备需联网取回约 32 MB 的固定 CSV。如果已经下载该文件，可将它放到 `data/raw/mirror.csv`，脚本会先核验固定 Git blob。首次构建后可全程离线演示。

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

![曼哈顿 Flatiron 街区的真实屋顶高度参照](screenshots/atlas-buildings.png)

## 数据与复现

[历史 CSV 镜像](https://github.com/madelineswallows/NYC-311-Data-Cleaning) 的固定对象为 `321511dc53f609037c7bbde2eb5f66ca4147a60f`。清洗与空间构建在本机完成，浏览器仅读取展示字段和粗粒度格索引。[311 官方目录](https://data.cityofnewyork.us/d/erm2-nwe9) · [字段字典](docs/data_dictionary.md)

纽约市 DCP 行政区岸线和 OTI 建筑轮廓来自纽约市开放数据。归档中保留了区域边界与 Flatiron 小窗口的地理响应，以及用于核查 311 全市计数的官方聚合结果。建筑视角只表达屋顶距地高度，历史工单不与单栋建筑关联。[地理请求及 SHA-256](data/supplemental/geography/sources.json) · [建筑字段定义](https://github.com/CityOfNewYork/nyc-geo-metadata/blob/main/Metadata/Metadata_BuildingFootprints.md)

## 测试

完成数据准备后，可运行 `python scripts/validate_data.py`、`python scripts/verify_results.py`。运行 `node --test tests/ui_metrics.cjs` 检查计算逻辑。真实浏览器测试需要 Node 22+ 和本机 Chrome，旧观察台使用 `node tests/ui_browser.cjs`，沙盘另需 Playwright 1.62.1，再执行 `node tests/atlas_browser.cjs`。统计制图的可选 Python 依赖见 requirements.txt，浏览器演示使用标准库。数据快照与官方后续版本会有差异。
