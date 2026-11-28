"""Independent SQL reconciliation of dashboard evidence, plus local HTTP smoke checks."""
from contextlib import closing
import hashlib
import json
import math
from pathlib import Path
import sqlite3
import sys
import threading
from urllib.error import HTTPError
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app import DashboardHandler, ThreadingHTTPServer, partial


def check():
    results = []
    def test(name, success):
        if not success:
            raise AssertionError(name)
        results.append(name)
    payload = (ROOT/"data/processed/records.json").read_bytes()
    rows = json.loads(payload)
    audit = json.loads((ROOT/"data/processed/audit.json").read_text(encoding="utf8"))
    cases = json.loads((ROOT/"docs/cases.json").read_text(encoding="utf8"))
    test("原始快照字节与审计报告 SHA-256 一致", hashlib.sha256((ROOT/"data/raw/mirror.csv").read_bytes()).hexdigest()==audit["sha256"])
    test("展示数据仅包含约定的六个字段", all(set(r)=={"date","hour","type","borough","hours","closed"} for r in rows))
    test("无负耗时，非结案记录均无有效耗时",all(r["hours"] is None or (r["closed"] and math.isfinite(r["hours"]) and r["hours"]>=0) for r in rows))
    with closing(sqlite3.connect(":memory:")) as db:
        db.execute("create table tickets(day, hour, type, borough, duration, closed)")
        db.executemany("insert into tickets values (:date,:hour,:type,:borough,:hours,:closed)",rows)
        n,closed,valid=db.execute("select count(*),sum(closed),count(duration) from tickets").fetchone()
        test("SQL 全表计数与 EDA、图表样本一致",(n,closed,valid)==(cases["records"],audit["audit"]["closed_retained"],audit["audit"]["valid_hours"]))
        test("分行政区件数与静态证据逐区相等",dict(db.execute("select upper(borough),count(*) from tickets group by upper(borough)"))==cases["borough"])
        for t,v in cases["bounds"].items():
            expect=db.execute("select count(*),count(duration),sum(duration<=24) from tickets where type=?",(t,)).fetchone()
            test(t+" 的总量、有效量、24小时内结案量与 SQL 相等",expect==(v["total"],v["valid"],v["within24"]))
    with ThreadingHTTPServer(("127.0.0.1",0),partial(DashboardHandler,directory=ROOT)) as http:
        thread=threading.Thread(target=http.serve_forever,daemon=True)
        thread.start()
        base=f"http://127.0.0.1:{http.server_port}"
        try:
            for path in ("/","/app/","/app/style.css","/app/app.js","/app/metrics.js","/app/scope.json","/docs/data_dictionary.md"):
                with urlopen(base+path,timeout=10) as resp:
                    test("本地 HTTP "+path,resp.status==200 and len(resp.read())>0)
            with urlopen(base+"/data/processed/records.json",timeout=10) as resp:
                test("HTTP 实际返回的记录与论文绘图输入逐字节相同",resp.read()==payload)
            try:
                urlopen(base+"/data/raw/mirror.csv")
            except HTTPError as err:
                test("展示服务不提供带地址的源文件",err.code==404)
            else:
                raise AssertionError("Raw file exposed")
        finally:
            http.shutdown()
    report = ["# 独立验算与本地服务检查","",f"实测 Python {sys.version.split()[0]}、SQLite {sqlite3.sqlite_version}。共 {len(results)} 项通过。",
              f"展示记录 SHA-256：`{hashlib.sha256(payload).hexdigest()}`。",""]+["- 通过 · "+name for name in results]
    (ROOT/"docs/integration_check.md").write_text("\n".join(report)+"\n",encoding="utf8")
    print(f"PASS: {len(results)} checks")


if __name__=="__main__":
    check()
