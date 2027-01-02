/* v9.24 private tabs of the admin dashboard: 🙏 Prayers, 🧾 Seva payments, 🍚 Annadana.
   These requests are PRIVATE, so they live only in Firebase (Firestore), never in the public GitHub
   repository. The admin signs in here with Google (Firebase Auth); the Firestore rules let only the
   admin email(s) read and answer them. After an answer is saved, the dashboard starts the matching
   GitHub form with ONLY the document id; that form tells the one phone that sent the request.
   Loaded as a module after content.js and app.js, and uses their helpers (S, $, esc, guard, startForm…). */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { initializeAppCheck, ReCaptchaV3Provider } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-check.js';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut as fbSignOut }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { collection, doc, getDoc, getDocs, getFirestore, query, runTransaction, serverTimestamp, updateDoc, where }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

// The Firebase project of the app. These values are not secret (they are in every copy of the app).
// If Google refuses this key for the website, paste the "Web app" config once (see the Prayers tab).
const DEFAULT_CONFIG = {
  apiKey: 'AIzaSyBKj7dIwIxnsbOlz9i8PH6kOCOfS5NDwFk',
  authDomain: 'shankaranandamrutam-a5a9f.firebaseapp.com',
  projectId: 'shankaranandamrutam-a5a9f',
};
// App Check (website only): proves the reads come from this page, so Firestore can later refuse
// scripts. Empty = off. Paste the reCAPTCHA v3 site key here once it is registered in Firebase App Check.
const APPCHECK_SITE_KEY = '';
const PRIVATE_PAGES = ['prayers', 'sevapay', 'annadana', 'usage'];
const P = { user: null, tab: { prayers: 'new', sevapay: 'pending', annadana: 'requests', usage: '7' }, data: {} };

let app, auth, db;
function fb() {
  if (db) return;
  let cfg = DEFAULT_CONFIG;
  try { const own = JSON.parse(localStorage.getItem('dash.fb') || 'null'); if (own && own.apiKey) cfg = own; } catch { /* default */ }
  app = initializeApp(cfg);
  const acKey = localStorage.getItem('dash.appcheck') || APPCHECK_SITE_KEY;
  if (acKey && typeof initializeAppCheck === 'function') {   // the Admin App build has no App Check import
    try { initializeAppCheck(app, { provider: new ReCaptchaV3Provider(acKey), isTokenAutoRefreshEnabled: true }); }
    catch (e) { console.warn('App Check not started:', e); }
  }
  auth = getAuth(app);
  db = getFirestore(app);
  onAuthStateChanged(auth, u => { P.user = u; if (PRIVATE_PAGES.includes(S.page)) privShow(S.page, true); });
}

