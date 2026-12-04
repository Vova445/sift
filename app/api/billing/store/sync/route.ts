import { currentUser } from '../../../../../lib/auth';
import { accessFor } from '../../../../../lib/db';
import { syncRevenueCatCustomer } from '../../../../../lib/revenuecat';
import { subscriptionFor } from '../../../../../lib/wayforpay';

export async function POST(req: Request) {
  const user = await currentUser(req);
  if (!user) return Response.json({ error: 'Увійдіть у B4Bill, щоб синхронізувати підписку.' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  try {
    const store = await syncRevenueCatCustomer(user.id);
    const [access, subscription] = await Promise.all([accessFor(user.id), subscriptionFor(user.id)]);
    return Response.json({ store, access, subscription }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[revenuecat:sync] failed', error instanceof Error ? error.message : 'unknown error');
    return Response.json({ error: 'Не вдалося синхронізувати підписку з App Store або Google Play. Спробуйте ще раз.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
