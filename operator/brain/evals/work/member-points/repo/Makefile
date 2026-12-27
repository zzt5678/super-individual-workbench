DB = data/points.sqlite3

db:
	sqlite3 $(DB) < db/schema.sql

import:
	python3 tools/import_csv.py $(DB) data/members.csv data/points.csv

run:
	python3 app.py --db $(DB) --port {{PORT}}

.PHONY: db import run