const ch = () => (S.target === 'test' ? 'test' : 'live');
const when = t => {
  const d = t?.toDate ? t.toDate() : t ? new Date(t) : null;
  return d ? d.toLocaleString(dateLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
};
const LANG_NAME = { kn: 'ಕನ್ನಡ', mr: 'मराठी', hi: 'हिन्दी', en: 'English' };
const host = page => $(`#${page} .ccontent`);

function signinCard(page, problem) {
  host(page).innerHTML = `<div class="card"><div class="body">
    <h4>Sign in with Google</h4>
    <p>Prayers, seva payments and annadana requests are private. They are kept in Firebase, not in GitHub.
       Sign in with the Math's Google account. Only the email(s) named in the Firestore rules can read them.</p>
    ${problem ? `<div class="banner bad">${esc(problem)}</div>` : ''}
    <div class="row"><button class="primary" data-g>Sign in with Google</button></div>
    <details><summary class="hint">Google refused the key, or sign-in does not open?</summary>
      <p class="hint">Firebase console → Project settings → General → Your apps → Add app → Web (&lt;/&gt;) → copy the
      <code>firebaseConfig</code> { … } and paste it here once (it is not secret; it is kept on this device).</p>
      <textarea id="fbcfg" rows="5" style="width:100%" placeholder='{ apiKey: "…", authDomain: "…", projectId: "…", appId: "…" }'></textarea>
      <div class="row"><button data-cfg>Use this config</button></div></details>
  </div></div>`;
  $('[data-g]', host(page)).onclick = () => guard(async () => {
    try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch (e) { signinCard(page, friendly(e)); }
  });
  $('[data-cfg]', host(page)).onclick = () => {
    const t = $('#fbcfg').value.replace(/^[^{]*/, '').replace(/[^}]*$/, '');
    try {
      const o = Function(`"use strict";return (${t})`)();   // the admin's own pasted config object
      if (!o.apiKey || !o.projectId) throw new Error();
      localStorage.setItem('dash.fb', JSON.stringify(o)); location.reload();
    } catch { alert('That does not look like the firebaseConfig { … } block.'); }
  };
}

function friendly(e) {
  const c = e?.code || '';
  if (c === 'permission-denied') return 'This Google account may not read these requests. Use the Math\'s account (the email in the Firestore rules), or ask for the rules to be updated.';
  if (c.includes('unauthorized-domain')) return 'Firebase does not allow sign-in from this website yet: Authentication → Settings → Authorized domains → add gokakyaragallmathofficial.github.io.';
  if (c.includes('operation-not-allowed')) return 'Google sign-in is not switched on yet: Firebase → Authentication → Sign-in method → Google → Enable.';
  if (c.includes('api-key') || c.includes('invalid-api-key') || /API key/i.test(e?.message || '')) return 'Google refused the key for this website. Paste the Web app config below.';
  if (c.includes('popup')) return 'The sign-in window was closed or blocked. Allow pop-ups for this page and try again.';
  return e?.message || String(e);
}

async function privShow(page, force) {
  fb();
  if (!P.user) { signinCard(page); return; }
  host(page).innerHTML = '<div class="empty">Loading…</div>';
  try {
    if (page === 'prayers') await drawPrayers();
    if (page === 'sevapay') await drawSevaPay();
    if (page === 'annadana') await drawAnnadana(force);
    if (page === 'usage') await drawUsage(force);
  } catch (e) {
    if (e instanceof KeyProblem) throw e;
    host(page).innerHTML = `<div class="banner bad">${esc(friendly(e))}</div>`;
  }
}

async function load(coll) {
  const snap = await getDocs(query(collection(db, coll), where('ch', '==', ch())));
  const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  rows.sort((a, b) => (b.t?.toMillis?.() || 0) - (a.t?.toMillis?.() || 0));
  return rows;
}

const userLine = () => `<div class="row" style="align-items:center"><span class="soft" style="flex:1"><span>Signed in as</span> <span class="notr">${esc(P.user.email)}</span>${S.target === 'test' ? ' · <span>showing TEST requests</span>' : ''}</span>
  <button data-reload>↻ Reload</button><button data-gout>Sign out of Google</button></div>`;
function wireUser(page) {
  $('[data-reload]', host(page)).onclick = () => guard(() => privShow(page, true));
  $('[data-gout]', host(page)).onclick = () => guard(async () => { await fbSignOut(auth); });
}
function tabs(page, list) {
  return `<div class="tabs">${list.map(([k, n, c]) => `<button data-tab="${k}" class="${P.tab[page] === k ? 'on' : ''}">${n} <span>${c}</span></button>`).join('')}</div>`;
}
function wireTabs(page) {
  $$('[data-tab]', host(page)).forEach(b => b.onclick = () => { P.tab[page] = b.dataset.tab; privShow(page); });
}
const told = x => x.told ? '<span class="badge" style="background:var(--ok)">told ✓</span>'
  : x.toldAt ? '<span class="badge" style="background:var(--bad)">phone not reached</span>' : '';

/** Save the answer in Firestore, then start the form that tells only that phone (id only). */
async function answer(coll, id, fields, form, label) {
  if (!navigator.onLine) throw new Error('No internet connection. Nothing was sent: connect to the internet and try again.');
  const still = await getDoc(doc(db, coll, id));
  if (!still.exists()) { alert('The devotee deleted this request from their phone.'); privShow(S.page, true); return; }
  if (coll === 'prayers' && JSON.stringify(still.data().text) !== JSON.stringify((P.data.prayers || []).find(x => x.id === id)?.text ?? still.data().text)) {
    alert('The devotee edited this prayer just now. It was reloaded: please read it again.'); privShow(S.page, true); return;
  }
  await updateDoc(doc(db, coll, id), fields);
  await startForm(form, { id }, label);
}

// ---------------- 🙏 Prayers ----------------

const QUICK = ['🙏 ಗುರುಗಳ ಆಶೀರ್ವಾದ ಸದಾ ಇರಲಿ', '🙏 ನಿಮ್ಮ ಪ್ರಾರ್ಥನೆ ಗುರುಗಳ ಪಾದಕ್ಕೆ ಅರ್ಪಿಸಲಾಗಿದೆ', '🙏 गुरु का आशीर्वाद सदा रहे', '🙏 May Guru bless you always'];

async function drawPrayers() {
  const all = P.data.prayers = await load('prayers');
  const by = s => all.filter(x => (s === 'new' ? x.status === 'new' : s === 'answered' ? ['pooja', 'replied'].includes(x.status) : x.status === 'hidden'));
  const rows = by(P.tab.prayers);
  host('prayers').innerHTML = userLine() + tabs('prayers', [['new', 'New', by('new').length], ['answered', 'Answered', by('answered').length], ['hidden', 'Hidden', by('hidden').length]])
    + `<div class="list">${rows.map(x => `<div class="card" data-id="${esc(x.id)}"><div class="body">
        <div class="ptext">${esc(x.text)}</div>
        <div class="meta"><span>${esc(x.name || 'no name')}${x.town ? ' · ' + esc(x.town) : ''}</span><span>${esc(when(x.t))}</span>
          <span>${LANG_NAME[x.lang] || esc(x.lang)}</span>${x.notify ? '<span>wants to be told</span>' : ''}${x.edited ? `<span>✎ edited by the devotee ${esc(when(x.edited))}</span>` : ''}${told(x)}</div>
        ${x.status === 'pooja' ? '<div class="meta"><b>✓ Included in pooja</b></div>' : ''}
        ${x.status === 'replied' ? `<div class="reply">💬 ${esc(x.reply)}</div>` : ''}</div>
      <div class="actions">${x.status === 'new' ? '<button class="primary" data-pooja>✓ Included in pooja</button><button data-reply>💬 Reply</button><button data-hide>Hide</button>'
        : x.status === 'hidden' ? '<button data-unhide>Show again</button>' : (x.toldAt && !x.told) ? '<button data-retell>Tell again</button>' : ''}</div></div>`).join('')
      || '<div class="empty">Nothing here.</div>'}</div>`;
  wireUser('prayers'); wireTabs('prayers');
  $$('.card[data-id]', host('prayers')).forEach(card => {
    const x = all.find(y => y.id === card.dataset.id);
    const b = s => $(s, card);
    if (b('[data-pooja]')) b('[data-pooja]').onclick = () => guard(async () => {
      if (!liveOk('Mark as included in today\'s pooja and tell this devotee?')) return;
      await answer('prayers', x.id, { status: 'pooja', repliedAt: serverTimestamp() }, 'prayer', 'included in pooja');
      privShow('prayers');
    });
    if (b('[data-reply]')) b('[data-reply]').onclick = () => replyForm(x);
    if (b('[data-hide]')) b('[data-hide]').onclick = () => guard(async () => { await updateDoc(doc(db, 'prayers', x.id), { status: 'hidden' }); privShow('prayers'); });
    if (b('[data-unhide]')) b('[data-unhide]').onclick = () => guard(async () => { await updateDoc(doc(db, 'prayers', x.id), { status: 'new' }); privShow('prayers'); });
    if (b('[data-retell]')) b('[data-retell]').onclick = () => guard(() => startForm('prayer', { id: x.id }, 'tell again'));
  });
}

function replyForm(x) {
  const f = dialog(`<h2>💬 Reply${testTag()}</h2>
    <div class="ptext">${esc(x.text)}</div><div class="hint">${esc(x.name || 'no name')} · ${LANG_NAME[x.lang] || ''}</div>
    <div class="chips">${QUICK.map((q, i) => `<button type="button" data-q="${i}">${esc(q)}</button>`).join('')}</div>
    <label>Your reply (goes only to this devotee, as you type it)<textarea name="reply" maxlength="500"></textarea></label>`,
  form => {
    const reply = form.elements.reply.value.trim();
    if (!reply) return 'Type a reply first.';
    $('#dlg').close();
    guard(async () => { await answer('prayers', x.id, { status: 'replied', reply, repliedAt: serverTimestamp() }, 'prayer', 'reply'); privShow('prayers'); });
    return '';
  });
  $('#saveBtn').textContent = '📨 Send reply';
  $$('[data-q]', f).forEach(b => b.onclick = () => { f.elements.reply.value = QUICK[+b.dataset.q]; });
}

// ---------------- 🧾 Seva payments ----------------

async function nextReceipt(id) {
  const year = new Date(Date.now() + 5.5 * 3600e3).getUTCFullYear();
  const cref = doc(db, 'counters', `receipts-${ch()}-${year}`);
  return runTransaction(db, async tx => {
    const p = await tx.get(doc(db, 'seva_payments', id));
    if (p.data()?.status === 'received') return p.data().receipt;   // already done (two admins at once)
    const c = await tx.get(cref);
    const n = (c.exists() ? c.data().n || 0 : 0) + 1;
    const receipt = `${ch() === 'test' ? 'T' : 'R'}-${year}-${String(n).padStart(4, '0')}`;
    tx.set(cref, { n });
    tx.update(doc(db, 'seva_payments', id), { status: 'received', receipt, receivedAt: serverTimestamp() });
    return receipt;
  });
}

function csv(rows) {
  const cols = ['receipt', 'status', 'seva', 'name', 'amount', 'upiRef', 'lang', 'when'];
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const text = [cols.join(',')].concat(rows.map(x => cols.map(c => q(c === 'when' ? when(x.t) : x[c])).join(','))).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv' }));
  a.download = `seva-payments-${P.tab.sevapay}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
}

// A devotee who fixes a wrong UPI number sends a new entry; the old one stays. Same name, seva and amount,
// both waiting, a different number, sent within 3 days: the later one is the correction.
const tms = t => (t?.toMillis ? t.toMillis() : t?.toDate ? t.toDate().getTime() : t?.seconds ? t.seconds * 1000 : Date.parse(t) || 0);
function utrFixes(pending) {
  const newer = {}, older = {}, key = x => [String(x.name || '').trim().toLowerCase(), x.seva, x.amount].join('|');
  const groups = {};
  pending.forEach(x => (groups[key(x)] = groups[key(x)] || []).push(x));
  Object.values(groups).forEach(g => {
    g.sort((a, b) => tms(a.t) - tms(b.t));
    for (let i = 1; i < g.length; i++) {
      const a = g[i - 1], b = g[i];
      if (a.upiRef !== b.upiRef && tms(b.t) - tms(a.t) < 3 * 864e5 && !older[a.id]) { older[a.id] = b; newer[b.id] = a; }
    }
  });
  return { newer, older };
}

async function drawSevaPay() {
  const all = P.data.seva = await load('seva_payments');
  const by = s => all.filter(x => x.status === s);
  const rows = by(P.tab.sevapay);
  const fix = utrFixes(by('pending'));
  host('sevapay').innerHTML = userLine() + tabs('sevapay', [['pending', 'Pending', by('pending').length], ['received', 'Received', by('received').length], ['notfound', 'Not found', by('notfound').length]])
    + `<div class="row"><span class="soft" style="flex:1">Check each UPI reference in the bank app, then tap Received or Not found. Only that devotee is told.</span><button data-csv>⬇ CSV</button></div>`
    + `<div class="list">${rows.map(x => { const nw = fix.newer[x.id], od = fix.older[x.id]; return `<div class="card${od ? ' older' : ''}" data-id="${esc(x.id)}"><div class="body">
        <h4>${esc(x.sevaName || x.seva)} · ₹${esc(x.amount)} ${nw ? '<span class="tagc">🔁 UTR corrected</span>' : ''}${od ? '<span class="tago">older</span>' : ''}</h4>
        <div class="meta"><span>${x.name ? esc(x.name) : '<i>Name removed for privacy</i>'}</span>${x.upiRef ? `<span>UPI ref <b>${od ? `<s>${esc(x.upiRef)}</s>` : esc(x.upiRef)}</b></span>` : ''}<span>${esc(when(x.t))}</span>
          <span>${LANG_NAME[x.lang] || ''}</span>${x.receipt ? `<span>🧾 ${esc(x.receipt)}</span>` : ''}${told(x)}</div>
        ${nw ? `<div class="hint">Replaces ${esc(nw.upiRef)} sent at ${esc(when(nw.t))}</div>` : ''}
        ${od ? `<div class="hint">The same devotee sent a newer UPI number (${esc(od.upiRef)}) for this seva. Check the newer one first; this one will most likely be “Not found”.</div>` : ''}</div>
      <div class="actions">${x.status === 'pending' ? '<button class="primary" data-ok>✓ Received → receipt</button><button class="danger" data-nf>✗ Not found</button>'
        : x.status === 'received' ? `<button data-rc>🧾 Receipt</button>${(x.toldAt && !x.told) ? '<button data-retell>Tell again</button>' : ''}`
        : (x.toldAt && !x.told) ? '<button data-retell>Tell again</button>' : ''}</div></div>`; }).join('') || '<div class="empty">Nothing here.</div>'}</div>`;
  wireUser('sevapay'); wireTabs('sevapay');
  $('[data-csv]', host('sevapay')).onclick = () => csv(rows);
  $$('.card[data-id]', host('sevapay')).forEach(card => {
    const x = all.find(y => y.id === card.dataset.id);
    const b = s => $(s, card);
    if (b('[data-ok]')) b('[data-ok]').onclick = () => guard(async () => {
      if (!confirm(`₹${x.amount} with UPI reference ${x.upiRef} is in the bank account?\nThis gives the next receipt number and tells the devotee.`)) return;
      const r = await nextReceipt(x.id);
      await startForm('seva', { id: x.id }, `receipt ${r}`);
      privShow('sevapay');
      await receiptView({ ...x, status: 'received', receipt: r, receivedAt: new Date() });
    });
    if (b('[data-rc]')) b('[data-rc]').onclick = () => guard(() => receiptView(x));
    if (b('[data-nf]')) b('[data-nf]').onclick = () => guard(async () => {
      if (!confirm(`No payment with UPI reference ${x.upiRef}? The devotee is asked to check it and send it again.`)) return;
      await answer('seva_payments', x.id, { status: 'notfound', checkedAt: serverTimestamp() }, 'seva', 'not found');
      privShow('sevapay');
    });
    if (b('[data-retell]')) b('[data-retell]').onclick = () => guard(() => startForm('seva', { id: x.id }, 'tell again'));
  });
}

// ---------------- 🍚 Annadana ----------------

const day = ymd => new Date(ymd + 'T12:00:00').toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric', weekday: 'short' });

async function drawAnnadana(force) {
  const [all, pub, pays] = await Promise.all([load('annadana'), cload('annadana.json', force), load('seva_payments')]);
  P.data.anna = all;
  const paid = id => {
    const p = pays.filter(x => x.annadanaId === id);
    if (p.some(x => x.status === 'received')) return '<span class="badge" style="background:var(--ok)">✓ paid</span>';
    if (p.some(x => x.status === 'pending')) return '<span class="badge" style="background:#F9A825">payment to check</span>';
    return '<span class="badge" style="background:#9E9E9E">waiting for payment</span>';
  };
  const reqs = all.filter(x => x.status === 'new'), booked = all.filter(x => x.status === 'approved').sort((a, b) => a.date.localeCompare(b.date));
  const cancelled = all.filter(x => x.status === 'cancelled').sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const t = P.tab.annadana;
  let body = '';
  if (t === 'requests') {
    body = reqs.map(x => `<div class="card" data-id="${esc(x.id)}"><div class="body"><h4>${esc(day(x.date))}</h4>
        <div class="meta"><span>${esc(x.name)}</span><span>📞 ${esc(x.phone)}</span><span>${esc(when(x.t))}</span><span>${LANG_NAME[x.lang] || ''}</span></div>
        ${x.forWhom ? `<div class="meta">In whose name: <b>${esc(x.forWhom)}</b></div>` : ''}
        <div class="meta">${x.show ? '✓ may show the name in the app' : '✗ name not shown in the app'}</div>
        ${clash(pub, x.date) ? `<div class="banner bad">${esc(clash(pub, x.date))}</div>` : ''}</div>
      <div class="actions"><button class="primary" data-ok>✓ Approve</button><button class="danger" data-no>✗ Decline</button>
        <a href="tel:${esc(String(x.phone).replace(/[^+\d]/g, ''))}"><button type="button">📞 Call</button></a></div></div>`).join('') || '<div class="empty">No new requests.</div>';
  } else if (t === 'booked') {
    // 1.0: a devotee who deleted their details ("Delete my entries") cancels a booked day
    body = cancelled.map(x => `<div class="card" data-id="${esc(x.id)}"><div class="body"><h4>${esc(day(x.date))}
        <span class="badge" style="background:var(--bad)">cancelled by the devotee</span></h4>
        <div class="meta">The devotee deleted their details from the app. Free this day so others can book it.</div></div>
        <div class="actions"><button class="primary" data-free>Free this day</button></div></div>`).join('')
      + booked.map(x => {
      const p = (pub.booked || []).find(b => b.date === x.date) || {};
      return `<div class="card" data-id="${esc(x.id)}"><div class="body"><h4>${esc(day(x.date))} ${paid(x.id)}</h4>
        <div class="meta"><span>${esc(x.name)}</span><span>📞 ${esc(x.phone)}</span>${x.forWhom ? `<span>${esc(x.forWhom)}</span>` : ''}${told(x)}</div>
        <div class="meta">On the day: ${x.show ? `☑ shown in the 🔔 list` : '✗ name not shown (sponsor chose so)'}
          ${x.show ? `<label class="check" style="display:inline-flex;gap:4px;margin-left:10px"><input type="checkbox" data-notify ${p.notify ? 'checked' : ''}> notify everyone that morning</label>` : ''}</div></div>
        <div class="actions"><a href="tel:${esc(String(x.phone).replace(/[^+\d]/g, ''))}"><button type="button">📞 Call</button></a></div></div>`;
    }).join('') || '<div class="empty">No booked days yet.</div>';
  } else {
    body = `<div class="card"><div class="body"><form id="annaSet" class="pageedit">
      <label>Amount for one day (₹)<input type="number" name="amount" min="1" value="${esc(pub.amount)}"></label>
      <label>Blocked days (one per line: 2027-01-15 Guru Purnima)<textarea name="blocked" rows="6">${esc((pub.blocked || []).map(b => `${b.date} ${b.note || ''}`.trim()).join('\n'))}</textarea></label>
      <label class="check" style="flex-direction:row;display:flex;gap:6px"><input type="checkbox" name="showFeed" ${pub.showFeed !== false ? 'checked' : ''}> On the day, show “🍚 Today's annadana” in the 🔔 list (only when the sponsor allowed their name)</label>
      <div class="row"><button class="primary" type="submit">Save</button></div></form></div></div>`;
  }
  host('annadana').innerHTML = userLine() + tabs('annadana', [['requests', 'Requests', reqs.length], ['booked', 'Booked', booked.length + cancelled.length], ['settings', 'Settings', '']]) + `<div class="list">${body}</div>`;
  wireUser('annadana'); wireTabs('annadana');
  if (t === 'settings') $('#annaSet').onsubmit = ev => { ev.preventDefault(); guard(() => saveAnnaSettings(pub, ev.target)); };
  $$('.card[data-id]', host('annadana')).forEach(card => {
    const x = all.find(y => y.id === card.dataset.id);
    const b = s => $(s, card);
    if (b('[data-ok]')) b('[data-ok]').onclick = () => guard(() => approve(pub, x));
    if (b('[data-free]')) b('[data-free]').onclick = () => guard(() => freeDay(x));
    if (b('[data-no]')) b('[data-no]').onclick = () => guard(async () => {
      if (!confirm(`Decline ${day(x.date)} for ${x.name}? Only this devotee is told.`)) return;
      await answer('annadana', x.id, { status: 'declined', answeredAt: serverTimestamp() }, 'anna', `decline ${x.date}`);
      privShow('annadana');
    });
    if (b('[data-notify]')) b('[data-notify]').onchange = e => guard(async () => {
      const d = JSON.parse(JSON.stringify(pub));
      const bk = (d.booked || []).find(y => y.date === x.date);
      if (!bk) { alert('This day is not in the public calendar yet.'); return; }
      bk.notify = e.target.checked;
      await saveFile('annadana.json', d, `Annadana ${x.date}: notify everyone ${bk.notify ? 'on' : 'off'}`,
        bk.notify ? `On ${x.date} at 7 AM, send “🍚 Today's annadana” to every devotee?` : 'No notification to everyone on that day?');
    });
  });
}

