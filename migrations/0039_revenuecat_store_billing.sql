ALTER TABLE subscriptions ADD COLUMN provider TEXT NOT NULL DEFAULT 'wayforpay';
ALTER TABLE subscriptions ADD COLUMN store_product_id TEXT;
ALTER TABLE subscriptions ADD COLUMN store_customer_id TEXT;
ALTER TABLE subscriptions ADD COLUMN store_auto_renew INTEGER;
ALTER TABLE subscriptions ADD COLUMN store_name TEXT;

CREATE INDEX IF NOT EXISTS idx_subscriptions_store_customer
  ON subscriptions(provider, store_customer_id, status, expires_at);

CREATE TABLE IF NOT EXISTS revenuecat_webhook_events (
  event_id TEXT PRIMARY KEY,
  received_at TEXT NOT NULL
);
