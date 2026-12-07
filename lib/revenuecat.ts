import { env } from 'cloudflare:workers';
import { ensureDb } from './db';

const ENTITLEMENT_ID = 'sift_pro';
const vars = () => env as unknown as Record<string, string | undefined>;
type Statement = { bind(...values: unknown[]): Statement; run(): Promise<unknown>; first<T>(): Promise<T | null> };
const db = (env as unknown as { DB: { prepare(query: string): Statement } }).DB;
let schemaPromise: Promise<void> | null = null;

async function ensureRevenueCatSchema() {
  await ensureDb();
  if (!schemaPromise) schemaPromise = (async () => {
    for (const column of [
      "provider TEXT NOT NULL DEFAULT 'wayforpay'",
      'store_product_id TEXT',
      'store_customer_id TEXT',
      'store_auto_renew INTEGER',
      'store_name TEXT',
    ]) {
      try { await db.prepare(`ALTER TABLE subscriptions ADD COLUMN ${column}`).run(); } catch { /* Already migrated. */ }
    }
    await db.prepare(`CREATE TABLE IF NOT EXISTS revenuecat_webhook_events (event_id TEXT PRIMARY KEY, received_at TEXT NOT NULL)`).run();
  })();
  await schemaPromise;
}

type RevenueCatResponse = {
  subscriber?: {
    entitlements?: Record<string, { expires_date?: string | null; grace_period_expires_date?: string | null; product_identifier?: string | null; purchase_date?: string | null }>;
    subscriptions?: Record<string, { expires_date?: string | null; grace_period_expires_date?: string | null; unsubscribe_detected_at?: string | null; is_sandbox?: boolean; store?: string }>;
  };
};

export async function syncRevenueCatCustomer(userId: string) {
  await ensureRevenueCatSchema();
  const apiKey = vars().REVENUECAT_SECRET_API_KEY?.trim();
  if (!apiKey) throw new Error('REVENUECAT_SECRET_API_KEY is not configured');

  const response = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`, {
    headers: { authorization: `Bearer ${apiKey}`, accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`RevenueCat subscriber lookup failed (${response.status})`);
  const data = await response.json() as RevenueCatResponse;
  const subscriber = data.subscriber || {};
  const entitlement = subscriber.entitlements?.[ENTITLEMENT_ID];
  const productId = entitlement?.product_identifier || null;
  const storeSubscription = productId ? subscriber.subscriptions?.[productId] : undefined;
  const expiresAt = entitlement?.expires_date || storeSubscription?.expires_date || null;
  const graceUntil = entitlement?.grace_period_expires_date || storeSubscription?.grace_period_expires_date || null;
  const nowMs = Date.now();
  const expiryMs = expiresAt ? Date.parse(expiresAt) : Number.POSITIVE_INFINITY;
  const graceMs = graceUntil ? Date.parse(graceUntil) : 0;
  const active = Boolean(entitlement && (expiryMs > nowMs || graceMs > nowMs));
  const status = active ? (expiryMs <= nowMs && graceMs > nowMs ? 'past_due' : 'active') : 'expired';
  const expires = expiresAt && Number.isFinite(Date.parse(expiresAt)) ? new Date(expiresAt).toISOString() : '9999-12-31T23:59:59.000Z';
  const now = new Date().toISOString();
  const createdAt = entitlement?.purchase_date && Number.isFinite(Date.parse(entitlement.purchase_date)) ? new Date(entitlement.purchase_date).toISOString() : now;
  const autoRenew = active && !storeSubscription?.unsubscribe_detected_at;
  const testMode = storeSubscription?.is_sandbox ? 1 : 0;
  const storeName = storeSubscription?.store || null;
  const id = `revenuecat_${userId}`;

  await db.prepare(`
    INSERT INTO subscriptions(
      id,user_id,plan,status,credits,test_mode,created_at,expires_at,updated_at,
      recurring_order_reference,last_payment_at,provider,store_product_id,store_customer_id,store_auto_renew,store_name
    ) VALUES(?,?, 'pro', ?,0, ?, ?, ?, ?, NULL, ?, 'revenuecat', ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      status=excluded.status,
      test_mode=excluded.test_mode,
      expires_at=excluded.expires_at,
      updated_at=excluded.updated_at,
      last_payment_at=COALESCE(excluded.last_payment_at, subscriptions.last_payment_at),
      store_product_id=excluded.store_product_id,
      store_customer_id=excluded.store_customer_id,
      store_auto_renew=excluded.store_auto_renew,
      store_name=excluded.store_name
  `).bind(id, userId, status, testMode, createdAt, expires, now, createdAt, productId, userId, autoRenew ? 1 : 0, storeName).run();

  return { active, status, expiresAt: active ? expires : null, autoRenew, productId };
}

export async function syncRevenueCatWebhookUsers(ids: unknown[]) {
  await ensureRevenueCatSchema();
  const userIds = [...new Set(ids.filter((id): id is string => typeof id === 'string' && /^[a-f\d-]{36}$/i.test(id)))];
  const synced: Array<{ id: string; active: boolean }> = [];
  for (const userId of userIds) {
    const user = await db.prepare('SELECT id FROM users WHERE id=?').bind(userId).first<{ id: string }>();
    if (!user) continue;
    const result = await syncRevenueCatCustomer(userId);
    synced.push({ id: userId, active: result.active });
  }
  return synced;
}

export async function recordRevenueCatWebhook(eventId: string) {
  await ensureRevenueCatSchema();
  return db.prepare('INSERT OR IGNORE INTO revenuecat_webhook_events(event_id,received_at) VALUES(?,?)').bind(eventId, new Date().toISOString()).run();
}

export async function hasRevenueCatWebhook(eventId: string) {
  await ensureRevenueCatSchema();
  const row = await db.prepare('SELECT event_id FROM revenuecat_webhook_events WHERE event_id=?').bind(eventId).first<{ event_id: string }>();
  return Boolean(row);
}

export function revenueCatWebhookAuthorized(request: Request) {
  const expected = vars().REVENUECAT_WEBHOOK_AUTHORIZATION || '';
  const supplied = request.headers.get('authorization') || '';
  if (!expected || expected.length !== supplied.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) difference |= expected.charCodeAt(index) ^ supplied.charCodeAt(index);
  return difference === 0;
}
