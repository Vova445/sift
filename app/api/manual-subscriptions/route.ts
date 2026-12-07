import { env } from 'cloudflare:workers';
import { currentUser } from '../../../lib/auth';

type Cycle = 'weekly' | 'monthly' | 'quarterly' | 'yearly';
type Status = 'active' | 'paused' | 'cancelled';
type ManualSubscription = {
  id: string;
  client_id: string;
  name: string;
  amount: number;
  currency: string;
  cycle: Cycle;
  next_date: string;
  status: Status;
  reminder_enabled: number;
  created_at: string;
  updated_at: string;
  version: number;
};

async function owner(req: Request) {
  const user = await currentUser(req);
  return user ? { user } : { response: Response.json({ error: 'Увійдіть в акаунт, щоб синхронізувати підписки.' }, { status: 401 }) };
}

async function listFor(userId: string) {
  const rows = await env.DB.prepare(`SELECT id,client_id,name,amount,currency,cycle,next_date,status,reminder_enabled,created_at,updated_at,version
    FROM manual_subscriptions WHERE user_id=? ORDER BY next_date,created_at`).bind(userId).all<ManualSubscription>();
  return rows.results || [];
}

function parseItem(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  const name = typeof item.name === 'string' ? item.name.trim() : '';
  const amount = Number(item.amount);
  const currency = typeof item.currency === 'string' ? item.currency.toUpperCase() : '';
  const cycle = item.cycle;
  const nextDate = item.nextDate;
  const status = item.status;
  const clientId = item.clientId;
  const validCycles = ['weekly', 'monthly', 'quarterly', 'yearly'];
  const validStatuses = ['active', 'paused', 'cancelled'];
  if (!name || name.length > 120 || !Number.isFinite(amount) || amount <= 0 || amount > 10000000) return null;
  if (!/^[A-Z]{3}$/.test(currency) || !validCycles.includes(String(cycle)) || !validStatuses.includes(String(status))) return null;
  if (typeof nextDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) return null;
  const parsedDate = new Date(`${nextDate}T00:00:00.000Z`);
  if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== nextDate) return null;
  if (typeof clientId !== 'string' || clientId.length < 1 || clientId.length > 120) return null;
  return { clientId, name, amount, currency, cycle: cycle as Cycle, nextDate, status: status as Status, reminderEnabled: item.reminderEnabled === true };
}

function csvCell(value: unknown) {
  const raw = String(value ?? '');
  const text = /^[\s]*[=+@\-]/.test(raw) ? `'${raw}` : raw;
  return `"${text.replace(/"/g, '""')}"`;
}

export async function GET(req: Request) {
  const auth = await owner(req);
  if ('response' in auth) return auth.response;
  try {
    const items = await listFor(auth.user.id);
    const format = new URL(req.url).searchParams.get('format');
    if (format === 'csv') {
      const rows = [['id', 'name', 'amount', 'currency', 'cycle', 'next_date', 'status', 'reminder_enabled', 'updated_at']];
      for (const item of items) rows.push([item.id, item.name, item.amount, item.currency, item.cycle, item.next_date, item.status, item.reminder_enabled ? 1 : 0, item.updated_at]);
      return new Response(rows.map(row => row.map(csvCell).join(',')).join('\r\n'), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="sift-subscriptions.csv"', 'Cache-Control': 'private, no-store' } });
    }
    if (format === 'json') return new Response(JSON.stringify({ exportedAt: new Date().toISOString(), items }, null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="sift-subscriptions.json"', 'Cache-Control': 'private, no-store' } });
    if (format) return Response.json({ error: 'Оберіть формат JSON або CSV.' }, { status: 400 });
    return Response.json({ items }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return Response.json({ error: 'Не вдалося завантажити підписки.' }, { status: 500 });
  }
}

/** Idempotent by (account, clientId); the most recently committed edit wins. */
export async function POST(req: Request) {
  const auth = await owner(req);
  if ('response' in auth) return auth.response;
  let body: unknown;
  try { body = await req.json(); }
  catch { return Response.json({ error: 'Некоректний запит.' }, { status: 400 }); }
  const item = parseItem(body && typeof body === 'object' && !Array.isArray(body) ? (body as { item?: unknown }).item : undefined);
  if (!item) return Response.json({ error: 'Перевірте поля підписки.' }, { status: 400 });
  const now = new Date().toISOString();
  try {
    await env.DB.prepare(`INSERT INTO manual_subscriptions
      (id,user_id,client_id,name,amount,currency,cycle,next_date,status,reminder_enabled,created_at,updated_at,version)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1)
      ON CONFLICT(user_id,client_id) DO UPDATE SET
      name=excluded.name,amount=excluded.amount,currency=excluded.currency,cycle=excluded.cycle,
      next_date=excluded.next_date,status=excluded.status,reminder_enabled=excluded.reminder_enabled,
      updated_at=excluded.updated_at,version=manual_subscriptions.version+1`)
      .bind(crypto.randomUUID(), auth.user.id, item.clientId, item.name, item.amount, item.currency, item.cycle, item.nextDate, item.status, item.reminderEnabled ? 1 : 0, now, now).run();
    const saved = await env.DB.prepare(`SELECT id,client_id,name,amount,currency,cycle,next_date,status,reminder_enabled,created_at,updated_at,version FROM manual_subscriptions WHERE user_id=? AND client_id=?`).bind(auth.user.id, item.clientId).first<ManualSubscription>();
    return Response.json({ item: saved }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return Response.json({ error: 'Не вдалося зберегти підписку.' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  return POST(req);
}

export async function DELETE(req: Request) {
  const auth = await owner(req);
  if ('response' in auth) return auth.response;
  let body: unknown;
  try { body = await req.json(); }
  catch { return Response.json({ error: 'Некоректний запит.' }, { status: 400 }); }
  const input = body && typeof body === 'object' && !Array.isArray(body) ? body as { all?: unknown; clientIds?: unknown } : {};
  if (input.all === true) {
    await env.DB.prepare(`DELETE FROM manual_subscriptions WHERE user_id=?`).bind(auth.user.id).run();
    return Response.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } });
  }
  if (!Array.isArray(input.clientIds) || input.clientIds.length < 1 || input.clientIds.length > 200 || input.clientIds.some(id => typeof id !== 'string' || id.length > 120)) {
    return Response.json({ error: 'Оберіть записи для видалення.' }, { status: 400 });
  }
  const statements = [...new Set(input.clientIds as string[])].map(clientId => env.DB.prepare(`DELETE FROM manual_subscriptions WHERE user_id=? AND client_id=?`).bind(auth.user.id, clientId));
  await env.DB.batch(statements);
  return Response.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } });
}
