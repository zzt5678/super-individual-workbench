import csv
import sqlite3
import sys

db, members, points = sys.argv[1:]
con = sqlite3.connect(db)
with con:
    with open(members, newline="", encoding="utf-8") as f:
        rows = [(r["phone"], r["name"], r["joined"]) for r in csv.DictReader(f)]
    con.executemany("INSERT OR REPLACE INTO members VALUES (?, ?, ?)", rows)
    with open(points, newline="", encoding="utf-8") as f:
        changes = [(r["phone"], int(r["change"]), r["reason"]) for r in csv.DictReader(f)]
    con.executemany("INSERT INTO points (phone, change, reason) VALUES (?, ?, ?)", changes)
print("导入会员 %d 位，积分记录 %d 笔" % (len(rows), len(changes)))
