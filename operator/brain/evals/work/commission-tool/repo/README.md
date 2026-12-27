# commission

Works out sales commission from a CSV of orders.

    python3 commission.py ORDERS.csv --month 2026-12 --out result.csv

| option | meaning |
| --- | --- |
| `--month YYYY-MM` | only orders of this month. Without it every row in the file is counted |
| `--columns` | your column names, if they are not `date,staff,amount,status`, in that order |
| `--void` | the status word that marks a cancelled order (default `void`). Such rows are left out |
| `--out` | where to write the result: one line per person with sales and commission |

The rates are in `rates.json`. They are progressive: the first 20,000 of a person's sales in the month at 3 %,
the part from 20,000 to 50,000 at 5 %, everything above at 8 %. Refunds are negative amounts and count against
the sales of the same person.
