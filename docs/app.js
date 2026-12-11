/* Admin dashboard for the Math's app. It only READS this repository and STARTS the checked
   GitHub forms (workflows); every change is checked and saved by those forms. Nothing is stored
   anywhere except the access key, on this device. */
'use strict';

const OWNER = 'gokakyaragallmathofficial';
const REPO = 'shankaranandamrutam-content';
const API = `https://api.github.com/repos/${OWNER}/${REPO}`;
const RAW_IMG = `https://raw.githubusercontent.com/${OWNER}/${REPO}/main/announcements/`;
const KEY_NAME = 'Math admin dashboard';
const RENEW_URL = 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({
  name: KEY_NAME,
  description: 'Admin dashboard: starts the announcement and Nudimuttu forms of shankaranandamrutam-content',
  target_name: OWNER, expires_in: '366', actions: 'write', contents: 'read',
}).toString();
const WARN_DAYS = 14;
const TITLE_MAX = 120, MESSAGE_MAX = 5000, MAX_LINKS = 10;
const DAY = 86400000;
const PHOTO_EXT = /\.(jpe?g|png|webp)$/i;

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const S = {
  key: localStorage.getItem('dash.key') || '',
  expiry: localStorage.getItem('dash.expiry') || '',
  target: localStorage.getItem('dash.target') || 'live',
  page: 'ann', tab: 'live',
  ann: null, nudi: null, photos: [], runs: [], open: null,
};
const root = () => (S.target === 'test' ? 'test/' : '');

// ---------------- GitHub ----------------

class KeyProblem extends Error {}

