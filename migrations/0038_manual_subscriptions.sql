CREATE TABLE IF NOT EXISTS manual_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL,
  name TEXT NOT NULL,
  amount REAL NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  cycle TEXT NOT NULL CHECK (cycle IN ('weekly', 'monthly', 'quarterly', 'yearly')),
  next_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'paused', 'cancelled')),
  reminder_enabled INTEGER NOT NULL DEFAULT 0 CHECK (reminder_enabled IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  UNIQUE (user_id, client_id)
);

CREATE INDEX IF NOT EXISTS idx_manual_subscriptions_user_updated
  ON manual_subscriptions(user_id, updated_at DESC);

CREATE TRIGGER IF NOT EXISTS delete_manual_subscriptions_with_user
BEFORE DELETE ON users
BEGIN
  DELETE FROM manual_subscriptions WHERE user_id = OLD.id;
END;