function clash(pub, date) {
  if ((pub.blocked || []).some(b => b.date === date)) return 'This day is blocked.';
  if ((pub.booked || []).some(b => b.date === date)) return 'This day is already booked.';
  if (date < new Date().toISOString().slice(0, 10)) return 'This day has passed.';
  return '';
}

async function approve(pub, x) {
  const c = clash(pub, x.date);
  if (c) { alert(c); return; }
  if (!confirm(`Approve ${day(x.date)} for ${x.name}?\nOnly this devotee is told; the day turns red in the app${x.show ? ', with the name they allowed' : ''}.`)) return;
  if (!(await cfresh('annadana.json'))) return;
  await updateDoc(doc(db, 'annadana', x.id), { status: 'approved', answeredAt: serverTimestamp() });
  const d = JSON.parse(JSON.stringify(C.cache['annadana.json']));
  d.booked = (d.booked || []).filter(b => b.date !== x.date);
  d.booked.push({ date: x.date, show: !!x.show, notify: false, title: x.show ? String(x.forWhom || '').slice(0, 100) : '', by: x.show ? String(x.name || '').slice(0, 100) : '' });
  d.booked.sort((a, b) => a.date.localeCompare(b.date));
  await csave('file-set', { file: 'annadana.json', data: JSON.stringify(d) }, `Annadana: ${x.date} booked`);
  await startForm('anna', { id: x.id }, `approve ${x.date}`);
  privShow('annadana');
}

