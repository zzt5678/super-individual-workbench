# price-board

Shows today's price list on a screen in your shop. The list is a plain CSV file you can edit in Excel.

## Quick start

    python3 server.py -p {{PORT}} --data prices.csv

Then open http://localhost:{{PORT}}/ on the screen.

The same list is served as JSON at `/api/prices`.

## Requirements

Python 3.8+, no packages to install.
