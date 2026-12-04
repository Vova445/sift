# Mobile release audit — 2026-11-26

## Completed in this workspace

- Android backups are disabled for app data; the manifest no longer points to missing backup-rule XML files.
- Removed unused external-storage and system-overlay permissions from the Android app manifests. The same permissions are blocked in Expo prebuild configuration.
- Added mobile TypeScript, Expo configuration, and Android/iOS JavaScript bundle checks to the main CI workflow.
- Added explicit EAS store distribution profiles for Android App Bundle and iOS App Store builds.
- Configured the existing Sift brand icon for Expo/iOS and replaced the generated default Android launcher icons at each density.
- Added mobile settings links to the privacy policy and web account data export/deletion controls.
- Fixed React effect/ref lint errors in the mobile app and made subscription list readiness depend on the active account's storage key, avoiding a prior-account list flashing while another account loads.
- Fixed the local API integration harness to apply complete SQL trigger migrations as one statement.

## Verification performed

| Check | Result |
|---|---|
| Mobile TypeScript (`npm run typecheck`) | PASS |
| Expo public configuration | PASS; Android backup disabled and unneeded permissions blocked |
| Expo Android + iOS JS bundle export | PASS; both bundles generated |
| Repository lint | PASS, 0 errors; 11 warnings remain |
| API/D1 integration suite | PASS; outbound provider requests stubbed |
| Node policy tests, fallback run | 154 passed, 3 modules could not load TypeScript directly under local Node 20 |

The local machine has Node 20.11.0. The repository's `npm test` command needs Node 22.13+ coverage flags, Wrangler and Playwright webServer need Node 22+, and the configured CI uses Node 24. Therefore the full coverage command, browser E2E suite, and D1 backup/restore drill were not verified locally in this audit. Run the CI workflow on the exact release commit to close those checks.

## Still required before release

- Produce signed Android `.aab` and iOS `.ipa` store builds. EAS credentials, Apple Developer membership, Google Play signing, and store accounts are external and were not configured or accessed here.
- Verify account registration, password recovery, sandbox checkout, receipt import, account export, and account deletion in full browser/device E2E on Node 22+; current local API integration uses stubs and is not a live provider test.
- Complete a closed beta with at least 20 opted-in testers and resolve release-blocking defects.
- Confirm production Worker/D1 IDs and deploy credentials, production legal pages, live payment setup, monitoring secrets and external uptime alerts, and remote backup/restore. The existing [`launch-checklist.md`](launch-checklist.md) records these operational items as no-go blockers; this audit did not deploy or access production secrets.
- Configure and verify store listing text, privacy disclosures, screenshots, support contact, and the signed binaries in Google Play/App Store Connect.

## Decision

**NO-GO for public release.** The mobile source/configuration checks and local API integration pass, but signed store artifacts, Node 22+ end-to-end/backup checks, beta evidence, and production operational verification are still missing.
