# Recurring payment insights (mobile)

The mobile **Регулярні платежі** view uses `mobile/recurring-detection.ts` to normalize records from three sources:

- bank transaction fixtures: transaction date, merchant, minor-unit amount, currency, country, bank label, account ID, and transfer marker;
- Subscription Radar email imports: service, amount, currency, expected next-charge date, source count;
- active manual subscriptions: service, amount, currency, cadence, and next date.

Only bank transactions are evidence for detecting cadence. Email dates are next-charge estimates, not historical transactions; manual/email records are used only to check whether a candidate already has a matching entry. Matching preserves country and currency for transaction groups. An explicitly marked own-account transfer (and known transfer wording) is excluded.

Candidates require at least two distinct payment dates. Intervals are compared to weekly (7d), monthly (30d), quarterly (91d), and yearly (365d) periods with bounded tolerances. Two payments are labelled medium confidence; three or more consistent payments are labelled higher confidence. The evidence string lists transaction count and observed interval days; projected next date is clearly labelled an estimate. Price movement of at least 8% is surfaced. Same merchant, date, currency, and amount across accounts is shown as a possible duplicate, never silently removed.

Users can open a service search, add an unmatched candidate to the manual list and opt into a local reminder, mark it not a subscription, or mark it as not theirs. Duplicate candidates can be dismissed as separate payments. These decisions are local to the account/device store. The reminder permission prompt occurs only if the user saves a suggested subscription with reminder enabled.

**Limit:** the bank source is currently the local mock-bank playground only. Its synthetic data includes all four cadences, a price change, an exact cross-account duplicate, one-off spending, and an own-account transfer to exercise the detector. No real bank transactions are available until Stage 7 provider integration and authorization are completed. Email/manual sources are real application records when present. The demo's 24-month history is synthetic and is not an actual provider consent scope.
