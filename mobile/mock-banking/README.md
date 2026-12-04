# Mock Open Banking

`MockBankingHub` is a local-only mobile playground. The country catalog uses ISO 3166-1 alpha-2 identifiers and `Intl.DisplayNames` for localized names. Every country gets the same synthetic provider adapter and four clearly labelled `Demo Bank` fixtures; this is not a statement of real bank coverage.

The flow covers country/bank selection, a reviewable AIS read-only consent, a simulated bank-owned authorization/SCA handoff, two masked sample accounts, up to 24 months of synthetic transactions for recurrence demonstrations, refresh, consent expiry/re-authentication, revocation, and local data deletion. The longer mock history is test data only and does not represent real provider consent scopes or history limits. Mock consent and records are stored in AsyncStorage under `sift.mobile.mock-banking.v1`; no backend API, secrets, credentials, OTPs, or real financial data are used.

Country-to-currency mappings are realistic for common launch markets and fall back to EUR for other demo countries. Sample merchants, balances, and operations are synthetic and must never be used for financial decisions. This module is not an Open Banking integration and must not be enabled as production connectivity.

To add a provider later, implement a separate server-side adapter and replace only the catalog/flow boundary after regulatory authorization, provider contracting, sandbox testing, and a reviewed retention/deletion policy. Keep provider credentials and tokens off the mobile client.
