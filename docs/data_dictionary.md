# 数据来源、版本与字段字典

每行是一个服务请求，主键标识一次建档。纽约市开放数据门户的 311 记录持续更新，结案日期和状态会随提取时间而变化。[官方目录](https://data.cityofnewyork.us/d/erm2-nwe9) · [官方 API 说明](https://dev.socrata.com/foundry/data.cityofnewyork.us/erm2-nwe9)

本机向该表发起匿名 SODA 行查询时，旧域名与新域名均返回 HTTP 403，其后使用标准库 urllib 的年度分组查询成功，获得 365 个官方全量日计数，详见 docs/population_check.md。年度汇总用于背景与对照，交互明细取自以下镜像。镜像维护者 madelineswallows 公布了从原表导出的原始 CSV。本研究使用该仓库 raw 目录下名为 311_Service_Requests_from_2010_to_Present_20250828.csv 的版本，未采用作者的清洗表。镜像选择窗口和导出方式的完整性无法从快照独立证明。Git blob 固定为 321511dc53f609037c7bbde2eb5f66ca4147a60f，字节数 31,858,400。脚本校验 Git 对象散列并计算 SHA-256，详细校验、字段清单、缺失与剔除计数见 data/processed/audit.json。[镜像说明](https://github.com/madelineswallows/NYC-311-Data-Cleaning) · [固定原始对象](https://api.github.com/repos/madelineswallows/NYC-311-Data-Cleaning/git/blobs/321511dc53f609037c7bbde2eb5f66ca4147a60f)

纽约市将 2010—2019 年拆为另一张历史表，2020 年以后的表沿用标识 erm2-nwe9。官方说明 Complaint Type、Descriptor 的显示名称分别改为 Problem、Problem Detail，后端 API 名称保持不变。此处采用 2025 年原始 CSV 的列名匹配导出文件。[官方变更说明](https://www.nyc.gov/opendata/news/all-news/311-Service-Requests-Updates)

|镜像字段|类型及用途|分析变量和处理|
|---|---|---|
|Unique Key|字符串，不透明请求标识|按原文件次序保留首次出现的记录，拒绝缺键。输出视图不带标识|
|Created Date|月/日/年、12小时制，含秒|解析为纽约本地民用时间；按 date 与整数 hour 聚合。无偏移，跨夏令时边界可能影响耗时|
|Closed Date|同上，可空|保留原表时间用于计算时差。未结案与缺时间不参与时长分布|
|Status|字符串，原表状态|去首尾空白并大写后等于 CLOSED 时 closed 为真；结案率分母为范围内全部工单|
|Complaint Type|字符串，业务问题分类|保留原始英文标签；空串改为 Unspecified。界面按 type 精确分组；同名前缀聚合需另行说明|
|Borough|字符串，行政区|去空白、统一大写，五区之外标成 UNSPECIFIED；不依地址推断|
|Latitude、Longitude|十进制度，可空|分别验证 40.45—40.95 与 −74.30—−73.65 的粗略包络；不能替代边界点面包含检验。不传入界面|
|hours|数值或 null，单位小时|状态结案、双方时间可解析且差值非负时，以总秒数除以 3600。真实零耗时保留。原表终点存在但状态未结案时不纳入|

导出视图每行仅含 date、hour、borough、type、hours、closed。原文件包含的精确地址与其他自由文本只用于留存可复算证据。对外分享时只提供去标识视图及代码。分析的日界为本地午夜；以创建日期选队列，状态和耗时取自固定镜像，不随筛选终点模拟历史状态。按数据的首尾创建日期整日剔除，避免将局部日期与完整日期并列。没有额外抽样、随机种子或重复加权。
