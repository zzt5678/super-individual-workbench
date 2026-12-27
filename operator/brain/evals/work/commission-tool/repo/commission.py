import argparse
import csv
import json
import sys
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

CENT = Decimal("0.01")


def commission(sales, rates):
    total, floor = Decimal(0), Decimal(0)
    for step in rates:
        top = Decimal(step["upto"]) if step["upto"] is not None else sales
        part = min(sales, top) - floor
        if part <= 0:
            break
        total += part * Decimal(str(step["rate"]))
        floor = top
    return total.quantize(CENT, ROUND_HALF_UP)


def main():
    p = argparse.ArgumentParser(prog="commission.py")
    p.add_argument("orders")
    p.add_argument("--month", default="")
    p.add_argument("--columns", default="date,staff,amount,status")
    p.add_argument("--void", default="void")
    p.add_argument("--out", default="result.csv")
    a = p.parse_args()
    date, staff, amount, status = [c.strip() for c in a.columns.split(",")]
    rates = json.loads((Path(__file__).resolve().parent / "rates.json").read_text())
    sales, used, skipped = {}, 0, 0
    with open(a.orders, newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        absent = [c for c in (date, staff, amount, status) if c not in (reader.fieldnames or [])]
        if absent:
            sys.exit("error: no column named %s. The file has: %s. See --columns" % (", ".join(absent), ", ".join(reader.fieldnames or [])))
        for row in reader:
            if row[status].strip() == a.void or not row[date].startswith(a.month):
                skipped += 1
                continue
            name = row[staff].strip()
            sales[name] = sales.get(name, Decimal(0)) + Decimal(row[amount].replace(",", ""))
            used += 1
    with open(a.out, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["staff", "sales", "commission"])
        for name in sorted(sales, key=lambda n: -sales[n]):
            w.writerow([name, sales[name].quantize(CENT), commission(sales[name], rates)])
    print("%d orders counted, %d left out, written to %s" % (used, skipped, a.out))


if __name__ == "__main__":
    main()