/** A cancelled booking: take the day out of the public calendar, then mark the request as done. */
async function freeDay(x) {
  if (!confirm(`Free ${day(x.date)}? The day turns free again in the app's annadana calendar.`)) return;
  if (!(await cfresh('annadana.json'))) return;
  const d = JSON.parse(JSON.stringify(C.cache['annadana.json']));
  const before = (d.booked || []).length;
  d.booked = (d.booked || []).filter(b => b.date !== x.date);
  if (d.booked.length !== before) await csave('file-set', { file: 'annadana.json', data: JSON.stringify(d) }, `Annadana: ${x.date} freed (cancelled by the devotee)`);
  await updateDoc(doc(db, 'annadana', x.id), { status: 'freed', answeredAt: serverTimestamp() });
  privShow('annadana', true);
}

async function saveAnnaSettings(pub, f) {
  const amount = parseInt(f.elements.amount.value, 10);
  if (!(amount > 0)) { alert('Give the amount.'); return; }
  const blocked = [];
  for (const line of f.elements.blocked.value.split('\n').map(l => l.trim()).filter(Boolean)) {
    const m = /^(\d{4}-\d{2}-\d{2})\s*(.*)$/.exec(line);
    if (!m) { alert(`“${line}” must start with a date like 2027-01-15.`); return; }
    if ((pub.booked || []).some(b => b.date === m[1])) { alert(`${m[1]} is already booked; it can't be blocked.`); return; }
    blocked.push({ date: m[1], note: m[2].slice(0, 60) });
  }
  const d = { ...JSON.parse(JSON.stringify(pub)), amount, blocked, showFeed: f.elements.showFeed.checked };
  if (JSON.stringify(d) === JSON.stringify(pub)) { alert('Nothing has changed.'); return; }
  await saveFile('annadana.json', d, 'Annadana settings', 'Save the annadana amount and blocked days to the app?');
}

