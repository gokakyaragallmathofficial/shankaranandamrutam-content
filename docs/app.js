/* Admin dashboard for the Math's app. It READS this repository, STARTS the checked
   GitHub forms (workflows) that check and save every change, and saves uploaded photos (Photos page). Nothing is stored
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
  target_name: OWNER, expires_in: '366', actions: 'write', contents: 'write',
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
  return new Date(ymd + 'T12:00:00').toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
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
const dayEnd = ymd => (dayStart(ymd) === null ? null : dayStart(ymd) + DAY - 1000);
/** 📅 event or 📢 notice. Old posts (no type): an event date makes it an event. */
const kindOf = a => (a.type === 'event' || a.type === 'notice' ? a.type : (dayStart(a.date) !== null ? 'event' : 'notice'));
const keepOf = a => (Number.isInteger(a.keep_after) && a.keep_after >= 0 && a.keep_after <= 7 ? a.keep_after : 1);
/** When it leaves the app: the same rule as tools/announcements.py until(). */
function until(a) {
  if (a.ended && !isNaN(Date.parse(a.ended))) return Date.parse(a.ended);
  const sent = a.publish_at && !isNaN(Date.parse(a.publish_at)) ? Date.parse(a.publish_at) : sentAt(a);
  const legacy = Number.isInteger(a.days) && a.days > 0 ? sent + a.days * DAY : null;
  if (kindOf(a) === 'event' && dayStart(a.date) !== null) {
    const last = a.end_date && a.end_date > a.date && dayStart(a.end_date) !== null ? a.end_date : a.date;
    const end = dayEnd(last) + keepOf(a) * DAY;
    return legacy ? Math.max(end, legacy) : end;
  }
  if (dayEnd(a.show_until) !== null) return dayEnd(a.show_until);
  if (legacy) return legacy;
  if (a.type === 'notice') return sent + 14 * DAY;
  return (dayStart(a.sent) ?? sent) + 31 * DAY;
}
const waiting = (a, at = Date.now()) => !!(a.publish_at && Date.parse(a.publish_at) > at);
const ymdIST = t => new Date(t + 5.5 * 3600e3).toISOString().slice(0, 10);
const addDays = (ymd, n) => ymdIST(Date.parse(ymd + 'T12:00:00+05:30') + n * DAY);
const shortDate = ymd => new Date(ymd + 'T12:00:00+05:30').toLocaleDateString(dateLocale(), { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' });
function countdown(ymd) {
  const d = Math.round((dayStart(ymd) - dayStart(ymdIST(Date.now()))) / DAY);
  return d > 1 ? `${d} days to go` : d === 1 ? 'Tomorrow' : d === 0 ? 'Today' : '';
}
function to12(hhmm) {
  if (!/^\d{2}:\d{2}$/.test(hhmm || '')) return '';
  let [h, m] = hhmm.split(':').map(Number);
  const ap = h < 12 ? 'AM' : 'PM'; h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${ap}`;
}
const fmtTime = t => new Date(t).toLocaleString(dateLocale(), { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtDate = ymd => new Date(ymd + 'T12:00:00+05:30').toLocaleDateString(dateLocale(), { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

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
    live: items.filter(a => until(a) >= now && !waiting(a, now)),
    scheduled: items.filter(a => waiting(a, now)).sort((x, y) => Date.parse(x.publish_at) - Date.parse(y.publish_at)),
    ended: items.filter(a => until(a) < now && !waiting(a, now)),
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
  for (const t of ['live', 'scheduled', 'ended', 'archived']) $(`#annTabs [data-tab=${t}] span`).textContent = `(${S.ann[t].length})`;
  $$('#annTabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
  const rows = S.ann[S.tab];
  const list = $('#annList');
  if (!rows.length) {
    list.innerHTML = `<div class="empty">${{ live: 'No live announcements.', scheduled: 'Nothing scheduled.', ended: 'No ended announcements.', archived: 'Nothing archived.' }[S.tab]}</div>`;
    return;
  }
  list.innerHTML = rows.map(a => {
    const ev = kindOf(a) === 'event';
    const img = a.image ? `<img class="thumb" src="${RAW_IMG + encodeURIComponent(a.image)}" alt="">`
      : `<div class="thumb kindicon ${ev ? 'ev' : 'an'}">${ev ? '📅' : '📢'}</div>`;
    const cd = ev && S.tab === 'live' ? countdown(a.date) : '';
    const chips = `<div class="kchips"><span class="kchip ${ev ? 'ev' : 'an'}">${ev ? '📅 Event' : '📢 Notice'}</span>`
      + (ev ? `<span class="kchip dt">${esc(shortDate(a.date))}${a.end_date && a.end_date > a.date ? ' – ' + esc(shortDate(a.end_date)) : ''}${a.event_time ? ' · ' + esc(to12(a.event_time)) : ''}</span>` : '')
      + (cd ? `<span class="kchip cd">${esc(cd)}</span>` : '')
      + (S.tab === 'live' && !ev && until(a) - Date.now() < 2 * DAY
        ? `<span class="kchip soon">${ymdIST(until(a)) === ymdIST(Date.now()) ? 'Ends today' : 'Ends tomorrow'}</span>` : '') + '</div>';
    const meta = [
      `<span>ID <b>${esc(a.id)}</b></span>`,
      `<span>Sent ${esc(fmtTime(sentAt(a)))}</span>`,
      a.place ? `<span>📍 ${esc(a.place)}</span>` : '',
      S.tab === 'scheduled' ? `<span>⏰ Appears ${esc(fmtTime(Date.parse(a.publish_at)))}${a.notify_later ? ' with notification' : ''}</span>` : '',
      S.tab === 'archived' ? `<span>Archived ${esc((a.archived || '').slice(0, 10))}${a.archived_by ? ' by ' + esc(a.archived_by) : ''}</span>`
        : `<span>${S.tab === 'ended' ? 'Ended' : 'Ends'} ${esc(fmtTime(until(a)))}</span>`,
      a.edited ? `<span>✏️ Edited ${esc(fmtTime(Date.parse(a.edited)))}${a.edited_by ? ' by ' + esc(a.edited_by) : ''}</span>` : '',
    ].join('');
    const att = a.attend ? attendLine(a) : '';
    const btns = S.tab === 'archived' ? '' : `<div class="actions">
        <button data-edit="${esc(a.id)}">Edit</button>
        ${S.tab === 'scheduled' ? `<button data-postnow="${esc(a.id)}">Post now</button>` : ''}
        ${ev && S.tab === 'live' ? `<button data-renotify="${esc(a.id)}">Notify again</button>` : ''}
        ${!ev && S.tab !== 'scheduled' ? `<button data-extend="${esc(a.id)}">＋ Extend 1 week</button>` : ''}
        ${S.tab === 'live' ? `<button class="danger" data-endnow="${esc(a.id)}">End now</button>` : ''}
        <button class="danger" data-remove="${esc(a.id)}">Remove</button></div>`;
    return `<div class="card ann ${ev ? 'ev' : 'an'}">${img}<div class="body">${chips}<h4>${esc(a.title)}</h4>
      <div class="msgtxt">${esc(a.message)}</div><div class="meta">${meta}</div>${att}</div>${btns}</div>`;
  }).join('');
  $$('[data-attend]', list).forEach(b => b.onclick = () => guard(() => startForm('attend', {}, 'add up the answers')));
  $$('[data-edit]', list).forEach(b => b.onclick = () => guard(() => annForm(b.dataset.edit)));
  $$('[data-remove]', list).forEach(b => b.onclick = () => guard(() => removeAnn(b.dataset.remove)));
  $$('[data-extend]', list).forEach(b => b.onclick = () => guard(() => quickAnn(b.dataset.extend, 'extend')));
  $$('[data-endnow]', list).forEach(b => b.onclick = () => guard(() => quickAnn(b.dataset.endnow, 'end')));
  $$('[data-renotify]', list).forEach(b => b.onclick = () => guard(() => quickAnn(b.dataset.renotify, 'notify')));
  $$('[data-postnow]', list).forEach(b => b.onclick = () => guard(() => quickAnn(b.dataset.postnow, 'postnow')));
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
  return [...S.ann.live, ...(S.ann.scheduled || []), ...S.ann.ended].find(a => a.id === id);
}

async function annForm(id, kindPick) {
  if (id && !(await freshAnn())) return;
  const a = id ? find(id) : null;
  if (id && !a) { toast(`Announcement ${id} is no longer there.`, true); return; }
  const f = $('#dlgForm');
  if (!a && !kindPick) {   // A1: what is it?
    f.innerHTML = `<h2>New post${S.target === 'test' ? ' (test)' : ''}</h2>
      <p class="hint">What are you posting?</p>
      <div class="kindpick">
        <button type="button" data-kind="event"><b>📅 Event</b><span>Something happening on a day: utsava, bhajane, pooja, camp. Date tile, countdown, reminders a week and a day before, “I'll come”.</span></button>
        <button type="button" data-kind="notice"><b>📢 Notice</b><span>Information: office closed, new photos, timings changed. Shown until the date you pick, then it leaves by itself.</span></button>
      </div>
      <div class="buttons"><button value="cancel" formnovalidate>Cancel</button></div>`;
    $$('[data-kind]', f).forEach(b => b.onclick = () => annForm(null, b.dataset.kind));
    f.onsubmit = null; f.oninput = null;
    if (!$('#dlg').open) $('#dlg').showModal();
    return;
  }
  let kind = kindPick || kindOf(a);
  let when = a && waiting(a) ? 'later' : 'now';
  const today = ymdIST(Date.now());
  const photoOpts = ['<option value="">No photo</option>', ...S.photos.map(p => `<option ${a && a.image === p ? 'selected' : ''}>${esc(p)}</option>`)].join('');
  const keepOpts = [0, 1, 2, 3, 4, 5, 6, 7].map(n => `<option value="${n}" ${(a ? keepOf(a) : 1) === n ? 'selected' : ''}>${n === 0 ? 'Not after the day' : n === 1 ? '1 day' : n + ' days'}</option>`).join('');
  const su0 = a && kindOf(a) === 'notice' ? ymdIST(until(a)) : addDays(today, 14);
  f.innerHTML = `<h2>${a ? 'Edit ' + esc(a.id) : kind === 'event' ? 'New event' : 'New notice'}${S.target === 'test' ? ' (test)' : ''}</h2>
    <div class="grid"><div>
      <div class="seg" id="kindSeg"><button type="button" data-k="event">📅 Event</button><button type="button" data-k="notice">📢 Notice</button></div>
      <label>Title<input type="text" name="title" maxlength="${TITLE_MAX + 20}" value="${esc(a ? a.title : '')}"><span class="count" data-for="title"></span></label>
      <label>Message <span class="hint">A new line starts a new paragraph.</span>
        <textarea name="message">${esc(a ? a.message : '')}</textarea><span class="count" data-for="message"></span></label>
      <div class="evonly">
        <div class="two"><label>Event date *<input type="date" name="date" value="${esc(a ? a.date || '' : '')}" min="${today}"></label>
          <label>Last day <span class="hint">(if many days)</span><input type="date" name="endDate" value="${esc(a ? a.end_date || '' : '')}" min="${today}"></label></div>
        <div class="two"><label>Time <span class="hint">(optional)</span><input type="time" name="time" value="${esc(a ? a.event_time || '' : '')}"></label>
          <label>Keep after the event<select name="keep">${keepOpts}</select></label></div>
        <label>Place <span class="hint">(optional)</span><input type="text" name="place" maxlength="120" value="${esc(a ? a.place || '' : '')}"></label>
      </div>
      <label>${'Photo / poster (optional, shown whole)'}<span class="hint"> To add a new one, <a href="https://github.com/${OWNER}/${REPO}/upload/main/announcements" target="_blank" rel="noopener">upload it on GitHub</a>, then reopen this form.</span>
        <select name="photo">${photoOpts}</select></label>
      <div class="anonly">
        <label>Show until</label>
        <div class="chips" id="suChips"><button type="button" data-d="3">3 days</button><button type="button" data-d="7">1 week</button><button type="button" data-d="14">2 weeks</button><button type="button" data-d="30">1 month</button></div>
        <label><span class="hint">or pick a date</span><input type="date" name="showUntil" value="${esc(su0)}" min="${today}"></label>
      </div>
      <div class="evonly">
        <label class="check" id="attendRow"><input type="checkbox" name="attend" ${a && a.attend ? 'checked' : ''}> Show 🙋 “I'll attend” button <span class="hint">(for prasada count. Only you see the totals, unless you tick the box below.)</span></label>
        <label class="check" id="showCountRow"><input type="checkbox" name="showCount" ${a && a.show_count ? 'checked' : ''}> Show the number of people coming in the app</label>
      </div>
      ${!a || waiting(a) ? `<label>When</label>
        <div class="chips" id="whenChips"><button type="button" data-w="now">Now</button><button type="button" data-w="later">⏰ Later</button></div>
        <label id="laterRow"><span class="hint">Post at (India time)</span><input type="datetime-local" name="publishAt" value="${esc(a && a.publish_at ? new Date(Date.parse(a.publish_at) + 5.5 * 3600e3).toISOString().slice(0, 16) : '')}"></label>` : ''}
      ${a && !waiting(a) ? `<label class="check"><input type="checkbox" name="notify"> Notify again <span class="hint">(send the updated post as a new notification)</span></label>`
          : `<label class="check"><input type="checkbox" name="notify" ${a ? (a.notify_later ? 'checked' : '') + ' disabled' : 'checked'}> Notify devotees <span class="hint">(untick to save silently: it still shows in the app)</span></label>`}
      <div class="pvline" id="pvLine"></div>
      <div class="tipline" id="tipLine" hidden>💡 Is this about a day? Choose <b>📅 Event</b> instead so devotees get reminders.</div>
      ${a ? `<p class="hint">Only what you change is saved. The app shows “Edited · date, time”.</p>` : ''}
      <div class="err"></div>
      <div class="buttons"><button value="cancel" formnovalidate>Cancel</button><button class="primary" id="saveBtn" value="default">${a ? 'Save changes' : 'Send to everyone'}</button></div>
    </div>
    <div><div class="phone"><div class="notif" id="pvNotif"></div><div class="bar">🔔</div><div class="pv" id="pv"></div></div></div></div>`;
  const val = () => ({
    kind, title: f.title.value.trim(), message: f.message.value.replace(/\r/g, '').trim(),
    date: kind === 'event' ? f.date.value : '', endDate: kind === 'event' ? f.endDate.value : '',
    time: kind === 'event' ? f.time.value : '', keep: +f.keep.value, place: kind === 'event' ? f.place.value.trim() : '',
    showUntil: kind === 'notice' ? f.showUntil.value : '', photo: f.photo.value,
    later: !!f.publishAt && when === 'later', publishAt: f.publishAt && when === 'later' ? f.publishAt.value : '',
    notify: f.notify.checked, attend: kind === 'event' && f.attend.checked, showCount: kind === 'event' && f.attend.checked && f.showCount.checked,
  });
  const draft = v => ({ id: a ? a.id : '', sent: a ? a.sent : today, type: v.kind, date: v.date, end_date: v.endDate, keep_after: v.keep, show_until: v.showUntil });
  const preview = () => {
    $$('#kindSeg [data-k]', f).forEach(b => b.classList.toggle('on', b.dataset.k === kind));
    $$('.evonly', f).forEach(e => { e.hidden = kind !== 'event'; });
    $$('.anonly', f).forEach(e => { e.hidden = kind !== 'notice'; });
    const v = val();
    $$('.count', f).forEach(c => {
      const n = (v[c.dataset.for] || '').length, max = c.dataset.for === 'title' ? TITLE_MAX : MESSAGE_MAX;
      c.textContent = `${n} / ${max}`; c.classList.toggle('over', n > max);
    });
    $$('#suChips [data-d]', f).forEach(b => b.classList.toggle('on', v.showUntil === addDays(today, +b.dataset.d)));
    $$('#whenChips [data-w]', f).forEach(b => b.classList.toggle('on', b.dataset.w === when));
    if ($('#laterRow')) $('#laterRow').hidden = when !== 'later';
    f.showCount.disabled = !f.attend.checked; $('#showCountRow').classList.toggle('off', f.showCount.disabled);
    const end = until(draft(v));
    const ev = kind === 'event';
    let line = '';
    if (ev && !v.date) line = 'Pick the event date to see until when devotees will see this.';
    else {
      line = `👁 Devotees will see this <b>until ${esc(fmtTime(end))}</b>`;
      if (ev) {
        const r = [7, 1].map(n => addDays(v.date, -n)).filter(d => d > today);
        line += ` (${v.keep ? `event day + ${v.keep} day${v.keep > 1 ? 's' : ''}` : 'end of the event day'}).`
          + (r.length ? ` ⏰ Reminders: ${r.map(d => esc(shortDate(d))).join(' and ')}, 8 AM.` : '');
      } else line += '. No reminders for notices.';
    }
    $('#pvLine').innerHTML = line; $('#pvLine').className = 'pvline ' + (ev ? 'ev' : 'an');
    $('#tipLine').hidden = ev || !/\b\d{1,2}(st|nd|rd|th)?\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[/.-]\d{1,2}\b|ಜನವರಿ|ಫೆಬ್ರವರಿ|ಮಾರ್ಚ್|ಏಪ್ರಿಲ್|ಮೇ|ಜೂನ್|ಜುಲೈ|ಆಗಸ್ಟ್|ಸೆಪ್ಟೆಂಬರ್|ಅಕ್ಟೋಬರ್|ನವೆಂಬರ್|ಡಿಸೆಂಬರ್/i.test(v.title + ' ' + v.message);
    $('#pvNotif').hidden = !v.notify;
    $('#pvNotif').innerHTML = `<b>${a ? '✏️ ಪರಿಷ್ಕರಿಸಲಾಗಿದೆ: ' : ev ? '📅 ಹೊಸ ಕಾರ್ಯಕ್ರಮ: ' : '📢 '}${esc(v.title || 'Title')}</b>${esc(v.message.split('\n')[0] || '')}`;
    $('#saveBtn').textContent = a ? (v.notify && !waiting(a) ? 'Save and notify again' : 'Save changes')
      : v.later ? 'Schedule' : (v.notify ? (ev ? 'Post event' : 'Post notice') : 'Save without notification');
    $('#pv').innerHTML = `<div class="kchips"><span class="kchip ${ev ? 'ev' : 'an'}">${ev ? '📅 ಕಾರ್ಯಕ್ರಮ' : '📢 ಪ್ರಕಟಣೆ'}</span></div>`
      + `<h3>${esc(v.title || 'Title')}</h3>`
      + (v.photo ? `<img src="${RAW_IMG + encodeURIComponent(v.photo)}" alt="">` : '')
      + (ev && v.date ? `<div class="d">📅 ${esc(fmtDate(v.date))}${v.endDate && v.endDate > v.date ? ' – ' + esc(fmtDate(v.endDate)) : ''}${v.time ? ' · ' + esc(to12(v.time)) : ''}${v.place ? ' · 📍 ' + esc(v.place) : ''}</div>` : '')
      + (a ? `<div class="d">✏️ Edited · ${esc(fmtTime(Date.now()))}</div>` : '')
      + v.message.split(/\n+/).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('')
      + (v.attend && v.date ? `<div class="pvatt"><b>ನೀವು ಬರುತ್ತೀರಾ?</b>${v.showCount ? `<em>🙋 ${a && S.attend?.counts?.[a.id] ? S.attend.counts[a.id].people : 0} ಜನ ಬರುತ್ತಿದ್ದಾರೆ</em>` : ''}<span>ಬರುತ್ತೇನೆ</span><span>ಬಹುಶಃ</span><span>ಇಲ್ಲ</span></div>` : '')
      + (ev && !v.date ? '' : `<div class="until">Showing until ${esc(fmtTime(end))}</div>`);
  };
  $$('#kindSeg [data-k]', f).forEach(b => b.onclick = () => { kind = b.dataset.k; preview(); });
  $$('#suChips [data-d]', f).forEach(b => b.onclick = () => { f.showUntil.value = addDays(today, +b.dataset.d); preview(); });
  $$('#whenChips [data-w]', f).forEach(b => b.onclick = () => { when = b.dataset.w; preview(); });
  f.oninput = preview; preview();
  f.onsubmit = ev => {
    if (ev.submitter && ev.submitter.value === 'cancel') return;
    ev.preventDefault();
    guard(() => saveAnn(a, val(), f));
  };
  if (!$('#dlg').open) $('#dlg').showModal();
}

function check(v, a) {
  const isNew = !a;
  if (isNew && !v.title) return 'A title is needed.';
  if (v.title && v.title.length > TITLE_MAX) return `The title is too long (at most ${TITLE_MAX} letters).`;
  if (isNew && !v.message) return 'A message is needed.';
  if (v.message && v.message.length > MESSAGE_MAX) return `The message is too long (at most ${MESSAGE_MAX} letters).`;
  const today = ymdIST(Date.now());
  if (v.kind === 'event') {
    if (!v.date) return 'An event needs its event date.';
    if (v.date < today && (isNew || v.date !== a.date)) return 'The event date has already passed.';
    if (v.endDate && v.endDate < v.date) return 'The last day is before the event date.';
    if (v.place.length > 120) return 'The place is too long (at most 120 letters).';
  } else if (v.showUntil && v.showUntil < today) return '“Show until” has already passed.';
  if (v.later) {
    const t = Date.parse(v.publishAt + ':00+05:30');
    if (!v.publishAt || isNaN(t)) return 'Pick the date and time to post at.';
    if (t <= Date.now()) return '“Post at” has already passed.';
    if (t > Date.now() + 60 * DAY) return '“Post at” is more than 60 days away.';
  }
  return '';
}

const toForm = msg => msg.split(/\n+/).map(s => s.trim()).filter(Boolean).join(' // ');

async function saveAnn(a, v, f) {
  const err = $('.err', f);
  const problem = check(v, a);
  if (problem) { err.textContent = problem; return; }
  $('#saveBtn').disabled = true;
  if (!(await freshAnn())) { $('#dlg').close(); if (a) annForm(a.id); return; }
  const ev = v.kind === 'event';
  if (!a) {
    const ask = v.later ? `Schedule this ${ev ? 'event' : 'notice'} to appear at ${fmtTime(Date.parse(v.publishAt + ':00+05:30'))}${v.notify ? ', with its notification' : ''}?`
      : v.notify ? `Post this ${ev ? 'event' : 'notice'} and send its notification to every devotee now?`
                 : `Add this ${ev ? 'event' : 'notice'} to the app now, without a notification?`;
    if (S.target === 'live' && !confirm(ask)) { $('#saveBtn').disabled = false; return; }
    const extra = ev ? { type: 'event', end_date: v.endDate, keep_after: v.keep, event_time: v.time, place: v.place }
                     : { type: 'notice', show_until: v.showUntil };
    if (v.later) extra.publish_at = v.publishAt;
    $('#dlg').close();
    await startForm('send', { title: v.title, message: toForm(v.message), event_date: v.date, photo: v.photo,
                              attend: v.attend ? 'true' : 'false', show_count: v.showCount ? 'true' : 'false',
                              notify: v.notify ? 'true' : 'false', extra: JSON.stringify(extra) }, v.title);
    return;
  }
  const inputs = { id: a.id };
  const extra = {};
  if (v.kind !== kindOf(a) || !a.type) extra.type = v.kind;
  if (v.title !== a.title) inputs.title = v.title;
  if (toForm(v.message) !== toForm(a.message || '')) inputs.message = toForm(v.message);
  if (ev) {
    if (v.date !== (a.date || '')) inputs.event_date = v.date;
    if (v.endDate !== (a.end_date || '')) extra.end_date = v.endDate;
    if (v.time !== (a.event_time || '')) extra.event_time = v.time;
    if (v.place !== (a.place || '')) extra.place = v.place;
    if (v.keep !== keepOf(a) || (kindOf(a) !== 'event' && v.keep !== 1)) extra.keep_after = v.keep;
  } else if (v.showUntil !== ymdIST(until(a)) || kindOf(a) !== 'notice') extra.show_until = v.showUntil;
  if (!v.photo && a.image) inputs.clear_photo = 'true';
  else if (v.photo && v.photo !== a.image) inputs.photo = v.photo;
  if (v.attend !== !!a.attend) inputs.attend = v.attend ? 'on' : 'off';
  if (v.showCount !== !!a.show_count) inputs.show_count = v.showCount ? 'on' : 'off';
  if (waiting(a)) {
    if (!v.later) extra.publish_now = true;
    else if (Date.parse(v.publishAt + ':00+05:30') !== Date.parse(a.publish_at)) extra.publish_at = v.publishAt;
  }
  if (Object.keys(extra).length) inputs.extra = JSON.stringify(extra);
  if (Object.keys(inputs).length === 1) { err.textContent = 'Nothing has changed.'; $('#saveBtn').disabled = false; return; }
  if (v.notify && !waiting(a)) {
    if (S.target === 'live' && !confirm('Save the changes and send the post to every devotee again as a notification?')) { $('#saveBtn').disabled = false; return; }
    inputs.notify = 'true';
  }
  $('#dlg').close();
  const what = Object.keys(inputs).filter(k => k !== 'id' && k !== 'extra').concat(Object.keys(extra));
  await startForm('edit', inputs, `${a.id} (${what.join(', ')})`);
}

/** One tap from the list: + Extend 1 week (notices) or End now. */
async function quickAnn(id, what) {
  if (!(await freshAnn())) return;
  const a = find(id);
  if (!a) return;
  if (what === 'extend') {
    const to = ymdIST(Math.max(until(a), Date.now()) + 7 * DAY);
    if (!confirm(`Show “${a.title}” one more week, until ${fmtDate(to)}?`)) return;
    await startForm('edit', { id, extra: JSON.stringify({ extend_days: 7 }) }, `${id} (extended to ${to})`);
  } else if (what === 'notify') {
    if (!confirm(`Send “${a.title}” to every devotee again as a notification?`)) return;
    await startForm('edit', { id, notify: 'true', extra: JSON.stringify({ renotify: true }) }, `${id} (notified again)`);
  } else if (what === 'postnow') {
    if (!confirm(`Post “${a.title}” now${a.notify_later ? ', with its notification' : ''}?`)) return;
    await startForm('edit', { id, extra: JSON.stringify({ publish_now: true }) }, `${id} (posted now)`);
  } else {
    if (!confirm(`End “${a.title}” now?\nIt leaves the app and its notification is cleared. It stays under Ended.`)) return;
    await startForm('edit', { id, extra: JSON.stringify({ end_now: true }) }, `${id} (ended now)`);
  }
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
