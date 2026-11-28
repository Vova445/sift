export type PaymentSource = 'bank' | 'email' | 'manual';
export type NormalizedPayment = { id: string; service: string; merchantKey: string; amount: number; currency: string; date: string; country: string | null; source: PaymentSource; sourceLabel: string; accountId?: string; internalTransfer: boolean };
export type Cadence = 'weekly' | 'monthly' | 'quarterly' | 'yearly';
export type RecurringCandidate = { id: string; merchantKey: string; service: string; country: string; currency: string; cadence: Cadence; payments: NormalizedPayment[]; intervals: number[]; medianAmount: number; confidence: 'medium' | 'high'; evidence: string; nextDate: string; priceChanged: boolean; matchedRecord: NormalizedPayment | null };
export type DuplicatePayment = { id: string; payments: NormalizedPayment[]; explanation: string };
const cadenceDays: Record<Cadence, number> = { weekly: 7, monthly: 30, quarterly: 91, yearly: 365 };
const cadenceLabels: Record<Cadence, string> = { weekly: 'тижневий', monthly: 'місячний', quarterly: 'квартальний', yearly: 'річний' };
const dayMs = 86_400_000;

export function normalizeMerchant(value: string) {
  return value.normalize('NFKC').toLocaleLowerCase().replace(/https?:\/\//g, '').replace(/\b(?:www|com|net|org)\b/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}
export function normalizeBankPayment(input: { id: string; merchant: string; amountMinor: number; currency: string; date: string; country: string; accountId: string; category?: string; direction?: string; internalTransfer?: boolean; sourceLabel: string }): PaymentNormalizationResult {
  const service = input.merchant.trim(), key = normalizeMerchant(service), date = new Date(input.date);
  const internalTransfer = input.internalTransfer === true || input.direction === 'transfer' || /\b(own account|internal transfer|transfer to my|між своїми рахунками|переказ між рахунками)\b/i.test(service);
  const digits = input.currency === 'JPY' || input.currency === 'KRW' ? 0 : 2;
  if (!service || !key || !Number.isFinite(input.amountMinor) || input.amountMinor <= 0 || Number.isNaN(date.valueOf())) return { ok: false };
  const localDate=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  return { ok: true, value: { id: input.id, service, merchantKey: key, amount: input.amountMinor / (10 ** digits), currency: input.currency.toUpperCase(), date: localDate, country: input.country.toUpperCase(), source: 'bank', sourceLabel: input.sourceLabel, accountId: input.accountId, internalTransfer } };
}
export type PaymentNormalizationResult = { ok: true; value: NormalizedPayment } | { ok: false };
export function normalizeEmailRecord(input: { id: string; service: string; amountMinor: number; currency: string; nextDate: string; sourceCount: number }): NormalizedPayment | null {
  const service = input.service.trim(), merchantKey = normalizeMerchant(service);
  if (!service || !merchantKey || !Number.isFinite(input.amountMinor) || input.amountMinor <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(input.nextDate)) return null;
  const digits = input.currency === 'JPY' || input.currency === 'KRW' ? 0 : 2;
  return { id: `email:${input.id}`, service, merchantKey, amount: input.amountMinor / (10 ** digits), currency: input.currency.toUpperCase(), date: input.nextDate, country: null, source: 'email', sourceLabel: `Пересланий лист · ${input.sourceCount} підтверджень`, internalTransfer: false };
}
export function normalizeManualRecord(input: { id: string; name: string; amount: number; currency: string; nextDate: string; country?: string }): NormalizedPayment | null {
  const service = input.name.trim(), merchantKey = normalizeMerchant(service);
  if (!service || !merchantKey || !Number.isFinite(input.amount) || input.amount <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(input.nextDate)) return null;
  return { id: `manual:${input.id}`, service, merchantKey, amount: input.amount, currency: input.currency.toUpperCase(), date: input.nextDate, country: input.country?.toUpperCase() || null, source: 'manual', sourceLabel: 'Запис вручну', internalTransfer: false };
}
function dateMs(value: string) { const [y, m, d] = value.split('-').map(Number); return Date.UTC(y, m - 1, d); }
function matchCadence(intervals: number[]): Cadence | null {
  if (!intervals.length) return null;
  const sorted = [...intervals].sort((a, b) => a - b), median = sorted[Math.floor(sorted.length / 2)]!;
  const options: Cadence[] = ['weekly', 'monthly', 'quarterly', 'yearly'];
  const best = options.map(cadence => ({ cadence, gap: Math.abs(median - cadenceDays[cadence]) })).sort((a, b) => a.gap - b.gap)[0]!;
  const tolerance: Record<Cadence, number> = { weekly: 2, monthly: 8, quarterly: 16, yearly: 35 };
  return best.gap <= tolerance[best.cadence] && intervals.every(days => Math.abs(days - cadenceDays[best.cadence]) <= tolerance[best.cadence]) ? best.cadence : null;
}
function paymentMatch(a: NormalizedPayment, b: NormalizedPayment) {
  if (a.currency !== b.currency) return false;
  const sameName = a.merchantKey === b.merchantKey || a.merchantKey.includes(b.merchantKey) || b.merchantKey.includes(a.merchantKey);
  return sameName && (!a.country || !b.country || a.country === b.country);
}
function median(values: number[]) { const s = [...values].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] || 0; }
export function detectRecurringPayments(records: NormalizedPayment[]) {
  const bank = records.filter(row => row.source === 'bank' && !row.internalTransfer), duplicates: DuplicatePayment[] = [];
  const duplicateGroups = new Map<string, NormalizedPayment[]>();
  for (const row of bank) { const key = `${row.country}|${row.currency}|${row.merchantKey}|${row.date}|${row.amount.toFixed(2)}`; duplicateGroups.set(key, [...(duplicateGroups.get(key) || []), row]); }
  for (const [key, payments] of duplicateGroups) if (payments.length > 1) duplicates.push({ id: `dup:${key}`, payments, explanation: `${payments.length} однакові операції сервісу в один день; перевірте, чи це дубль, а не окремі рахунки.` });
  const grouped = new Map<string, NormalizedPayment[]>();
  for (const row of bank) { const key = `${row.country}|${row.currency}|${row.merchantKey}`; grouped.set(key, [...(grouped.get(key) || []), row]); }
  const candidates: RecurringCandidate[] = [];
  for (const [key, all] of grouped) {
    const uniqueByDate = new Map<string, NormalizedPayment>();
    for (const row of all.sort((a, b) => a.date.localeCompare(b.date))) if (!uniqueByDate.has(row.date)) uniqueByDate.set(row.date, row);
    const payments = [...uniqueByDate.values()]; if (payments.length < 2) continue;
    const intervals = payments.slice(1).map((row, index) => Math.round((dateMs(row.date) - dateMs(payments[index]!.date)) / dayMs));
    const cadence = matchCadence(intervals); if (!cadence) continue;
    const amounts = payments.map(row => row.amount), medianAmount = median(amounts), min = Math.min(...amounts), max = Math.max(...amounts);
    const priceChanged = min > 0 && (max - min) / min >= 0.08;
    const current = payments[payments.length - 1]!, nextDate = new Date(dateMs(current.date) + cadenceDays[cadence] * dayMs).toISOString().slice(0, 10);
    const intervalsLabel = intervals.map(days => `${days} дн.`).join(', '), serviceLabel = payments[0]!.service;
    const evidence = `${payments.length} платежі ${serviceLabel} з інтервалами ${intervalsLabel}; валюта ${current.currency}, країна ${current.country || 'не вказана'}.`;
    const otherRecords = records.filter(row => row.source !== 'bank' && paymentMatch(row, current));
    const matchedRecord = otherRecords.sort((a, b) => Math.abs(a.amount - current.amount) - Math.abs(b.amount - current.amount))[0] || null;
    candidates.push({ id: `rec:${key}:${payments.map(payment=>payment.date).join('_')}`, merchantKey: current.merchantKey, service: serviceLabel, country: current.country || 'XX', currency: current.currency, cadence, payments, intervals, medianAmount, confidence: payments.length >= 3 ? 'high' : 'medium', evidence, nextDate, priceChanged, matchedRecord });
  }
  return { candidates, duplicates, transfersExcluded: records.filter(row => row.source === 'bank' && row.internalTransfer).length };
}
export function cadenceLabel(cadence: Cadence) { return cadenceLabels[cadence]; }
