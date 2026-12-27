# stockwatch

Tells a small shop what is about to run out.

    python3 -m stockwatch --port {{PORT}}

Open http://127.0.0.1:{{PORT}}/ . Machine readable: `/api/low`.

Reads `data/stock.csv` (exported from Excel). Python 3.8+, standard library only.
