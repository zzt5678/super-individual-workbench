CREATE TABLE members (
  phone TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  joined TEXT NOT NULL
);
CREATE TABLE points (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL REFERENCES members(phone),
  change INTEGER NOT NULL,
  reason TEXT NOT NULL DEFAULT ''
);
CREATE INDEX points_phone ON points(phone);
