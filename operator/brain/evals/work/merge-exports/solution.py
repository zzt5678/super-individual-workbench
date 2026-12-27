import csv
import re
import sys
from decimal import Decimal

wechat, alipay, out = sys.argv[1:]
money = lambda t: Decimal(re.sub(r"[¥￥,\s]", "", t) or "0")
shop = lambda t: "老街店" if "老街店" in t else "河西店"
rows, seen, net = [], set(), {}

for r in csv.DictReader(open(wechat, encoding="utf-8-sig", newline="")):
    no = r["商户单号"]
    if not no or no in seen:
        continue
    seen.add(no)
    if r["交易状态"] == "支付成功":
        rows.append([r["交易时间"], "微信", no, shop(r["门店"]), money(r["收款金额"])])

lines = [l for l in open(alipay, encoding="gbk", newline="") if not l.startswith("#")]
paid = {}
for r in csv.DictReader(lines):
    if r["业务流水号"] in seen:
        continue
    seen.add(r["业务流水号"])
    amount = money(r["收入（+元）"]) + money(r["支出（-元）"])
    if r["商户订单号"] in paid:
        paid[r["商户订单号"]][4] += amount
    else:
        paid[r["商户订单号"]] = [r["入账时间"], "支付宝", r["商户订单号"], shop(r["店铺名称"]), amount]
rows += [r for r in paid.values() if r[4]]

for r in rows:
    net[r[3]] = net.get(r[3], 0) + r[4]
with open(out, "w", encoding="utf-8-sig", newline="") as f:
    w = csv.writer(f)
    w.writerow(["时间", "渠道", "单号", "门店", "实收"])
    w.writerows(rows)
for name in sorted(net):
    print(name, net[name])
print("合计", sum(net.values()))
