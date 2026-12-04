import { env } from 'cloudflare:workers';
import { addCalendarMonth, wayForPayDate } from '../../../../../lib/subscription-lifecycle';
import { canonicalAppUrl, merchantDomainMatches } from '../../../../../lib/billing-security.js';
import { getPaymentOrder, planDetails, purchaseSignature, setPaymentStatus, wayForPayConfig } from '../../../../../lib/wayforpay';

function escapeHtml(value: unknown) {
  return String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}

function page(message: string, status: number) {
  return new Response(`<!doctype html><html lang="uk"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Оплата B4Bill</title><body style="margin:0;background:#f7f8f4;color:#172014;font:16px system-ui;display:grid;min-height:100vh;place-items:center"><main style="max-width:420px;padding:28px;border:1px solid #e4e9df;border-radius:22px;background:#fff"><b style="font-size:20px">Оплата B4Bill</b><p style="line-height:1.6;color:#697365">${escapeHtml(message)}</p></main></body></html>`, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store, max-age=0', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; form-action https://secure.wayforpay.com; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'" },
  });
}

/**
 * Native apps cannot submit the signed WayForPay form themselves. The random
 * order reference acts as a short-lived bearer and this page posts the same
 * server-reconstructed form from a browser so provider wallet buttons work.
 */
export async function GET(req: Request) {
  const reference = new URL(req.url).searchParams.get('reference') || '';
  if (!/^sift_[a-f\d]{32}$/.test(reference)) return page('Посилання на платіж некоректне. Поверніться в застосунок і створіть новий платіж.', 400);
  try {
    const order = await getPaymentOrder(reference);
    if (!order || order.status !== 'pending') return page('Це платіжне посилання вже використане або недоступне. Поверніться в застосунок і перевірте статус оплати.', 404);
    if (Date.parse(order.expires_at) <= Date.now()) {
      await setPaymentStatus(order, 'expired');
      return page('Термін посилання минув. Поверніться в застосунок і створіть новий платіж.', 410);
    }
    const config = wayForPayConfig();
    const appUrl = canonicalAppUrl(config.appBaseUrl, config.mode === 'sandbox');
    if (!appUrl || !config.merchantAccount || !config.secret || !merchantDomainMatches(config.domain, appUrl)) return page('Оплата тимчасово недоступна. Спробуйте пізніше або зверніться до підтримки B4Bill.', 503);

    const details = planDetails(order.plan);
    const discount = Boolean(order.reward_id);
    const amount = order.amount_uah;
    const amountUsd = discount ? (Number(details.usd) / 2).toFixed(2) : details.usd;
    const orderDate = Math.floor(Date.now() / 1000);
    const productName = [discount ? 'B4Bill Pro — знижка 50% на перший платіж' : details.label];
    const fields = {
      merchantAccount: config.merchantAccount,
      merchantDomainName: config.domain,
      orderReference: reference,
      orderDate,
      amount,
      currency: 'UAH',
      productName,
      productCount: [1],
      productPrice: [amount],
    };
    const paymentFields: Record<string, unknown> = {
      ...fields,
      merchantAuthType: 'SimpleSignature',
      merchantTransactionSecureType: 'AUTO',
      merchantSignature: purchaseSignature(fields),
      paymentSystems: 'card;googlePay;applePay',
      apiVersion: 1,
      language: 'EN',
      returnUrl: `${appUrl.origin}/?payment=${encodeURIComponent(reference)}&plan=${order.plan}#pricing`,
      serviceUrl: `${appUrl.origin}/api/billing/wayforpay/callback`,
      orderTimeout: 3600,
      alternativeAmount: amountUsd,
      alternativeCurrency: 'USD',
      clientAccountId: order.user_id,
      ...(order.plan === 'pro' ? { regularMode: 'monthly', regularBehavior: 'preset', regularAmount: details.uah, dateNext: wayForPayDate(addCalendarMonth(new Date())), regularOn: 1 } : {}),
    };
    const inputs = Object.entries(paymentFields).flatMap(([key, value]) => {
      const values = Array.isArray(value) ? value : [value];
      return values.map(item => `<input type="hidden" name="${escapeHtml(Array.isArray(value) ? `${key}[]` : key)}" value="${escapeHtml(item)}">`);
    }).join('');
    const html = `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Захищена оплата B4Bill</title></head><body style="margin:0;background:#f7f8f4;color:#172014;font:16px system-ui;display:grid;min-height:100vh;place-items:center"><main style="max-width:420px;padding:28px;border:1px solid #e4e9df;border-radius:22px;background:#fff"><b style="font-size:20px">Переходимо до захищеної оплати</b><p style="line-height:1.6;color:#697365">WayForPay покаже доступні способи оплати, зокрема Apple Pay або Google Pay, якщо вони доступні на пристрої та для магазину.</p><form id="payment" method="post" action="https://secure.wayforpay.com/pay">${inputs}<button type="submit" style="width:100%;min-height:48px;border:0;border-radius:12px;background:#b9f353;color:#172014;font-weight:800">Продовжити до WayForPay</button></form><noscript><p>Натисніть кнопку, щоб перейти до WayForPay.</p></noscript></main><script>document.getElementById('payment').submit()</script></body></html>`;
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store, max-age=0', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; form-action https://secure.wayforpay.com; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'" } });
  } catch {
    console.error('[wayforpay:mobile-continue] failed to prepare browser payment');
    return page('Не вдалося підготувати платіж. Поверніться в застосунок і спробуйте ще раз.', 503);
  }
}