async function gh(path, opts = {}) {
  const r = await fetch(path.startsWith('http') ? path : API + path, {
    cache: 'no-store', ...opts,
    headers: {
      Authorization: `Bearer ${S.key}`, 'X-GitHub-Api-Version': '2022-11-28',
      Accept: opts.accept || 'application/vnd.github+json',
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  if (r.status === 401) throw new KeyProblem(keyMessage());
  return r;
}

function keyMessage() {
  const d = daysLeft();
  if (d !== null && d < 0) return `Your access key expired on ${fmtDay(S.expiry)}.`;
  return 'GitHub did not accept the access key (it may be wrong, deleted or expired).';
}

async function readText(path) {
  const r = await gh(`/contents/${path}?ref=main`, { accept: 'application/vnd.github.raw+json' });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Could not read ${path} (HTTP ${r.status})`);
  return r.text();
}
async function readJSON(path, fallback) {
  const t = await readText(path);
  if (t === null) return fallback;
  try { return JSON.parse(t); } catch { return fallback; }
}
async function listDir(path) {
  const r = await gh(`/contents/${path}?ref=main`);
  if (r.status === 404) return [];
  if (!r.ok) throw new Error(`Could not read ${path} (HTTP ${r.status})`);
  return r.json();
}

// ---------------- key, expiry, banner ----------------

function daysLeft() {
  if (!S.expiry) return null;
  const end = new Date(S.expiry + 'T23:59:59');
  return Math.floor((end - Date.now()) / DAY);
}
function fmtDay(ymd) {
  if (!ymd) return '';
  return new Date(ymd + 'T12:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
function plusDays(n) {
  const d = new Date(Date.now() + n * DAY);
  return d.toISOString().slice(0, 10);
}

function banner() {
  const b = $('#banner');
  const d = daysLeft();
  if (!S.key || d === null || d > WARN_DAYS) { b.hidden = true; return; }
  b.hidden = false;
  b.className = 'banner' + (d < 0 ? ' bad' : '');
  b.innerHTML = (d < 0
    ? `<b>The access key expired on ${esc(fmtDay(S.expiry))}.</b> Only this dashboard has stopped: the app, notifications and the GitHub forms keep working.`
    : `<b>The access key expires in ${d} day${d === 1 ? '' : 's'}</b> (${esc(fmtDay(S.expiry))}).`)
    + ` <a href="${RENEW_URL}" target="_blank" rel="noopener"><button>Renew</button></a>`
    + ` <button id="pasteNew">Paste the new key</button>`;
  $('#pasteNew').onclick = () => { showSignin('Paste the new key from GitHub.'); };
}

function showSignin(msg, bad) {
  for (const id of ['ann', 'nudi']) $('#' + id).hidden = true;
  $('#nav').hidden = true; $('#who').hidden = true;
  $('#signin').hidden = false;
  $('#makeKey').href = RENEW_URL;
  $('#expiry').value = S.expiry && daysLeft() >= 0 ? S.expiry : plusDays(366);
  $('#key').value = '';
  const m = $('#signinMsg');
  m.textContent = msg || '';
  m.className = 'msg' + (bad ? ' bad' : '');
  if (bad && /expired/.test(msg)) {
    m.innerHTML = esc(msg) + ' Only this dashboard has stopped: the app, notifications and the GitHub forms keep working. '
      + `<a href="${RENEW_URL}" target="_blank" rel="noopener">Make a new key</a>, then paste it here.`;
  }
}

async function signIn() {
  const key = $('#key').value.trim();
  const exp = $('#expiry').value;
  const m = $('#signinMsg');
  m.className = 'msg'; m.textContent = 'Checking…';
  if (!key) { m.className = 'msg bad'; m.textContent = 'Paste the key first.'; return; }
  if (!exp) { m.className = 'msg bad'; m.textContent = 'Fill in the date the key expires (GitHub shows it after making the key).'; return; }
  if (exp < new Date().toISOString().slice(0, 10)) { m.className = 'msg bad'; m.textContent = 'That date has already passed; the key would not work.'; return; }
  const old = S.key; S.key = key;
  try {
    let r = await gh('');
    if (r.status === 404) throw new Error('This key cannot see shankaranandamrutam-content. On GitHub, under Repository access, choose “Only select repositories” and pick it.');
    if (!r.ok) throw new Error(`GitHub answered ${r.status}.`);
    r = await gh('/contents/announcements?ref=main');
    if (r.status === 403 || r.status === 404) throw new Error('The key needs “Contents: Read-only”.');
    r = await gh('/actions/workflows?per_page=1');
    if (!r.ok) throw new Error('The key needs “Actions: Read and write”.');
  } catch (e) {
    S.key = old;
    m.className = 'msg bad';
    m.textContent = e instanceof KeyProblem ? 'GitHub did not accept this key. Copy it again (it starts with github_pat_).' : e.message;
    return;
  }
  localStorage.setItem('dash.key', key);
  localStorage.setItem('dash.expiry', exp);
  S.expiry = exp;
  start();
}

function signOut() {
  localStorage.removeItem('dash.key');
  S.key = '';
  showSignin('Signed out. The key is no longer kept on this device.');
}

// One tap only: while a button's action is still running, more taps on it do nothing.
let lastBtn = null;
document.addEventListener('click', e => { lastBtn = e.target.closest ? e.target.closest('button') : null; setTimeout(() => { lastBtn = null; }, 0); }, true);
const busyBtns = new WeakSet();
async function guard(fn) {
  const b = lastBtn; lastBtn = null;
  if (b && busyBtns.has(b)) return;
  if (b) { busyBtns.add(b); b.classList.add('busy'); }
  try { return await guardRun(fn); } finally { if (b) { busyBtns.delete(b); b.classList.remove('busy'); } }
}
async function guardRun(fn) {
  if (!navigator.onLine) { toast('No internet connection. Nothing was sent: connect to the internet and try again.', true); return; }
  try { return await fn(); } catch (e) {
    if (!navigator.onLine || e instanceof TypeError && /fetch/i.test(e.message)) { toast('No internet connection. Nothing was sent: connect to the internet and try again.', true); return; }
    if (e instanceof KeyProblem) { showSignin(e.message, true); banner(); return; }
    toast(e.message || String(e), true);
  }
}

function toast(text, bad) {
  const host = $(`#${S.page} .runs`) || $('#runs');
  const el = document.createElement('div');
  el.className = 'run ' + (bad ? 'bad' : 'ok');
  el.innerHTML = `<div class="st">${bad ? '✗' : 'ℹ'} ${esc(text)}</div>`;
  host.prepend(el);
}

// ---------------- running a form ----------------

const WF = {
  send: ['announcement-send.yml', 'Send'], edit: ['announcement-edit.yml', 'Edit'],
  remove: ['announcement-remove.yml', 'Remove'], attend: ['announcement-attend.yml', 'Attend counts'],
  nadd: ['nudimuttu-add.yml', 'Add link'], nedit: ['nudimuttu-edit.yml', 'Replace link'],
  norder: ['nudimuttu-reorder.yml', 'Reorder'], nremove: ['nudimuttu-remove.yml', 'Remove link'],
  nbulk: ['nudimuttu-bulk.yml', 'Bulk paste'],
  content: ['content.yml', 'Save'],
  prayer: ['prayer-reply.yml', 'Prayer'], seva: ['seva-told.yml', 'Seva payment'], anna: ['annadana-told.yml', 'Annadana'],
};

async function startForm(kind, inputs, label) {
  const [file, verb] = WF[kind];
  const rid = Math.random().toString(36).slice(2, 8);
  const clean = {};
  for (const [k, v] of Object.entries(inputs)) if (v !== undefined && v !== null) clean[k] = String(v);
  clean.target = S.target; clean.request_id = rid;
  const run = { kind, file, rid, label: `${verb}: ${label}`, status: 'starting', target: S.target, at: Date.now() };
  S.runs.unshift(run); drawRuns();
  const r = await gh(`/actions/workflows/${file}/dispatches`, {
    method: 'POST', body: JSON.stringify({ ref: 'main', inputs: clean, return_run_details: true }),
  });
  if (r.status === 403 || r.status === 404) {
    run.status = 'failed'; run.why = 'The key may not start forms: it needs “Actions: Read and write”.'; drawRuns(); return;
  }
  if (!r.ok) {
    run.status = 'failed'; run.why = `GitHub refused to start it (HTTP ${r.status}): ${(await r.text()).slice(0, 200)}`; drawRuns(); return;
  }
  if (r.status === 200) {
    try { const j = await r.json(); run.id = j.workflow_run_id || j.id; run.url = j.html_url; } catch { /* 204 */ }
  }
  run.status = 'running'; drawRuns();
  track(run);
}

function decodeResult(name) {
  const i = name.indexOf('-');
  const kind = name.slice(0, i), code = name.slice(i + 1).replace(/-/g, '+').replace(/_/g, '/');
  try {
    const bytes = Uint8Array.from(atob(code + '==='.slice((code.length + 3) % 4)), c => c.charCodeAt(0));
    return { ok: kind === 'ok', ...JSON.parse(new TextDecoder().decode(bytes)) };
  } catch { return null; }
}

async function track(run) {
  for (let i = 0; i < 400; i++) {
    await sleep(i < 5 ? 3000 : 5000);
    try {
      if (!run.id) {
        const r = await gh(`/actions/workflows/${run.file}/runs?event=workflow_dispatch&per_page=15`);
        if (r.ok) {
          const hit = (await r.json()).workflow_runs.find(w => (w.display_title || '').includes(run.rid));
          if (hit) { run.id = hit.id; run.url = hit.html_url; }
        }
        continue;
      }
      const r = await gh(`/actions/runs/${run.id}`);
      if (!r.ok) continue;
      const w = await r.json();
      run.url = w.html_url;
      if (w.status !== 'completed') { run.status = 'running'; drawRuns(); continue; }
      const arts = await (await gh(`/actions/runs/${run.id}/artifacts`)).json();
      const res = (arts.artifacts || []).map(a => decodeResult(a.name)).find(Boolean);
      if (w.conclusion === 'success') {
        run.status = 'done'; run.why = res ? res.message : '';
      } else {
        run.status = 'failed';
        run.why = res ? res.message : await failedStep(run.id, w.conclusion);
      }
      drawRuns();
      await reload(true);
      return;
    } catch (e) {
      if (e instanceof KeyProblem) { run.status = 'failed'; run.why = e.message; drawRuns(); return; }
    }
  }
}

async function failedStep(id, conclusion) {
  try {
    const j = await (await gh(`/actions/runs/${id}/jobs`)).json();
    for (const job of j.jobs || []) for (const s of job.steps || []) {
      if (s.conclusion === 'failure') return `Stopped at “${s.name}”. Open the run for details.`;
    }
  } catch { /* fall through */ }
  return conclusion === 'cancelled' ? 'It was cancelled.' : 'It did not finish. Open the run for details.';
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

function drawRuns() {
  const html = S.runs.length ? S.runs.map(r => {
    const cls = r.status === 'done' ? 'ok' : r.status === 'failed' ? 'bad' : '';
    const st = r.status === 'done' ? '✓ Done' : r.status === 'failed' ? '✗ Failed' : r.status === 'starting' ? '… Starting' : '⏳ Running';
    return `<div class="run ${cls}"><div class="st">${st}${r.target === 'test' ? ' · test' : ''}</div>
      <div>${esc(r.label)}</div>
      ${r.why ? `<div class="why">${esc(r.why)}</div>` : ''}
      ${r.url ? `<div class="hint"><a href="${esc(r.url)}" target="_blank" rel="noopener">Open the run</a></div>` : ''}</div>`;
  }).join('') : '<p class="soft">Changes you start appear here.</p>';
  $$('.runs').forEach(el => { el.innerHTML = html; });
}

// ---------------- announcements: data ----------------

function sentAt(a) {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/.exec(a.id || '');
  if (m) return Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+05:30`);
  return a.sent ? Date.parse(a.sent + 'T12:00:00+05:30') : Date.now();
}
const dayStart = ymd => (/^\d{4}-\d{2}-\d{2}$/.test(ymd || '') ? Date.parse(ymd + 'T00:00:00+05:30') : null);
function until(a) {
  if (Number.isInteger(a.days) && a.days > 0) return sentAt(a) + a.days * DAY;
  const base = dayStart(a.date) ?? dayStart(a.sent) ?? sentAt(a);
  return base + 31 * DAY;
}
const fmtTime = t => new Date(t).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtDate = ymd => new Date(ymd + 'T12:00:00+05:30').toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

async function loadFiles(dir) {
  const files = (await listDir(dir)).filter(f => f.name.endsWith('.json'));
  const out = await Promise.all(files.map(f => readJSON(`${dir}/${f.name}`, null)));
  return out.filter(a => a && a.id).sort((x, y) => y.id.localeCompare(x.id));
}

async function loadAnn() {
  const [state, items, archived, photos, attend] = await Promise.all([
    readJSON(`${root()}announcements/state.json`, { seq: 0 }),
    loadFiles(`${root()}announcements/items`),
    loadFiles(`${root()}announcements/archive`),
    listDir('announcements'),
    readJSON(`${root()}announcements/attend.json`, { counts: {} }),
  ]);
  S.attend = attend || { counts: {} };
  const now = Date.now();
  S.ann = {
    seq: state.seq || 0,
    live: items.filter(a => until(a) >= now),
    ended: items.filter(a => until(a) < now),
    archived,
  };
  S.photos = photos.filter(f => PHOTO_EXT.test(f.name)).map(f => f.name);
}

async function annSeq() {
  return ((await readJSON(`${root()}announcements/state.json`, { seq: 0 })).seq) || 0;
}

/** Before a change: if someone else saved meanwhile, reload and say so. */
async function freshAnn() {
  const seq = await annSeq();
  if (seq === S.ann.seq) return true;
  await loadAnn(); drawAnn();
  toast('Someone else changed the announcements just now. The list was reloaded: please check and save again.', true);
  return false;
}

function drawAnn() {
  if (!S.ann) return;
  for (const t of ['live', 'ended', 'archived']) $(`#annTabs [data-tab=${t}] span`).textContent = `(${S.ann[t].length})`;
  $$('#annTabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
  const rows = S.ann[S.tab];
  const list = $('#annList');
  if (!rows.length) {
    list.innerHTML = `<div class="empty">${{ live: 'No live announcements.', ended: 'No ended announcements.', archived: 'Nothing archived.' }[S.tab]}</div>`;
    return;
  }
  list.innerHTML = rows.map(a => {
    const img = a.image ? `<img class="thumb" src="${RAW_IMG + encodeURIComponent(a.image)}" alt="">` : '';
    const meta = [
      `<span>ID <b>${esc(a.id)}</b></span>`,
      `<span>Sent ${esc(fmtTime(sentAt(a)))}</span>`,
      a.date ? `<span>📅 ${esc(a.date)}</span>` : '',
      S.tab === 'archived' ? `<span>Archived ${esc((a.archived || '').slice(0, 10))}${a.archived_by ? ' by ' + esc(a.archived_by) : ''}</span>`
        : `<span>${S.tab === 'ended' ? 'Ended' : 'Ends'} ${esc(fmtTime(until(a)))}</span>`,
      a.edited ? `<span>✏️ Edited ${esc(fmtTime(Date.parse(a.edited)))}${a.edited_by ? ' by ' + esc(a.edited_by) : ''}</span>` : '',
    ].join('');
    const att = a.attend ? attendLine(a) : '';
    const btns = S.tab === 'archived' ? '' : `<div class="actions">
        <button data-edit="${esc(a.id)}">Edit</button>
        <button class="danger" data-remove="${esc(a.id)}">Remove</button></div>`;
    return `<div class="card">${img}<div class="body"><h4>📢 ${esc(a.title)}</h4>
      <div class="msgtxt">${esc(a.message)}</div><div class="meta">${meta}</div>${att}</div>${btns}</div>`;
  }).join('');
  $$('[data-attend]', list).forEach(b => b.onclick = () => guard(() => startForm('attend', {}, 'add up the answers')));
  $$('[data-edit]', list).forEach(b => b.onclick = () => guard(() => annForm(b.dataset.edit)));
  $$('[data-remove]', list).forEach(b => b.onclick = () => guard(() => removeAnn(b.dataset.remove)));
}

/** Admin only: the devotees' "🙋 I'll attend" answers, added up by the Attend counts form (also every 6 hours). */
function attendLine(a) {
  const c = (S.attend && S.attend.counts || {})[a.id];
  const when = S.attend && S.attend.updated ? ` <span class="soft">· counted ${esc(fmtTime(Date.parse(S.attend.updated)))}</span>` : '';
  const body = c ? `🙋 <b>${c.people}</b> coming <span class="soft">(${c.yes} phones)</span> · <b>${c.maybePeople}</b> maybe · ${c.no} not coming · <b>~${c.plates}</b> plates`
                 : '🙋 No answers counted yet';
  return `<div class="attend">${body}${when} <button class="small" data-attend>🔄 Refresh counts</button>
    <div class="hint">${a.show_count ? '👁 Devotees see the number of people coming.' : 'Only you see these numbers.'} Plates = coming + half of maybe + 10% spare.</div></div>`;
}

// ---------------- announcements: create / edit / remove ----------------

function find(id) {
  return [...S.ann.live, ...S.ann.ended].find(a => a.id === id);
}

async function annForm(id) {
  if (id && !(await freshAnn())) return;
  const a = id ? find(id) : null;
  if (id && !a) { toast(`Announcement ${id} is no longer there.`, true); return; }
  const photoOpts = ['<option value="">No photo</option>', ...S.photos.map(p => `<option ${a && a.image === p ? 'selected' : ''}>${esc(p)}</option>`)].join('');
  const f = $('#dlgForm');
  f.innerHTML = `<h2>${a ? 'Edit announcement ' + esc(a.id) : 'New announcement'}${S.target === 'test' ? ' (test)' : ''}</h2>
    <div class="grid"><div>
      <label>Title<input type="text" name="title" maxlength="${TITLE_MAX + 20}" value="${esc(a ? a.title : '')}"><span class="count" data-for="title"></span></label>
      <label>Message <span class="hint">A new line starts a new paragraph.</span>
        <textarea name="message">${esc(a ? a.message : '')}</textarea><span class="count" data-for="message"></span></label>
      <label>Event date (optional: reminders a week and a day before, 8 am)<input type="date" name="date" value="${esc(a ? a.date : '')}" min="${new Date().toISOString().slice(0, 10)}"></label>
      ${a ? `<label class="check"><input type="checkbox" name="clearDate"> Clear event date</label>` : ''}
      <label class="check" id="attendRow"><input type="checkbox" name="attend" ${a && a.attend ? 'checked' : ''}> Show 🙋 “I'll attend” button <span class="hint">(for prasada count; needs an event date; closes after that day. Only you see the totals, unless you tick the box below.)</span></label>
      <label class="check" id="showCountRow"><input type="checkbox" name="showCount" ${a && a.show_count ? 'checked' : ''}> Show the number of people coming in the app <span class="hint">(devotees see “🙋 N people coming”; updated every 3 hours or when you tap 🔄 Refresh counts)</span></label>
      <label>Show for (days, optional, 1–365${a ? ', counted from when it was sent' : ''})<input type="number" name="days" min="1" max="365" value="${esc(a && a.days ? a.days : '')}"></label>
      <label>Photo (optional) <span class="hint">To add a new one, <a href="https://github.com/${OWNER}/${REPO}/upload/main/announcements" target="_blank" rel="noopener">upload it on GitHub</a>, then reopen this form.</span>
        <select name="photo">${photoOpts}</select></label>
      ${a ? `<label class="check"><input type="checkbox" name="notify"> Notify again <span class="hint">(send the updated announcement as a new notification)</span></label>`
          : `<label class="check"><input type="checkbox" name="notify" checked> Notify devotees <span class="hint">(untick to save silently: it still shows in the app)</span></label>`}
      ${a ? `<p class="hint">Only what you change is saved. The app shows “Edited · date, time”.</p>` : ''}
      <div class="err"></div>
      <div class="buttons"><button value="cancel" formnovalidate>Cancel</button><button class="primary" id="saveBtn" value="default">${a ? 'Save changes' : 'Send to everyone'}</button></div>
    </div>
    <div><div class="phone"><div class="notif" id="pvNotif"></div><div class="bar">🔔</div><div class="pv" id="pv"></div></div></div></div>`;
  const val = () => ({
    title: f.title.value.trim(), message: f.message.value.replace(/\r/g, '').trim(), date: f.date.value,
    days: f.days.value.trim(), photo: f.photo.value, clearDate: f.clearDate ? f.clearDate.checked : false,
    notify: f.notify.checked, attend: f.attend.checked, showCount: f.attend.checked && f.showCount.checked,
  });
  const preview = () => {
    const v = val();
    $$('.count', f).forEach(c => {
      const n = (v[c.dataset.for] || '').length, max = c.dataset.for === 'title' ? TITLE_MAX : MESSAGE_MAX;
      c.textContent = `${n} / ${max}`; c.classList.toggle('over', n > max);
    });
    const date = v.clearDate ? '' : v.date;
    const sent = a ? sentAt(a) : Date.now();
    const days = parseInt(v.days, 10);
    const end = days >= 1 && days <= 365 ? sent + days * DAY : (dayStart(date) ?? sent) + 31 * DAY;
    f.attend.disabled = !date; $('#attendRow').classList.toggle('off', !date);
    f.showCount.disabled = !date || !f.attend.checked; $('#showCountRow').classList.toggle('off', f.showCount.disabled);
    $('#pvNotif').hidden = !v.notify; // the phone notification, only when one will be sent
    $('#pvNotif').innerHTML = `<b>${a ? '✏️ ಪರಿಷ್ಕರಿಸಲಾಗಿದೆ: ' : ''}${esc(v.title || 'Title')}</b>${esc(v.message.split('\n')[0] || '')}`;
    $('#saveBtn').textContent = a ? (v.notify ? 'Save and notify again' : 'Save changes') : (v.notify ? 'Send to everyone' : 'Save without notification');
    $('#pv').innerHTML = (v.photo ? `<img src="${RAW_IMG + encodeURIComponent(v.photo)}" alt="">` : '')
      + `<h3>${esc(v.title || 'Title')}</h3>`
      + (date ? `<div class="d">📅 ${esc(fmtDate(date))}</div>` : '')
      + (a ? `<div class="d">✏️ Edited · ${esc(fmtTime(Date.now()))}</div>` : '')
      + v.message.split(/\n+/).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('')
      + (v.attend && date ? `<div class="pvatt"><b>ನೀವು ಬರುತ್ತೀರಾ?</b>${v.showCount ? `<em>🙋 ${a && S.attend?.counts?.[a.id] ? S.attend.counts[a.id].people : 0} ಜನ ಬರುತ್ತಿದ್ದಾರೆ</em>` : ''}<span>ಬರುತ್ತೇನೆ</span><span>ಬಹುಶಃ</span><span>ಇಲ್ಲ</span></div>` : '')
      + `<div class="until">Showing until ${esc(fmtTime(end - 1))}</div>`;
  };
  f.oninput = preview; preview();
  f.onsubmit = ev => {
    if (ev.submitter && ev.submitter.value === 'cancel') return;
    ev.preventDefault();
    guard(() => saveAnn(a, val(), f));
  };
  $('#dlg').showModal();
}

function check(v, isNew) {
  if (isNew || v.title !== undefined) {
    if (isNew && !v.title) return 'A title is needed.';
    if (v.title && v.title.length > TITLE_MAX) return `The title is too long (at most ${TITLE_MAX} letters).`;
  }
  if (isNew && !v.message) return 'A message is needed.';
  if (v.message && v.message.length > MESSAGE_MAX) return `The message is too long (at most ${MESSAGE_MAX} letters).`;
  if (v.days && !(/^\d{1,3}$/.test(v.days) && +v.days >= 1 && +v.days <= 365)) return 'Show for (days) must be a whole number from 1 to 365.';
  if (v.date && v.date < new Date().toISOString().slice(0, 10)) return 'The event date has already passed.';
  if (v.attend && (v.clearDate || !v.date)) return 'The 🙋 “I\'ll attend” button needs an event date.';
  return '';
}

const toForm = msg => msg.split(/\n+/).map(s => s.trim()).filter(Boolean).join(' // ');

async function saveAnn(a, v, f) {
  const err = $('.err', f);
  const problem = check(v, !a);
  if (problem) { err.textContent = problem; return; }
  $('#saveBtn').disabled = true;
  if (!(await freshAnn())) { $('#dlg').close(); if (a) annForm(a.id); return; }
  if (!a) {
    const ask = v.notify ? 'Send this announcement and its notification to every devotee now?'
                         : 'Add this announcement to the app now, without a notification?';
    if (S.target === 'live' && !confirm(ask)) { $('#saveBtn').disabled = false; return; }
    $('#dlg').close();
    await startForm('send', { title: v.title, message: toForm(v.message), event_date: v.date, show_days: v.days, photo: v.photo,
                              attend: v.attend && v.date ? 'true' : 'false', show_count: v.showCount && v.date ? 'true' : 'false', notify: v.notify ? 'true' : 'false' }, v.title);
    return;
  }
  const inputs = { id: a.id };
  if (v.title !== a.title) inputs.title = v.title;
  if (toForm(v.message) !== toForm(a.message || '')) inputs.message = toForm(v.message);
  if (v.clearDate || (!v.date && a.date)) inputs.clear_event_date = 'true';
  else if (v.date && v.date !== a.date) inputs.event_date = v.date;
  if (v.days && +v.days !== a.days) inputs.show_days = v.days;
  if (!v.photo && a.image) inputs.clear_photo = 'true';
  else if (v.photo && v.photo !== a.image) inputs.photo = v.photo;
  if (v.attend !== !!a.attend) inputs.attend = v.attend ? 'on' : 'off';
  if (v.showCount !== !!a.show_count) inputs.show_count = v.showCount ? 'on' : 'off';
  if (Object.keys(inputs).length === 1) { err.textContent = 'Nothing has changed.'; $('#saveBtn').disabled = false; return; }
  if (v.notify) {
    if (S.target === 'live' && !confirm('Save the changes and send the announcement to every devotee again as a notification?')) { $('#saveBtn').disabled = false; return; }
    inputs.notify = 'true';
  }
  $('#dlg').close();
  await startForm('edit', inputs, `${a.id} (${Object.keys(inputs).filter(k => k !== 'id').join(', ')})`);
}

async function removeAnn(id) {
  if (!(await freshAnn())) return;
  const a = find(id);
  if (!a) return;
  if (!confirm(`Remove “${a.title}” (${id}) from the app?\nIt is archived on GitHub, not erased.`)) return;
  await startForm('remove', { id }, `${id} – ${a.title}`);
}

// ---------------- Nudimuttu ----------------

async function loadNudi() {
  const [list, vids] = await Promise.all([
    S.nudi?.list ? S.nudi.list : readJSON('nudimuttu/list.json', { items: [] }).then(j => j.items),
    readJSON(`${root()}nudimuttu/videos.json`, { seq: 0, items: {} }),
  ]);
  S.nudi = { list, seq: vids.seq || 0, items: vids.items || {} };
}

async function freshNudi() {
  const v = await readJSON(`${root()}nudimuttu/videos.json`, { seq: 0, items: {} });
  if ((v.seq || 0) === S.nudi.seq) return true;
  S.nudi.seq = v.seq || 0; S.nudi.items = v.items || {}; drawNudi();
  toast('Someone else changed the Nudimuttu links just now. The list was reloaded: please check and try again.', true);
  return false;
}

function ytId(link) {
  let t = (link || '').trim().replace(/^<|>$/g, '');
  if (!/^[a-z]+:\/\//i.test(t)) t = 'https://' + t;
  let u; try { u = new URL(t); } catch { return null; }
  const host = u.hostname.toLowerCase();
  const ok = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtu.be',
    'youtube-nocookie.com', 'www.youtube-nocookie.com'];
  if (!ok.includes(host)) return null;
  const p = u.pathname.split('/').filter(Boolean);
  let id = null;
  if (host.endsWith('youtu.be')) id = p[0];
  else if (p[0] === 'watch') id = u.searchParams.get('v');
  else if (['shorts', 'embed', 'live', 'v', 'e'].includes(p[0])) id = p[1];
  return /^[A-Za-z0-9_-]{11}$/.test(id || '') ? id : null;
}

function drawNudi() {
  if (!S.nudi) return;
  const q = $('#nudiSearch').value.trim().toLowerCase();
  const rows = S.nudi.list.filter(n => !q || String(n.n) === q || n.text.toLowerCase().includes(q)
    || (/^\d+$/.test(q) && String(n.n).startsWith(q)));
  const list = $('#nudiList');
  list.innerHTML = rows.map(n => {
    const links = S.nudi.items[String(n.n)] || [];
    const open = S.open === n.n;
    const vids = open ? links.map((l, i) => `<div class="vid">
        <img src="https://i.ytimg.com/vi/${esc(l.id)}/mqdefault.jpg" alt="">
        <div class="t"><a href="https://youtu.be/${esc(l.id)}" target="_blank" rel="noopener">${esc(l.title || l.id)}</a>
          <div class="hint">${i + 1} of ${links.length}${l.by ? ' · added by ' + esc(l.by) : ''}</div></div>
        <div class="b">
          <button title="Move up" data-up="${i}" ${i === 0 ? 'disabled' : ''}>▲</button>
          <button title="Move down" data-down="${i}" ${i === links.length - 1 ? 'disabled' : ''}>▼</button>
          <button data-replace="${i}">Replace</button>
          <button class="danger" data-del="${i}">Remove</button></div></div>`).join('')
      + `<div class="row" style="margin-top:8px">
          <input placeholder="YouTube link to add" data-addlink ${links.length >= MAX_LINKS ? 'disabled' : ''}>
          <button class="primary" data-add ${links.length >= MAX_LINKS ? 'disabled' : ''}>Add</button>
          ${links.length ? '<button class="danger" data-delall>Remove all</button>' : ''}</div>
         ${links.length >= MAX_LINKS ? `<div class="hint">At most ${MAX_LINKS} links.</div>` : ''}` : '';
    return `<div class="card nudi" data-n="${n.n}"><div class="num">${n.n}</div><div class="body">
      <div class="txt">${esc(open ? n.text : n.text.split('\n').slice(0, 2).join('\n'))}</div>
      <div class="meta">${links.length ? `<span class="badge">▶ ${links.length}</span>` : '<span>No videos</span>'}
        <button data-toggle>${open ? 'Close' : 'Manage links'}</button></div>${vids}</div></div>`;
  }).join('') || '<div class="empty">No Nudimuttu matches.</div>';
  $$('.card.nudi', list).forEach(card => {
    const n = +card.dataset.n;
    const links = S.nudi.items[String(n)] || [];
    const order = (from, to) => { const o = links.map((_, i) => i + 1); o.splice(to, 0, o.splice(from, 1)[0]); return o.join(','); };
    $('[data-toggle]', card).onclick = () => { S.open = S.open === n ? null : n; drawNudi(); };
    $$('[data-up]', card).forEach(b => b.onclick = () => nudiRun('norder', { number: n, order: order(+b.dataset.up, +b.dataset.up - 1) }, `${n}`));
    $$('[data-down]', card).forEach(b => b.onclick = () => nudiRun('norder', { number: n, order: order(+b.dataset.down, +b.dataset.down + 1) }, `${n}`));
    $$('[data-del]', card).forEach(b => b.onclick = () => {
      const l = links[+b.dataset.del];
      if (confirm(`Remove “${l.title || l.id}” from Nudimuttu ${n}?`)) nudiRun('nremove', { number: n, which: l.id, all: 'false' }, `${n} – ${l.title || l.id}`);
    });
    $$('[data-replace]', card).forEach(b => b.onclick = () => {
      const l = links[+b.dataset.replace];
      const link = prompt(`New YouTube link in place of “${l.title || l.id}”:`);
      if (!link) return;
      if (!ytId(link)) { alert('That is not a YouTube video link.'); return; }
      nudiRun('nedit', { number: n, which: l.id, link }, `${n}`);
    });
    const add = $('[data-add]', card);
    if (add) add.onclick = () => {
      const link = $('[data-addlink]', card).value.trim();
      const id = ytId(link);
      if (!id) { alert('That is not a YouTube video link.'); return; }
      if (links.some(l => l.id === id)) { alert('This video is already linked here.'); return; }
      nudiRun('nadd', { number: n, link }, `${n}`);
    };
    const all = $('[data-delall]', card);
    if (all) all.onclick = () => { if (confirm(`Remove ALL ${links.length} links of Nudimuttu ${n}?`)) nudiRun('nremove', { number: n, all: 'true' }, `${n} – all`); };
  });
}

function nudiRun(kind, inputs, label) {
  guard(async () => { if (await freshNudi()) await startForm(kind, inputs, label); });
}

function bulkForm() {
  const f = $('#dlgForm');
  f.innerHTML = `<h2>Bulk paste${S.target === 'test' ? ' (test)' : ''}</h2>
    <p class="hint">One link per line: the Nudimuttu number, a comma, the YouTube link. If any line is wrong, nothing is saved.</p>
    <label><textarea name="lines" placeholder="29, https://youtu.be/…&#10;30, https://www.youtube.com/watch?v=…"></textarea></label>
    <div class="err"></div>
    <div class="buttons"><button value="cancel" formnovalidate>Cancel</button><button class="primary" value="default">Add links</button></div>`;
  f.onsubmit = ev => {
    if (ev.submitter && ev.submitter.value === 'cancel') return;
    ev.preventDefault();
    const lines = f.lines.value.split('\n');
    const max = Math.max(103, ...S.nudi.list.map(x => +x.n || 0));
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const m = /^(\d{1,3})\s*[,:\t ]\s*(\S+)$/.exec(line);
      if (!m) { $('.err', f).textContent = `Line ${i + 1} “${line}” is not like: 29, https://youtu.be/…`; return; }
      if (+m[1] < 1 || +m[1] > max) { $('.err', f).textContent = `Line ${i + 1}: number ${m[1]} must be from 1 to ${max}.`; return; }
      if (!ytId(m[2])) { $('.err', f).textContent = `Line ${i + 1}: “${m[2]}” is not a YouTube video link.`; return; }
    }
    if (!lines.some(l => l.trim())) { $('.err', f).textContent = 'Paste at least one line.'; return; }
    $('#dlg').close();
    nudiRun('nbulk', { lines: lines.map(l => l.trim()).filter(Boolean).join('\n') }, `${lines.filter(l => l.trim()).length} lines`);
  };
  $('#dlg').showModal();
}

// ---------------- pages ----------------

async function reload(quiet) {
  await guard(async () => {
    if (S.page === 'ann' || S.ann) { await loadAnn(); drawAnn(); }
    if (S.page === 'nudi' || S.nudi) { await loadNudi(); drawNudi(); }
    if (CONTENT_PAGES.includes(S.page)) await contentShow(S.page, true);
    if (window.PRIVATE_PAGES?.includes(S.page)) await window.privShow(S.page, true);
  });
}

function show(page) {
  S.page = page;
  $$('#nav button').forEach(b => b.classList.toggle('on', b.dataset.page === page));
  $$('main.page[id]').forEach(m => { if (m.id !== 'signin') m.hidden = m.id !== page; });
  guard(async () => {
    if (page === 'ann' && !S.ann) { $('#annList').innerHTML = '<div class="empty">Loading…</div>'; await loadAnn(); drawAnn(); }
    if (page === 'nudi' && !S.nudi) { $('#nudiList').innerHTML = '<div class="empty">Loading…</div>'; await loadNudi(); drawNudi(); }
    if (CONTENT_PAGES.includes(page)) await contentShow(page);
    if (window.PRIVATE_PAGES?.includes(page)) await window.privShow(page);   // v9.24 (private.js; it also draws itself once loaded)
  });
}

function setTarget(t) {
  S.target = t; localStorage.setItem('dash.target', t);
  document.body.classList.toggle('test', t === 'test');
  $('#target').value = t;
  S.ann = null; S.nudi = null; C.cache = {};
  show(S.page);
}

/** Other people's changes: check every 30 s while the page is visible. */
async function watch() {
  if (document.hidden || !S.key || $('#dlg').open) return;
  await guard(async () => {
    if (S.ann && (await annSeq()) !== S.ann.seq) { await loadAnn(); drawAnn(); }
    if (S.nudi) {
      const v = await readJSON(`${root()}nudimuttu/videos.json`, { seq: 0 });
      if ((v.seq || 0) !== S.nudi.seq) { await loadNudi(); drawNudi(); if (S.page === 'ntext') await contentShow('ntext', true); }
    }
  });
}

function start() {
  if (!S.key) { showSignin(); return; }
  if (daysLeft() !== null && daysLeft() < 0) { showSignin(keyMessage(), true); banner(); return; }
  $('#signin').hidden = true; $('#nav').hidden = false; $('#who').hidden = false;
  banner();
  setTarget(S.target);
}

let signingIn = false;
$('#signinBtn').onclick = async () => { if (signingIn) return; signingIn = true; try { await signIn(); } finally { signingIn = false; } };
$('#key').onkeydown = e => { if (e.key === 'Enter') signIn(); };
$('#signout').onclick = signOut;
$('#target').onchange = e => setTarget(e.target.value);
$$('#nav button').forEach(b => b.onclick = () => show(b.dataset.page));
$$('#annTabs [data-tab]').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; drawAnn(); });
$('#newBtn').onclick = () => guard(() => annForm(null));
$('#nudiSearch').oninput = () => drawNudi();
$('#bulkBtn').onclick = () => bulkForm();
document.addEventListener('visibilitychange', () => { if (!document.hidden) watch(); });
setInterval(watch, 30000);
start();