// ---------------- 📊 Usage (v1.0) ----------------
// The devotee app sends one small total a day (only when "share usage" is on; no names, numbers or device
// ids). A job every 5 minutes adds them into stats/<ch>_<day> and groups crashes into crash_sigs/<ch>_<sig>.

const PAGE_NAME = {
  home: '🏠 Home', kavya_lahari: '📖 Kavya Lahari', kavyalahari: '📖 Kavya Lahari', kavya_sudha: '📖 Kavya Sudha',
  kavyasudha: '📖 Kavya Sudha', kavyamruta: '📖 Kavyamruta', guru_charitamruta: '📖 Guru Charitamruta',
  parampare: '📖 Parampare hadugalu', stuti: '📖 Stuti', panchang: '🗓 Panchang', japa: '📿 Japa mala',
  japamala: '📿 Japa mala', notices: '🔔 Notices', feed: '🔔 Notices', seva: '🙏 Seva booking', sevas: '🙏 Seva booking',
  prayer: '🙏 Prayer', prayers: '🙏 Prayer', annadana: '🍚 Annadana', utsava: '🎉 Utsava', patrike: '📰 Patrike',
  sankalpa: '✅ Parayana sankalpa', contact: '📞 Contact', about: 'ℹ️ About', nanna_bagge: 'ℹ️ About me',
  settings: '⚙️ Settings', search: '🔍 Search', favourites: '⭐ Favourites', favorites: '⭐ Favourites',
  videos: '▶️ Videos', story: '📖 Charitre', charitre: '📖 Charitre', blessings: '✨ Blessings', blessing: '✨ Blessings',
  announcement: '📢 Announcement', seva_booking: '🙏 Seva booking', seva_pay: '💳 Seva payment', vamshavali: '🌳 Vamshavali',
  audio: '🎧 Audio', family: '👪 Family', songs: '🎵 Songs',
};
const pageName = k => PAGE_NAME[k] || k.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
const BOOK_OF = { KavyaLahari: 'KavyaLahari.json', KavyaSudha: 'KavyaSudha.json', Kavyamruta: 'Kavyamruta.json',
  GuruCharitamruta: 'GuruCharitamruta.json', ParampareHadugalu: 'ParampareHadugalu.json', Stuti: 'Stuti.json' };
