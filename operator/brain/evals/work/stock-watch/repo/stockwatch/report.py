import csv


def parse_count(text: str) -> int | None:
    text = text.strip().replace(",", "")
    return int(text) if text else None


def load(path: str) -> list[dict]:
    with open(path, newline="", encoding="utf-8") as f:
        items = []
        for row in csv.DictReader(f):
            items.append(
                {
                    "sku": row["sku"],
                    "name": row["name"],
                    "count": parse_count(row["count"]),
                    "minimum": parse_count(row["minimum"]) or 0,
                }
            )
        return items


def low(items: list[dict]) -> list[dict]:
    """Everything below its minimum, the biggest gap first. Never counted means nobody knows: not in this list."""
    found = [i for i in items if i["count"] is not None and i["count"] < i["minimum"]]
    return sorted(found, key=lambda i: i["count"] - i["minimum"])
