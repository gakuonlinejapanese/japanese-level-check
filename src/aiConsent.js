// ─── AI data-sharing consent (App Store 5.1.2(i), 2026-12-01) ───────────────────
// The store app must get explicit permission before it sends a student's data to a
// third-party AI. Every AI request goes through window.fetch, so the check lives here in
// one place: nothing is sent until the student taps "Agree".
//
// Extra fetch options understood by the gate (removed before the request is sent):
//   aiNoUserData: true  – fixed app text only (UI translation), no student data → not gated
//   aiBackground: true  – automatic maintenance call; never pops up the screen, it just
//                         fails like an offline request until the student has agreed
import { fz } from './textSize';
import AI_CONSENT_TEXT from './aiConsentText';

const KEY = 'gaku_ai_consent_v1';
const PRIVACY_URL = 'https://app.seitojapanese.online/privacy.html';
// After "Don't allow", ignore automatic retries for a moment so the screen doesn't reappear at once.
const REASK_DELAY_MS = 4000;

let active = false;
let lang = 'English';
let pending = null;
let declinedAt = 0;

const text = () => ({ ...AI_CONSENT_TEXT.English, ...(AI_CONSENT_TEXT[lang] || {}) });

export function setAiConsentLang(l) { if (l) lang = l; }
export function isAiGateActive() { return active; }

// Permission is remembered per account on this device.
function storageKey() {
  let id = 'anon';
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && /^sb-.*-auth-token$/.test(k)) {
        const v = JSON.parse(localStorage.getItem(k) || 'null');
        const u = v && (v.user || (v.currentSession && v.currentSession.user));
        if (u && u.id) id = u.id;
      }
    }
  } catch {}
  return `${KEY}:${id}`;
}
let memoryGrant = ''; // fallback if storage is unavailable
function hasConsent() {
  const key = storageKey();
  try { if (localStorage.getItem(key) === 'granted') return true; } catch {}
  return memoryGrant === key;
}
function setConsent(granted) {
  const key = storageKey();
  memoryGrant = granted ? key : '';
  try {
    if (granted) localStorage.setItem(key, 'granted');
    else localStorage.removeItem(key);
  } catch {}
}

function el(tag, style, content) {
  const node = document.createElement(tag);
  if (style) node.style.cssText = style;
  if (content) node.textContent = content;
  return node;
}

function showNotice(message) {
  const old = document.getElementById('gaku-ai-notice');
  if (old) old.remove();
  const box = el('div', `position:fixed;left:16px;right:16px;bottom:calc(24px + env(safe-area-inset-bottom));z-index:2147483647;max-width:440px;margin:0 auto;background:#1e293b;color:#f1f5f9;border:1px solid rgba(167,139,250,0.5);border-radius:12px;padding:12px 14px;font-family:inherit;font-size:${fz(13)};line-height:1.5;text-align:center;box-shadow:0 8px 30px rgba(0,0,0,0.5)`, message);
  box.id = 'gaku-ai-notice';
  box.setAttribute('role', 'status');
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 6000);
}

// Draws the consent screen. Resolves true for the primary button, false for the secondary one.
function showScreen({ primary, secondary }) {
  const T = text();
  return new Promise((resolve) => {
    const overlay = el('div', 'position:fixed;inset:0;z-index:2147483646;background:rgba(2,6,23,0.85);display:flex;align-items:center;justify-content:center;padding:calc(16px + env(safe-area-inset-top)) 16px calc(16px + env(safe-area-inset-bottom));box-sizing:border-box');
    const card = el('div', 'width:100%;max-width:440px;max-height:100%;display:flex;flex-direction:column;background:#111827;border:1px solid rgba(167,139,250,0.45);border-radius:16px;color:#e2e8f0;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;text-align:left;overflow:hidden');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', T.title);

    const body = el('div', 'overflow-y:auto;padding:20px 20px 8px;-webkit-overflow-scrolling:touch');
    body.appendChild(el('h2', `margin:0 0 12px;font-size:${fz(18)};color:#fff`, T.title));
    const para = (s, extra = '') => body.appendChild(el('p', `margin:0 0 12px;font-size:${fz(13.5)};line-height:1.55;${extra}`, s));
    para(T.intro);
    para(T.sentLabel, 'font-weight:700;color:#fff;margin-bottom:4px');
    const list = el('ul', `margin:0 0 12px;padding-left:20px;font-size:${fz(13.5)};line-height:1.55`);
    [T.item1, T.item2, T.item3, T.item4].forEach((s) => list.appendChild(el('li', '', s)));
    body.appendChild(list);
    para(T.purpose);
    para(T.choice, 'color:#cbd5e1');
    const link = el('a', `display:inline-block;margin:0 0 8px;font-size:${fz(13.5)};color:#a78bfa;text-decoration:underline`, T.privacy);
    link.href = PRIVACY_URL;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    body.appendChild(link);

    const actions = el('div', 'padding:12px 20px 18px;display:flex;flex-direction:column;gap:10px;border-top:1px solid rgba(148,163,184,0.2)');
    const close = (value) => { overlay.remove(); resolve(value); };
    const button = (label, style, value) => {
      const b = el('button', `width:100%;padding:12px;border-radius:10px;font-family:inherit;font-size:${fz(15)};font-weight:700;cursor:pointer;${style}`, label);
      b.type = 'button';
      b.onclick = () => close(value);
      actions.appendChild(b);
    };
    button(primary, 'background:#7c3aed;color:#fff;border:1px solid #7c3aed', true);
    button(secondary, 'background:transparent;color:#e2e8f0;border:1px solid rgba(148,163,184,0.5)', false);

    card.appendChild(body);
    card.appendChild(actions);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
  });
}

// Resolves true when AI data may be sent. Asks the student first if they have not agreed yet.
export function ensureAiConsent() {
  if (!active || hasConsent()) return Promise.resolve(true);
  if (pending) return pending;
  if (Date.now() - declinedAt < REASK_DELAY_MS) return Promise.resolve(false);
  const T = text();
  pending = showScreen({ primary: T.agree, secondary: T.deny }).then((ok) => {
    pending = null;
    if (ok) setConsent(true);
    else { declinedAt = Date.now(); showNotice(T.declined); }
    return ok;
  });
  return pending;
}

// "AI data sharing" button: review the details and turn permission on or off.
export async function openAiSettings() {
  if (pending) return;
  const T = text();
  if (!hasConsent()) { declinedAt = 0; await ensureAiConsent(); return; }
  const keep = await showScreen({ primary: T.keep, secondary: T.turnOff });
  if (!keep) { setConsent(false); showNotice(T.declined); }
}

// Does this request send student data to a third-party AI?
function sendsToAi(url, init) {
  if (url.startsWith('/api/claude')) return true;
  // Feedback messages are checked and sorted by AI on the server.
  if (url.startsWith('/api/policy-agreement')) {
    try { return JSON.parse(init.body).action === 'submit_feedback'; } catch { return false; }
  }
  return false;
}

export function installAiConsentGate() {
  if (active) return;
  active = true;
  const nextFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    if (typeof input !== 'string' || !sendsToAi(input, init)) return nextFetch(input, init);
    const { aiNoUserData, aiBackground, ...request } = init || {};
    if (!aiNoUserData && !hasConsent()) {
      if (aiBackground) throw new TypeError('AI data sharing is not allowed');
      if (!(await ensureAiConsent())) {
        return new Response(JSON.stringify({ error: 'AI_CONSENT_DECLINED' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
      }
      // The caller's time limit may have run out while the student was reading.
      if (request.signal && request.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    }
    return nextFetch(input, request);
  };
}
