import React, { useEffect, useState } from 'react';
import { isStoreBillingAvailable, initBilling, loadPackages, buyPackage, restorePurchases, debugOfferings } from './storeBilling';
import { fz } from './textSize';

// Guards against a native call that never settles, so the screen can fall back instead of waiting forever.
const withTimeout = (promise, ms, label) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout after ' + (ms / 1000) + 's at ' + label)), ms))]);

// Short technical reason shown under the failure message, so a failed purchase can be diagnosed from a screenshot.
const errorDetail = (e) => {
  const parts = [e && e.code, e && (e.readableErrorCode || (e.userInfo && e.userInfo.readableErrorCode)), e && e.message, e && e.underlyingErrorMessage];
  return parts.filter((x) => x !== undefined && x !== null && x !== '').join(' / ').slice(0, 300) || String(e).slice(0, 300);
};
// RevenueCat codes meaning the store already holds this purchase: 6 already purchased, 7 receipt in use.
const ALREADY_OWNED = ['6', '7'];

// Subscription plans shown on the store-app "trial ended" screen.
// Renders nothing until RevenueCat is configured, so the screen safely falls back to invitation-code only.
export default function StorePlans({ T, userId, onPurchased }) {
  const [pkgs, setPkgs] = useState(null); // null = loading, [] = none
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [diag, setDiag] = useState(''); // why the plans are empty (shown small, so a failure is never a blank screen)
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (!isStoreBillingAvailable() || !userId) { if (alive) { setDiag(!userId ? 'no user id' : 'no RevenueCat key in this build'); setPkgs([]); } return; }
        setPkgs(null); setDiag('');
        await withTimeout(initBilling(userId), 20000, 'init');
        const list = await withTimeout(loadPackages(), 20000, 'offerings');
        if (alive) {
          if (!list.length) { try { setDiag('no packages: ' + await withTimeout(debugOfferings(), 8000, 'debug')); } catch (e2) { setDiag('no packages'); } }
          setPkgs(list);
        }
      } catch (e) { if (alive) { setDiag('error: ' + String((e && (e.message || e.code)) || e).slice(0, 300)); setPkgs([]); } }
    })();
    return () => { alive = false; };
  }, [userId, retry]);

  if (!pkgs) return <p style={{ color: '#94a3b8', fontSize: fz(12), margin: '0 0 14px' }}>{'\u2026'}</p>;
  if (pkgs.length === 0) return (
    <div style={{ margin: '0 0 14px' }}>
      <p style={{ color: '#fbbf24', fontSize: fz(11), lineHeight: 1.5, margin: '0 0 8px', wordBreak: 'break-word' }}>{T?.storePlansUnavailable || 'Plans could not be loaded.'}{diag ? ' (' + diag + ')' : ''}</p>
      <button onClick={() => setRetry((n) => n + 1)} style={{ background: 'none', border: '1px solid rgba(167,139,250,0.5)', borderRadius: 8, color: '#a78bfa', fontSize: fz(12.5), padding: '7px 14px', cursor: 'pointer' }}>{T?.confirmEmailRetry || 'Try again'}</button>
    </div>
  );

  // Each plan shows its title, billed price (most prominent), length and what it includes (App Review 3.1.2(c)).
  const plan = (type) => (
    type === 'MONTHLY' ? { name: 'GAKU Master Monthly', per: T?.storePer1 || '/ 1 month', access: T?.storeAccess1 || 'Full access to all GAKU Master features for 1 month' }
    : type === 'THREE_MONTH' ? { name: 'GAKU Master 3 Months', per: T?.storePer3 || '/ 3 months', access: T?.storeAccess3 || 'Full access to all GAKU Master features for 3 months' }
    : type === 'SIX_MONTH' ? { name: 'GAKU Master 6 Months', per: T?.storePer6 || '/ 6 months', access: T?.storeAccess6 || 'Full access to all GAKU Master features for 6 months' }
    : { name: 'GAKU Master', per: '', access: '' }
  );

  const failed = (detail) => (T?.storePurchaseFailed || 'Purchase could not be completed. Please try again.') + ' (' + detail + ')';

  const buy = async (p) => {
    setBusy(p.id); setMsg('');
    try {
      const r = await buyPackage(p);
      if (r.active) onPurchased && onPurchased();
      else if (!r.cancelled) setMsg(failed('no active entitlement after purchase'));
    } catch (e) {
      let restored = false;
      if (ALREADY_OWNED.includes(String(e && e.code))) {
        try { restored = (await restorePurchases()).active; } catch (e2) { /* show the original error */ }
      }
      if (restored) onPurchased && onPurchased();
      else setMsg(failed(errorDetail(e)));
    }
    setBusy('');
  };

  const restore = async () => {
    setBusy('restore'); setMsg('');
    try {
      const r = await restorePurchases();
      if (r.active) onPurchased && onPurchased();
      else setMsg(T?.storeNothingToRestore || 'No previous purchases were found.');
    } catch (e) { setMsg(failed(errorDetail(e))); }
    setBusy('');
  };

  return (
    <div style={{ margin: '0 0 18px' }}>
      <p style={{ color: '#f1f5f9', fontSize: fz(14), fontWeight: 800, margin: '0 0 10px' }}>{T?.storePlansTitle || 'Choose a plan to keep learning'}</p>
      <p style={{ color: '#e2e8f0', fontSize: fz(12.5), lineHeight: 1.6, margin: '0 0 12px' }}>
        {T?.storeFreeNote || 'New users get full access free for 7 days, plus a one-time 7-day bonus period. After that, a subscription is required to keep using GAKU Master.'}
      </p>
      <div style={{ margin: '0 0 12px', textAlign: 'left', padding: '10px 12px', borderRadius: 10, background: 'rgba(148,163,184,0.12)' }}>
        <p style={{ color: '#e2e8f0', fontSize: fz(12.5), fontWeight: 800, margin: '0 0 6px' }}>{T?.storeIncludesTitle || 'Included with your subscription'}</p>
        {(T?.storeIncludesList || 'Personalized weekly study plan\nListening & Conversation\nCreate From Content\nVocabulary Builder with readings and example sentences\nListening & Pronunciation\nWriting Practice\nFurigana, romaji, and translation help').split('\n').map((line, i) => (
          <p key={i} style={{ color: '#cbd5e1', fontSize: fz(12), lineHeight: 1.6, margin: '0 0 2px' }}>{'✓ '}{line}</p>
        ))}
        <p style={{ color: '#94a3b8', fontSize: fz(11.5), lineHeight: 1.6, margin: '6px 0 0' }}>{T?.storeAllPlansNote || 'All plans include the same features. Only the length and price differ.'}</p>
      </div>
      {pkgs.map((p) => (
        <button key={p.id} onClick={() => buy(p)} disabled={!!busy}
          style={{ display: 'block', width: '100%', textAlign: 'left', padding: '12px 14px', margin: '0 0 8px', borderRadius: 10, border: 'none', background: 'linear-gradient(135deg,#6d28d9,#7e22ce)', color: '#fff', cursor: 'pointer', opacity: busy && busy !== p.id ? 0.6 : 1 }}>
          <span style={{ display: 'block', fontSize: fz(13.5), fontWeight: 800 }}>{plan(p.type).name}</span>
          <span style={{ display: 'block', margin: '3px 0' }}>
            <span style={{ fontSize: fz(24), fontWeight: 900 }}>{busy === p.id ? '\u2026' : p.priceString}</span>
            <span style={{ fontSize: fz(13), fontWeight: 700 }}>{' '}{plan(p.type).per}</span>
          </span>
          <span style={{ display: 'block', fontSize: fz(11.5), lineHeight: 1.5 }}>{plan(p.type).access}</span>
        </button>
      ))}
      <button onClick={restore} disabled={!!busy}
        style={{ background: 'none', border: 'none', color: '#a78bfa', fontSize: fz(12.5), textDecoration: 'underline', cursor: 'pointer', margin: '4px 0 6px' }}>
        {busy === 'restore' ? '\u2026' : (T?.storeRestore || 'Restore purchases')}
      </button>
      {msg && <p style={{ color: '#f87171', fontSize: fz(11.5), margin: '4px 0 6px', wordBreak: 'break-word' }}>{msg}</p>}
      <p style={{ color: '#94a3b8', fontSize: fz(10.5), lineHeight: 1.6, margin: '6px 0 0' }}>
        {T?.storeAutoRenewNote || 'Subscriptions renew automatically at the price shown unless cancelled at least 24 hours before the end of the current period. You can manage or cancel in your App Store or Google Play account settings.'}
      </p>
    </div>
  );
}