const istDay = (back = 0) => new Date(Date.now() + 5.5 * 3600e3 - back * 864e5).toISOString().slice(0, 10);
const fmt = n => Number(n || 0).toLocaleString('en-IN');
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const SEEN_KEY = () => `dash.crashSeen.${ch()}`;

/** Totals of the stats documents of days [from, to]. */
function sumStats(rows, from, to) {
  const t = { phones: 0, opens: 0, notifOpen: 0, crashes: 0, pages: {}, songs: {}, langs: {}, vers: {}, days: {} };
  for (const r of rows) {
    if (!r.day || r.day < from || r.day > to) continue;
    for (const k of ['phones', 'opens', 'notifOpen', 'crashes']) t[k] += Number(r[k] || 0);
    for (const k of ['pages', 'songs', 'langs', 'vers'])
      for (const [kk, v] of Object.entries(r[k] || {})) t[k][kk] = (t[k][kk] || 0) + Number(v || 0);
    t.days[r.day] = Number(r.phones || 0);
  }
  return t;
}
const top = (m, n) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n);
const trend = (now, before) => (!before ? '' : now >= before
  ? `<div class="up">▲ ${pct(now - before, before)}% <span>vs the days before</span></div>`
  : `<div class="down">▼ ${pct(before - now, before)}% <span>vs the days before</span></div>`);

