import type {ReactNode} from 'react';
import {AnalyticsSettingsButton} from '../FunnelAnalyticsConsent';
import './legal.css';
import './legal-reading.css';

// Legal pages use native document navigation so links work even if client-side routing fails.
/* eslint @next/next/no-html-link-for-pages: "off" */

const policies=[['/privacy','Приватність'],['/terms','Умови'],['/refund','Повернення'],['/account-deletion','Видалення акаунта']];

export default function LegalLayout({children}:{children:ReactNode}){
  return <div className="legalSite">
    <header className="legalNav"><a className="legalBrand" href="/" target="_top" aria-label="B4Bill — на головну"><img className="legalBrandIcon" src="/b4bill-logo.png" alt=""/><span className="brandWordmark"><span>B4</span><span>Bill</span></span><small>KNOW BEFORE YOU PAY</small></a><nav className="legalNavActions" aria-label="Навігація документами"><a className="legalDocsLink" href="/legal" target="_top">Усі документи</a><a className="legalBack" href="/" target="_top">← На головну</a></nav></header>
    {children}
    <footer className="legalFooter"><a className="legalBrand" href="/" target="_top"><img className="legalBrandIcon" src="/b4bill-logo.png" alt=""/><span className="brandWordmark"><span>B4</span><span>Bill</span></span></a><nav aria-label="Юридичні документи"><a href="/legal" target="_top">Усі документи</a>{policies.map(([href,label])=><a key={href} href={href} target="_top">{label}</a>)}</nav><a href="mailto:support@sift.app">support@sift.app</a><AnalyticsSettingsButton/><small>© 2026 AVEIron · Автоматична інформація, не юридична порада.</small></footer>
  </div>;
}
