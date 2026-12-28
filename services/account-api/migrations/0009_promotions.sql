-- Self-service advertising for the CraftCode website and app.
-- Anyone can submit a promotion; an admin approves or rejects it from the admin panel.
CREATE TABLE IF NOT EXISTS promotions (
  id TEXT PRIMARY KEY,
  advertiser TEXT NOT NULL,
  email TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  url TEXT NOT NULL,
  placement TEXT NOT NULL DEFAULT 'both',
  plan TEXT NOT NULL DEFAULT 'basico',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER
);

CREATE INDEX IF NOT EXISTS promotions_status ON promotions(status, created_at DESC);