async function songTitle(key) {
  // "KavyaLahari_json#12" (dots become _ in Firestore) → the song's title
  const [book, id] = key.replace(/_json#/, '.json#').split('.json#');
  const file = BOOK_OF[book] || `${book}.json`;
  try {
    const list = await cload(file);
    const s = (Array.isArray(list) ? list : []).find(x => String(x.id) === id);
    if (s) return `${s.songTitle || s.songTitleEng}`;
  } catch { /* book not found */ }
  return `${book} #${id}`;
}

async function drawUsage(force) {
  const [stats, sigs] = await Promise.all([load('stats'), load('crash_sigs')]);
  P.data.usage = { stats, sigs };
  const span = P.tab.usage === '1' ? 1 : P.tab.usage === '30' ? 30 : 7;
  const to = istDay(1), from = istDay(span), pto = istDay(span + 1), pfrom = istDay(2 * span);
  const t = sumStats(stats, from, to), prev = sumStats(stats, pfrom, pto);
  const avg = Math.round(t.phones / span), pavg = Math.round(prev.phones / span);
  const openSigs = sigs.filter(x => !x.fixed && String(x.last || '').slice(0, 10) >= from)
    .sort((a, b) => Number(b.count || 0) - Number(a.count || 0));
  const crashCount = openSigs.reduce((a, x) => a + Number(x.count || 0), 0) || t.crashes;
  const crashPhones = new Set(openSigs.flatMap(x => x.models || [])).size;
  const crashFree = t.opens ? Math.max(0, 100 - (100 * crashCount) / t.opens).toFixed(1) : '100';
  const pages = top(t.pages, 24), pmax = pages[0]?.[1] || 1;
  const songs = await Promise.all(top(t.songs, 5).map(async ([k, n]) => [await songTitle(k), n]));
  const days = []; for (let i = Math.min(span, 14); i >= 1; i--) days.push(istDay(i));
  const dmax = Math.max(1, ...days.map(d => t.days[d] || 0));
  const langTotal = Object.values(t.langs).reduce((a, b) => a + b, 0), verTotal = Object.values(t.vers).reduce((a, b) => a + b, 0);
  const share = (m, total, names) => top(m, 6).map(([k, n]) => `<div class="ubar"><span>${esc(names?.[k] || k)}</span>
      <i><b style="width:${pct(n, total)}%"></b></i><em>${pct(n, total)}%</em></div>`).join('') || '<div class="hint">No numbers yet.</div>';
  const nothing = !Object.keys(t.days).length;
  host('usage').innerHTML = userLine()
    + `<h3 style="margin:8px 0">📊 <span>Usage</span> · <span>${S.target === 'test' ? 'Test app' : 'Live app'}</span></h3>
       <div><div class="tabs">${[['1', 'Yesterday'], ['7', '7 days'], ['30', '30 days']].map(([k, n]) =>
         `<button data-tab="${k}" class="${P.tab.usage === k ? 'on' : ''}">${n}</button>`).join('')}</div></div>`
    + (nothing ? `<div class="banner">No numbers for these days yet. Phones send one total a day, so yesterday's numbers come in today.</div>` : '')
    + `<div class="kpis">
        <div class="kpi"><b>${fmt(avg)}</b><span>Phones a day that opened the app${span > 1 ? ' (average)' : ''}</span>${trend(avg, pavg)}</div>
        <div class="kpi"><b>${fmt(t.opens)}</b><span>Page opens</span>${trend(t.opens, prev.opens)}</div>
        <div class="kpi"><b>${pct(t.notifOpen, t.phones)}%</b><span>Opened the panchang notification</span></div>
        <div class="kpi${crashCount ? ' bad' : ''}" data-go-crash><b>${fmt(crashCount)}</b><span><span>Crashes</span>${crashPhones ? ` · <span>Phone models</span> ${crashPhones}` : ''}</span>
          <div class="${crashCount ? 'down' : 'up'}">${crashFree}% <span>crash-free</span></div></div></div>`
    + `<div class="card"><div class="body"><h4>Most-opened pages</h4>
        ${pages.map(([k, n], i) => `<div class="ubar wide${i >= 6 ? ' more' : ''}"${i >= 6 ? ' hidden' : ''}><span>${esc(pageName(k))}</span><i><b style="width:${pct(n, pmax)}%"></b></i><em>${fmt(n)}</em></div>`).join('') || '<div class="hint">No numbers yet.</div>'}
        ${pages.length > 6 ? `<a href="#" data-allpages><span>Show all pages</span> (${pages.length}) ›</a>` : ''}</div></div>`
    + `<div class="ugrid">
        <div class="card"><div class="body"><h4>Phones per day</h4><div class="cols-chart">${days.map(d => `<div title="${d}: ${t.days[d] || 0}">
          <i style="height:${Math.round((100 * (t.days[d] || 0)) / dmax)}%"></i><span>${span > 7 ? d.slice(8) : new Date(d + 'T12:00:00').toLocaleDateString(dateLocale(), { weekday: 'short' })}</span></div>`).join('')}</div></div></div>
        <div class="card"><div class="body"><h4>Most-read songs</h4>${songs.map(([n, c]) => `<div class="srow2"><span>${esc(n)}</span><em>${fmt(c)}</em></div>`).join('') || '<div class="hint">No numbers yet.</div>'}</div></div>
        <div class="card"><div class="body"><h4>Language</h4>${share(t.langs, langTotal, LANG_NAME)}</div></div>
        <div class="card"><div class="body"><h4>App version</h4>${share(t.vers, verTotal)}</div></div></div>`
    + `<div class="card crashes" id="crashCard"><div class="body"><h4>🐞 <span>${span === 1 ? 'Crashes yesterday' : 'Crashes, last days:'}</span>${span === 1 ? '' : ` ${span}`}</h4>
        ${openSigs.map(x => `<div class="crow" data-sig="${esc(x.sig || x.id)}"><div><b class="n">${fmt(x.count)}×</b> ${esc(pageName(String(x.page || '?')))} · ${esc(String(x.error || '').slice(0, 90))}
          <div class="hint">v${esc(x.ver || '?')} · Android ${esc(x.android || '?')} · ${esc((x.models || []).join(', '))} · last ${esc(when(x.last))}</div></div>
          <div class="actions"><button data-copy>Copy for developer</button><button data-fixed>✓ Mark fixed</button></div></div>`).join('')
          || '<div class="hint">No crashes. 🙏</div>'}
        <a href="https://console.firebase.google.com/project/${esc(DEFAULT_CONFIG.projectId)}/crashlytics" target="_blank" rel="noopener">Open full crash details (Firebase Crashlytics) ↗</a></div></div>`
    + `<p class="hint">Counts only: no names, phone numbers, seva details or typed text. Phones that switched sharing off are not counted.
       Updated once a day. The Test / Live switch at the top keeps test phones separate.</p>`;
  wireUser('usage'); wireTabs('usage');
  const h = host('usage');
  const all = $('[data-allpages]', h);
  if (all) all.onclick = e => { e.preventDefault(); $$('.ubar.more', h).forEach(x => { x.hidden = false; }); all.remove(); };
  $('[data-go-crash]', h).onclick = () => $('#crashCard').scrollIntoView({ behavior: 'smooth' });
  $$('.crow', h).forEach(row => {
    const x = openSigs.find(y => (y.sig || y.id) === row.dataset.sig);
    $('[data-copy]', row).onclick = () => guard(async () => {
      const text = `Crash in the devotee app (${ch()})\nPage: ${x.page}\nError: ${x.error}\nVersion: ${x.ver} · Android ${x.android}\n`
        + `Phones: ${(x.models || []).join(', ')}\nTimes: ${x.count} · first ${x.first} · last ${x.last}\nSignature: ${x.sig || x.id}`;
      try { await navigator.clipboard.writeText(text); } catch { prompt('Copy this:', text); return; }
      alert('Copied. Paste it to the developer.');
    });
    $('[data-fixed]', row).onclick = () => guard(async () => {
      if (!confirm('Mark this crash as fixed? If it happens again on a phone, you get a new alert.')) return;
      await updateDoc(doc(db, 'crash_sigs', x.id), { fixed: true, fixedAt: serverTimestamp() });
      privShow('usage');
    });
  });
  localStorage.setItem(SEEN_KEY(), new Date().toISOString());   // the red number on Home starts again from now
}

/** How many crash kinds came (or came back) since the admin last opened 📊 Usage on this device. */
async function newCrashes() {
  fb();
  if (!P.user) return 0;
  const seen = localStorage.getItem(SEEN_KEY()) || '';
  const sigs = await load('crash_sigs');
  return sigs.filter(x => !x.fixed && (!seen || Date.parse(x.last || 0) > Date.parse(seen))).length;
}
window.newCrashes = newCrashes;

// ---------------- wiring into the dashboard ----------------

window.privShow = privShow;
window.PRIVATE_PAGES = PRIVATE_PAGES;
if (PRIVATE_PAGES.includes(S.page)) privShow(S.page);
