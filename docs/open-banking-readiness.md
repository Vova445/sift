# Open Banking readiness: Ukraine

**Reviewed:** 2026-11-26
**Decision:** Ukraine is the proposed first market. Provider selection and launch remain blocked; no bank data is requested or processed by Sift.

## Current application state

- The mobile app has a local-only Mock Open Banking playground with a country catalog, synthetic banks/accounts/transactions, demo consent, simulated reauthorization/revocation, and local deletion. It has no real bank connection, provider SDK/API, server token storage, or production financial-data tables.
- Mock records are stored only in AsyncStorage under `sift.mobile.mock-banking.v1`; never treat them as real financial data. See [Mock Open Banking](../mobile/mock-banking/README.md).
- The manual subscription feature does not read bank data. Keep the existing “not available” state until a provider and legal operating model are approved.
- Do not collect bank passwords, PINs, OTPs, or bank credentials. Authentication must take place in the bank/provider-owned flow.

## Ukraine requirements checked

NBU Regulation No. 80 defines Open Banking as secure account-data exchange through dedicated interfaces with the user's consent. Account-information consent uses strong customer authentication, is limited to at most 180 calendar days, and the bank's consent screen must identify the AISP, account, data scope, duration, and revocation terms. The AISP and bank must support revocation, update consent status, and record consent/revocation time. See [NBU Regulation No. 80](https://bank.gov.ua/admin_uploads/law/25072025_80.pdf?v=14), sections I and V.

The NBU publishes a current API for authorised non-financial payment service providers and their AIS/PIS status: [NBU provider register API](https://bank.gov.ua/api/Rpi-OpenBanking). Verify the chosen legal entity and active AIS authorization from this source before production onboarding. NBU rules also distinguish free basic interfaces from commercial interfaces that may be priced by contract; verify which interface and business model a provider actually offers.

## Provider candidates (not selected)

| Candidate | Public evidence | Unresolved before selection |
|---|---|---|
| Direct bank API, e.g. Credit Agricole Ukraine | Bank publishes a developer portal and sandbox; its production onboarding page requires active NBU AISP/PISP authorisation, registration, a valid QWAC certificate, and successful sandbox tests. | Sift's legal entity/authorization, target-bank demand, contract/support terms, actual live coverage, data locations/subprocessors, retention/deletion, incident response, and commercial costs. [Bank requirements](https://credit-agricole.ua/en/privatnym-kliyentam/poslugi-ta-platezhi/open-banking) |
| Direct bank API, e.g. VST Bank | Bank publishes Open API technical information and sandbox details. | This is a single-bank route, not proof of coverage for Sift's target banks; obtain written production onboarding criteria, legal status, support SLA, price and retention/deletion terms. [VST Open Banking API](https://vstbank.ua/en/private/open_banking_api) |
| Aggregator, e.g. Salt Edge | Product docs describe consent scopes, sandbox/fake providers, connection removal, and consent revocation. Its public Ukraine coverage page has shown a very small set of connections, with at least one labelled “Non-regulated”; public coverage alone does not prove NBU-compliant production access for Sift. [Coverage](https://www.saltedge.com/products/account_information/coverage/ua), [API docs](https://docs.saltedge.com/account_information/v5/) | Confirm current bank-by-bank AIS coverage, legal entity and role in Ukraine, active NBU status or compliant arrangement, production eligibility, contract/price, whether data passes through/stays at the aggregator, subprocessors, deletion confirmation, support SLA, and sandbox access. Public partner terms say live fees are governed by a separate Service Provision Agreement. [Partner terms](https://www.saltedge.com/legal/partner_terms_of_use) |

**Recommendation:** choose the country (Ukraine) now; defer the provider decision until Sift's actual top target banks are ranked from user demand and each candidate supplies written coverage, authorization, commercial, and data-handling answers. Public examples do not establish which banks Sift users need, and the aggregator's stated coverage is not enough to assume the required Ukrainian regulatory status.

## Implementation contract after approval

1. Launch AIS read-only; do not request payment initiation.
2. Ask only for selected payment accounts, transactions needed to identify recurring charges, and the shortest provider-supported history that meets that purpose. The consent screen must show the legal AISP identity, provider, specific account(s), exact data fields, purpose, duration/expiry, last-sync behavior, where data is processed, deletion/retention, and how to revoke. User approval in Sift precedes redirect; the bank performs SCA.
3. Start auth from the server and return only a short-lived, single-use connection URL/state to the mobile app using the system browser. Validate state/redirect on return. Never embed bank credential fields in Sift.
4. Keep provider secrets and refresh/access tokens server-side, encrypted with an approved key-management mechanism. Scope every connection to the authenticated account. Do not log tokens, credentials, or raw transaction payloads.
5. Store a versioned consent record (user, provider, scopes, selected account references, purpose/policy version, requested duration, created/expired/revoked timestamps, provider consent ID/status). Store a minimal transaction projection only after legal retention and deletion periods are approved.
6. Disconnect must revoke at the provider/bank, stop refresh immediately, mark consent inactive, delete cached financial data under the approved retention policy, and retain only the legally approved consent audit fields. Surface expired/revoked/re-auth-required states and retryable provider errors.
7. Before production, test auth redirect and SCA, account selection/scope, consent expiry and revocation from both sides, repeat authorization, token refresh/rotation, provider outage, webhook authenticity, account ownership, duplicate transactions, deletion proof, and no access after revocation. Use synthetic sandbox data only.

## Launch blockers

- Legal review of whether Sift's entity must become an authorised AISP, may work through a registered technology operator, or can use another compliant provider arrangement; assess payment-secrecy/privacy roles, controller/processor terms, cross-border transfers, and incident duties with Ukrainian counsel.
- Provider signed agreement and verified bank-by-bank coverage, price, SLA/support, data residency/subprocessors, retention, and deletion commitments.
- NBU register verification and any required legal authorization, certificates, bank/provider sandbox credentials, passing end-to-end tests, production approval, and production secrets.
- Approved consent wording, exact purpose/scope/history/duration, retention schedule, consent audit policy, and deletion procedure.

Until these blockers are resolved, the stage's acceptance criteria (signed provider, sandbox and production access, tested consent flow, revocation and deletion) are **not met**.
