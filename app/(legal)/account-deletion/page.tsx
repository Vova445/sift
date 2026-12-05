import type {Metadata} from 'next';
import {pageMetadata} from '../../../lib/seo';

export const metadata:Metadata=pageMetadata(
  '/account-deletion',
  'Delete your B4Bill account',
  'How to request deletion of your B4Bill account and associated data, and what may be retained.',
);

export default function AccountDeletionPage(){
  return <main className="legalDocument">
    <div className="legalHero">
      <span className="legalEyebrow"><i/> ACCOUNT DELETION · B4Bill</span>
      <h1>Delete your B4Bill account</h1>
      <p>Use the B4Bill website to request permanent deletion of your account and the data associated with it.</p>
      <div className="legalMeta"><span>Updated 5 December 2026</span><span>Account and data deletion</span></div>
    </div>
    <article className="legalBody">
      <section>
        <h2>Submit a deletion request</h2>
        <ol>
          <li>Open the <a href="/dashboard#account" target="_top">B4Bill Dashboard</a> in a web browser and sign in to the account you want to delete. You do not need to reinstall the mobile app.</li>
          <li>In the <strong>Account</strong> section, choose <strong>Delete</strong>.</li>
          <li>Confirm with your current password and enter <code>ВИДАЛИТИ</code> in the confirmation field, then submit the request.</li>
        </ol>
        <p>If you cannot sign in, use <a href="/reset-password" target="_top">password recovery</a> first. Account deletion requires authentication to prevent another person from deleting your account.</p>
      </section>
      <section>
        <h2>What will be deleted</h2>
        <p>After the request is confirmed, B4Bill immediately deletes the account profile, sessions, saved reports and evidence, Planner notes, saved subscriptions, payment ledger and pending orders, verification and password-reset tokens, usage records, related webhook payloads, and email sign-up record from its active database.</p>
      </section>
      <section>
        <h2>What may be retained</h2>
        <p>A SHA-256 hash of a WayForPay order reference may be retained for up to 30 days so that a late signed payment callback can be acknowledged without restoring account data. WayForPay may retain its own payment and transaction records under its retention rules and legal obligations. B4Bill does not control the provider’s independent records or backups.</p>
        <p>If an active recurring Pro subscription is attached to the account, B4Bill requests its cancellation through WayForPay before deleting account data. If the provider does not confirm cancellation, deletion is paused and the Dashboard shows an error so you can retry.</p>
      </section>
      <section>
        <h2>Need a copy first?</h2>
        <p>Before deletion, you can download your account data as JSON or CSV from <a href="/dashboard#account" target="_top">Dashboard → Account</a>. Account deletion cannot be undone.</p>
      </section>
    </article>
  </main>;
}
