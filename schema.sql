CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  secret TEXT NOT NULL,
  item TEXT NOT NULL,
  kind TEXT NOT NULL,
  amount INTEGER NOT NULL,
  status TEXT NOT NULL,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  name TEXT,
  email TEXT,
  ip TEXT,
  tx TEXT,
  chain TEXT,
  token TEXT,
  paid INTEGER,
  license TEXT,
  until INTEGER,
  downloads INTEGER DEFAULT 0,
  revoked INTEGER DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tx ON orders(tx, chain) WHERE tx IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_license ON orders(license);
CREATE INDEX IF NOT EXISTS idx_ip ON orders(ip, created);
