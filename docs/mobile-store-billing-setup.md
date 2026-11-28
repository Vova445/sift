# Mobile store subscriptions

The mobile app uses native App Store / Google Play purchase sheets through RevenueCat. The Sift account UUID is the RevenueCat App User ID, so a subscriber who signs into the same Sift account on iOS, Android, or the website receives the same server-side Pro entitlement.

## Store and RevenueCat setup

1. In App Store Connect, create the auto-renewable monthly product `sift_pro_monthly` in the subscription group for `app.sift.mobile`.
2. In Google Play Console, create the monthly subscription product `sift_pro_monthly` and an active monthly base plan for `app.sift.mobile`.
3. Set each store's USD base price to `$6.90` to match the website. Storefronts can show their localized price and currency in the native purchase sheet.
4. Connect both store apps in the same RevenueCat project. Map both products to the RevenueCat entitlement `sift_pro` and add a monthly package to the `default` offering.
5. Add the RevenueCat iOS and Android **public SDK keys** to `mobile/.env` using `mobile/.env.example` as a template. These keys are bundled into the app; never put a RevenueCat secret key there.
6. Set the backend secret key and a long random webhook authorization value in Cloudflare:

   ```sh
   npx wrangler secret put REVENUECAT_SECRET_API_KEY
   npx wrangler secret put REVENUECAT_WEBHOOK_AUTHORIZATION
   ```

7. Configure a RevenueCat webhook to `https://<Sift API host>/api/webhooks/revenuecat`, set its Authorization header to the exact `REVENUECAT_WEBHOOK_AUTHORIZATION` value, and enable purchase, renewal, cancellation, expiration, billing-issue, and transfer events.
8. Apply migration `0039_revenuecat_store_billing.sql` to both preview and production D1 databases.
9. Build a native development client or store build. Expo Go does not include the RevenueCat native purchase module; StoreKit / Play Billing must be tested on store-signed test builds and store test accounts.

For an installable Android development client, use `cd mobile` then `eas build --profile development --platform android`. Set both `EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY` and `EXPO_PUBLIC_REVENUECAT_IOS_API_KEY` in the selected EAS environment as needed; these are public SDK keys, not backend secrets. iOS device builds additionally need Apple signing credentials and an App Store Connect app record. Sandbox entitlements are intentionally marked as test subscriptions by the API; to see Pro access for those accounts, enable the existing sandbox mode and allowlist the tester email addresses with `WAYFORPAY_SANDBOX_ALLOWLIST`.

Use one Sift account on each device. The app signs RevenueCat in with that account's immutable Sift UUID, and the backend reads the entitlement for that UUID; store account restoration alone does not merge two different Sift accounts.

The mobile API verifies customer status against RevenueCat before updating the shared Sift subscription record. RevenueCat webhooks keep that record current after renewals, cancellations, refunds, and transfers. The existing WayForPay flow remains available to web customers; it is not invoked by mobile Pro checkout.
