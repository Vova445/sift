import { hasRevenueCatWebhook, recordRevenueCatWebhook, revenueCatWebhookAuthorized, syncRevenueCatWebhookUsers } from '../../../../lib/revenuecat';

type RevenueCatEvent = {
  id?: unknown;
  type?: unknown;
  app_user_id?: unknown;
  original_app_user_id?: unknown;
  aliases?: unknown;
  transferred_from?: unknown;
  transferred_to?: unknown;
  entitlement_ids?: unknown;
};

export async function POST(request: Request) {
  if (!revenueCatWebhookAuthorized(request)) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  let body: { event?: RevenueCatEvent };
  try { body = await request.json() as { event?: RevenueCatEvent }; }
  catch { return Response.json({ error: 'Invalid event payload' }, { status: 400 }); }
  const event = body.event;
  if (!event || typeof event.id !== 'string' || typeof event.type !== 'string') return Response.json({ error: 'Invalid event payload' }, { status: 400 });
  const entitlementIds = Array.isArray(event.entitlement_ids) ? event.entitlement_ids : [];
  const isTransfer = event.type === 'TRANSFER';
  if (!isTransfer && !entitlementIds.includes('sift_pro')) return Response.json({ ok: true, ignored: true }, { headers: { 'Cache-Control': 'no-store' } });
  try {
    if (await hasRevenueCatWebhook(event.id)) return Response.json({ ok: true, duplicate: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ error: 'Temporary webhook processing failure' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  const userIds = [event.app_user_id, event.original_app_user_id, ...(Array.isArray(event.aliases) ? event.aliases : []), ...(Array.isArray(event.transferred_from) ? event.transferred_from : []), ...(Array.isArray(event.transferred_to) ? event.transferred_to : [])];
  try {
    await syncRevenueCatWebhookUsers(userIds);
    await recordRevenueCatWebhook(event.id);
    return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[revenuecat:webhook] failed', event.type, error instanceof Error ? error.message : 'unknown error');
    return Response.json({ error: 'Temporary webhook processing failure' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
