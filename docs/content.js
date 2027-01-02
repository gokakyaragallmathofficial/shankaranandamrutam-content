/** v1.0.2: dates and times in the chosen language (ಕನ್ನಡ / मराठी / हिन्दी / English), digits 0–9. */
function dateLocale() {
  const c = typeof LANG !== 'undefined' && LANG && LANG.code ? LANG.code : 'en';
  return (['kn', 'mr', 'hi'].includes(c) ? c : 'en') + '-IN-u-nu-latn';
}

/* Content tabs of the admin dashboard: books, Nudimuttu text, Utsava, Seva · Bank · UPI, Contact, Pages.
   Like the rest of the dashboard it only READS this repository and STARTS the checked form
   "Content: Save" (.github/workflows/content.yml → tools/content.py), which checks, saves,
   publishes to the app and (when asked) sends the notification.
   Loaded before app.js; everything here runs only after app.js has loaded. */
'use strict';

const CONTENT_PAGES = ['books', 'ntext', 'utsava', 'photos', 'seva', 'contact', 'sankalpa', 'patrike', 'pages', 'features', 'blessings', 'darshan'];
const LANGS4 = [['kn', 'ಕನ್ನಡ'], ['mr', 'मराठी'], ['hi', 'हिन्दी'], ['en', 'English']];
const BOOKS = [
  ['KavyaLahari.json', 'ಕಾವ್ಯ ಲಹರಿ', 'Kavya Lahari'],
  ['KavyaSudha.json', 'ಕಾವ್ಯ ಸುಧಾ', 'Kavya Sudha'],
  ['Kavyamruta.json', 'ಕಾವ್ಯಾಮೃತ', 'Kavyamruta'],
  ['ParampareHadugalu.json', 'ಗುರು ಪರಂಪರೆ ಹಾಡುಗಳು', 'Guru Parampare Hadugalu'],
  ['Stuti.json', 'ಶ್ರೀ ಶಂಕರಾನಂದ ಸ್ವಾಮಿ ಸ್ತುತಿ', 'Sri Shankaranand Swami Stuti'],
  ['GuruCharitamruta.json', 'ಶ್ರೀ ಶಂಕರಾನಂದ ಸ್ವಾಮಿ ಚರಿತ್ರೆ', 'Sri Shankaranand Swami Charitre'],
];
// Books whose Marathi / Hindi / English are full translations (i18n/<lang>/<book>): all 4 languages are needed.
const TR_BOOKS = ['GuruCharitamruta.json'];
const isTr = f => TR_BOOKS.includes(f);
// Sri Siddha Shankar Swami Charitre is the content.json page "story": shown in Books, edited one section at a time in all 4 languages.
const STORY_TAB = 'story';
const STORY_FILES = [['kn', 'content.json'], ['mr', 'i18n/mr/content.json'], ['hi', 'i18n/hi/content.json'], ['en', 'i18n/en/content.json']];
const PAGE_NAMES = {
  parichaya: 'ಪರಿಚಯ · Introduction', itihasa: 'ಇತಿಹಾಸ · History', aashirvachana: 'ಆಶೀರ್ವಚನ · Blessings',
  prastavane: 'ಪ್ರಸ್ತಾವನೆ · Preface', munnudi: 'ಮುನ್ನುಡಿ · Foreword', nivedane: 'ನಿವೇದನೆ · Submission',
  prakashakara_matu: 'ಪ್ರಕಾಶಕರ ಮಾತು · Publisher', lekhakara_parichaya: 'ಲೇಖಕರ ಪರಿಚಯ · Author', nanna_bagge: 'ನನ್ನ ಬಗ್ಗೆ · About me',
};
const SONG_TITLE_MAX = 200, LYRICS_MAX = 20000, NUDI_TEXT_MAX = 2000, PAYLOAD_MAX = 60000;
const MEDIA_UPLOAD = `https://github.com/${'gokakyaragallmathofficial'}/${'shankaranandamrutam-content'}/upload/main/`;

const C = { cache: {}, raw: {}, book: BOOKS[0][0], q: '', showArchived: false, page: 'parichaya', lang: 'kn' };

// ---------------- reading ----------------

const cpath = f => `${root()}content/${f}`;

async function cload(file, force) {
  if (!force && C.cache[file]) return C.cache[file];
  const text = await readText(cpath(file));
  if (text === null) throw new Error(`content/${file} is not there yet${S.target === 'test' ? ' (test)' : ''}.`);
  C.raw[file] = text;
  C.cache[file] = JSON.parse(text);
  return C.cache[file];
}

/** Someone else saved the same file since we loaded it? Then reload and say so. */
async function cfresh(file) {
  const text = await readText(cpath(file));
  if (text === C.raw[file]) return true;
  C.raw[file] = text; C.cache[file] = JSON.parse(text);
  await contentShow(S.page, true);
  toast('Someone else changed this just now. It was reloaded: please check and try again.', true);
  return false;
}

/** Start "Content: Save". notify: true / false / undefined (form default). */
async function csave(action, payload, label, notify) {
  const p = JSON.stringify(payload);
  if (p.length > PAYLOAD_MAX) { alert(`This is too long to send in one go (${p.length} letters, at most ${PAYLOAD_MAX}).`); return false; }
  const inputs = { action, payload: p };
  if (notify !== undefined) inputs.notify = notify ? 'true' : 'false';
  await startForm('content', inputs, label);
  return true;
}

const liveOk = msg => S.target !== 'live' || confirm(msg);

async function contentShow(page, force) {
  const host = $(`#${page} .ccontent`);
  if (!host) return;
  if (!force && host.dataset.loaded === S.target) return;
  host.innerHTML = '<div class="empty">Loading…</div>';
  try {
    const draw = ({ books: drawBooks, ntext: drawNtext, utsava: drawUtsava, photos: drawPhotos, seva: drawSeva, contact: drawContact, sankalpa: drawSankalpa, patrike: drawPatrike, pages: drawPages, features: drawFeatures, blessings: drawBlessings, darshan: drawDarshan })[page];
    if (!draw) { if (window.privShow) await window.privShow(page, true); return; }   // v9.24 private tabs (private.js)
    await draw(force);
    host.dataset.loaded = S.target;
  } catch (e) {
    if (e instanceof KeyProblem) throw e;
    host.innerHTML = `<div class="empty">${esc(e.message || e)}</div>`;
  }
}

// ---------------- small form helpers ----------------

/** Four inputs (kn, mr, hi, en) for a {kn, mr, hi, en} value. */
function four(name, label, val, area) {
  val = val || {};
  return `<fieldset class="four"><legend>${esc(label)}</legend>${LANGS4.map(([l, n]) => `<label><span>${n}</span>${area
    ? `<textarea name="${name}.${l}" rows="3">${esc(Array.isArray(val[l]) ? val[l].join('\n') : val[l] || '')}</textarea>`
    : `<input type="text" name="${name}.${l}" value="${esc(val[l] || '')}">`}</label>`).join('')}</fieldset>`;
}
function readFour(f, name, lines) {
  const o = {};
  for (const [l] of LANGS4) {
    const v = (f.elements[`${name}.${l}`]?.value || '').replace(/\r/g, '').trim();
    o[l] = lines ? v.split('\n').map(x => x.trim()).filter(Boolean) : v;
  }
  return o;
}
const missing4 = o => LANGS4.filter(([l]) => !(Array.isArray(o[l]) ? o[l].length : o[l])).map(([, n]) => n);

function dialog(html, onSave) {
  const f = $('#dlgForm');
  f.innerHTML = html + `<div class="err"></div>
    <div class="buttons"><button value="cancel" formnovalidate>Cancel</button><button class="primary" id="saveBtn" value="default">Save</button></div>`;
  f.oninput = null;
  f.onsubmit = ev => {
    if (ev.submitter && ev.submitter.value === 'cancel') return;
    ev.preventDefault();
    const problem = (() => { try { return onSave(f); } catch (e) { return e.message; } })();
    if (typeof problem === 'string' && problem) $('.err', f).textContent = problem;
  };
  $('#dlg').showModal();
  return f;
}
const testTag = () => (S.target === 'test' ? ' (test)' : '');

// ---------------- Books ----------------

const bookTabs = () => BOOKS.map(([f, kn, en]) => `<button data-book="${f}" class="${f === C.book ? 'on' : ''}" title="${esc(en)}">${esc(kn)}</button>`).join('')
  + `<button data-book="${STORY_TAB}" class="${C.book === STORY_TAB ? 'on' : ''}" title="Sri Siddha Shankar Swami Charitre">ಶ್ರೀ ಸಿದ್ಧ ಶಂಕರ ಸ್ವಾಮಿ ಚರಿತ್ರೆ</button>`;

async function drawBooks(force) {
  if (C.book === STORY_TAB) return drawStory(force);
  const songs = await cload(C.book, force);
  const host = $('#books .ccontent');
  const shown = songs.filter(s => !s.archived), gone = songs.filter(s => s.archived);
  const q = C.q.trim().toLowerCase();
  const rows = (C.showArchived ? gone : shown).filter(s => !q || String(s.id) === q
    || (s.songTitle || '').toLowerCase().includes(q) || (s.songTitleEng || '').toLowerCase().includes(q)
    || (s.songNo || '').trim().replace(/\.$/, '') === q);
  host.innerHTML = `<div class="tabs">${bookTabs()}</div>
    <div class="row">
      <input type="search" id="bookSearch" placeholder="Search by number, ID or title…" value="${esc(C.q)}">
      <button id="bookArch">${C.showArchived ? `← Back to the book (${shown.length})` : `Removed (${gone.length})`}</button>
      <button class="primary" id="songNew">＋ ${isTr(C.book) ? 'New chapter' : 'New song'}</button>
    </div>
    <div class="list">${rows.map(s => `<div class="card song" data-id="${esc(s.id)}">
        <div class="num">${esc((s.songNo || '').trim().replace(/\.$/, '') || '–')}</div>
        <div class="body"><h4>${esc(s.songTitle)}</h4>
          <div class="meta"><span>${esc(s.songTitleEng || '')}</span><span>ID ${esc(s.id)}</span>
            ${s.fix ? '<span class="badge">script fixes</span>' : ''}
            ${s.edited ? `<span>edited ${esc(s.edited)}${s.editedBy ? ' by ' + esc(s.editedBy) : ''}</span>` : ''}
            ${s.archived ? `<span>removed ${esc(s.archived)}</span>` : ''}</div></div>
        <div class="actions">${s.archived ? '<button data-restore>Restore</button>'
          : '<button data-edit>Edit</button><button data-move>Move</button><button class="danger" data-archive>Remove</button>'}</div>
      </div>`).join('') || `<div class="empty">${C.showArchived ? 'Nothing removed from this book.' : 'No songs match.'}</div>`}</div>`;
  $$('[data-book]', host).forEach(b => b.onclick = () => guard(async () => { C.book = b.dataset.book; C.q = ''; C.showArchived = false; await drawBooks(); }));
  $('#bookSearch').oninput = e => { C.q = e.target.value; drawBooks().then(() => { const i = $('#bookSearch'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); };
  $('#bookArch').onclick = () => { C.showArchived = !C.showArchived; drawBooks(); };
  $('#songNew').onclick = () => guard(() => songForm(null, shown.length));
  $$('.card.song', host).forEach(card => {
    const s = songs.find(x => String(x.id) === card.dataset.id);
    const book = BOOKS.find(b => b[0] === C.book)[1];
    const on = (sel, fn) => { const b = $(sel, card); if (b) b.onclick = () => guard(fn); };
    on('[data-edit]', () => songForm(s, shown.length));
    if (isTr(C.book)) $('.meta', card).insertAdjacentHTML('beforeend', '<span class="badge">ಕನ್ನಡ · मराठी · हिंदी · English</span>');
    on('[data-move]', async () => {
      const to = prompt(`Move “${s.songTitle}” to which number (1–${shown.length})?`, (s.songNo || '').trim().replace(/\.$/, ''));
      if (!to) return;
      if (!/^\d+$/.test(to) || +to < 1 || +to > shown.length) { alert(`Give a number from 1 to ${shown.length}.`); return; }
      if (!(await cfresh(C.book))) return;
      await csave('song-move', { file: C.book, id: String(s.id), position: to }, `${book}: move ${s.songTitle} to ${to}`);
    });
    on('[data-archive]', async () => {
      if (!confirm(`Remove “${s.songTitle}” from ${book}?\nIt is kept (Removed list) and can be restored.`)) return;
      if (!(await cfresh(C.book))) return;
      await csave('song-archive', { file: C.book, id: String(s.id) }, `${book}: remove ${s.songTitle}`);
    });
    on('[data-restore]', async () => {
      const to = prompt(`Restore “${s.songTitle}” at which number? (blank: at the end, ${shown.length + 1})`, '');
      if (to === null) return;
      if (to && !(/^\d+$/.test(to) && +to >= 1 && +to <= shown.length + 1)) { alert(`Give a number from 1 to ${shown.length + 1}.`); return; }
      if (!(await cfresh(C.book))) return;
      await csave('song-restore', { file: C.book, id: String(s.id), position: to }, `${book}: restore ${s.songTitle}`);
    });
  });
}

async function gzip64(text) {
  const s = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  const buf = new Uint8Array(await new Response(s).arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function storySend(x, label) {
  for (const [, f] of STORY_FILES) if (!(await cfresh(f))) return;
  await csave('story-section', { section: await gzip64(JSON.stringify(x)) }, `ಶ್ರೀ ಸಿದ್ಧ ಶಂಕರ ಸ್ವಾಮಿ ಚರಿತ್ರೆ: ${label}`);
}

async function drawStory(force) {
  const all = {};
  for (const [l, f] of STORY_FILES) all[l] = (await cload(f, force)).pages?.story || { title: '', blocks: [] };
  const kn = all.kn.blocks;
  const same = STORY_FILES.every(([l]) => all[l].blocks.length === kn.length);
  const host = $('#books .ccontent');
  const edits = kn.filter(b => b.type === 'text' || b.type === 'heading');
  host.innerHTML = `<div class="tabs">${bookTabs()}</div>
    <div class="row"><span class="soft" style="flex:1"><span class="notr">${esc(all.kn.title)}</span> · ${edits.length} <span>sections</span> · ಕನ್ನಡ · मराठी · हिंदी · English</span>
      <button class="primary" id="secNew" ${same ? '' : 'disabled'}>＋ New section</button></div>
    ${same ? '' : '<div class="empty">The 4 language copies have a different number of sections. Ask for help before changing them.</div>'}
    <div class="list">${kn.map((b, i) => {
      const fixed = !(b.type === 'text' || b.type === 'heading');
      return `<div class="card song sec" data-i="${i}"><div class="num">${i + 1}</div>
        <div class="body"><h4>${fixed ? `<span>${esc({ image: 'Picture (built in)', banner: 'Banner (built in)', signature: 'Signature (built in)' }[b.type] || b.type)}</span>`
          : `<span class="notr">${esc((b.text || '').split('\n')[0].slice(0, 90))}</span>`}</h4>
          <div class="meta"><span>${b.type === 'heading' ? 'Heading' : fixed ? '' : (b.text || '').length + ' ✎'}</span>
            ${fixed ? '' : '<span class="badge">ಕನ್ನಡ · मराठी · हिंदी · English</span>'}</div></div>
        <div class="actions">${fixed || !same ? '' : `<button data-edit>Edit</button><button data-up ${i === 0 ? 'disabled' : ''}>▲</button>
          <button data-down ${i === kn.length - 1 ? 'disabled' : ''}>▼</button><button class="danger" data-archive>Remove</button>`}</div></div>`;
    }).join('')}</div>`;
  $$('[data-book]', host).forEach(b => b.onclick = () => guard(async () => { C.book = b.dataset.book; C.q = ''; C.showArchived = false; await drawBooks(); }));
  if (!same) return;
  $('#secNew').onclick = () => storyForm(all, null);
  $$('.card.sec', host).forEach(card => {
    const i = +card.dataset.i;
    const on = (sel, fn) => { const b = $(sel, card); if (b) b.onclick = () => guard(fn); };
    on('[data-edit]', () => storyForm(all, i));
    on('[data-up]', () => storySend({ op: 'move', index: i, to: i - 1 }, `move section ${i + 1} up`));
    on('[data-down]', () => storySend({ op: 'move', index: i, to: i + 1 }, `move section ${i + 1} down`));
    on('[data-archive]', async () => {
      if (!confirm(`Remove section ${i + 1} in all 4 languages?\n(The old version stays in GitHub history.)`)) return;
      await storySend({ op: 'remove', index: i }, `remove section ${i + 1}`);
    });
  });
}

function storyForm(all, i) {
  const n = all.kn.blocks.length;
  const b = i === null ? null : all.kn.blocks[i];
  dialog(`<h2><span>${b ? 'Edit section' : 'New section'}</span>${b ? ' ' + (i + 1) : ''} · ಶ್ರೀ ಸಿದ್ಧ ಶಂಕರ ಸ್ವಾಮಿ ಚರಿತ್ರೆ${testTag()}</h2>
    <p class="hint"><span>All 4 languages are needed</span>: ಕನ್ನಡ, मराठी, हिंदी, English. <span>A blank line starts a new paragraph.</span></p>
    ${b ? '' : `<div class="two"><label>Kind<select name="kind"><option value="text">Paragraphs</option><option value="heading">Heading</option></select></label>
      <label><span>Place</span> <span class="hint">(1–${n + 1}; <span>blank: before the signature</span>)</span><input type="number" name="place" min="1" max="${n + 1}"></label></div>`}
    ${LANGS4.map(([l, name]) => `<label>${name} *<textarea name="sec.${l}" rows="${b && b.type === 'heading' ? 2 : 8}">${esc(b ? all[l].blocks[i]?.text || '' : '')}</textarea></label>`).join('')}`,
  f => {
    const texts = {};
    for (const [l, name] of [['kn', 'Kannada'], ['mr', 'Marathi'], ['hi', 'Hindi'], ['en', 'English']]) {
      const t = (f.elements[`sec.${l}`].value || '').replace(/\r/g, '').trim();
      if (!t) return `Fill the ${name} text.`;
      texts[l] = t;
    }
    if (b && LANGS4.every(([l]) => texts[l] === (all[l].blocks[i]?.text || '').replace(/\r/g, '').trim())) return 'Nothing has changed.';
    let index = i;
    if (!b) {
      const p = (f.elements.place.value || '').trim();
      const sig = all.kn.blocks.findIndex(x => x.type === 'signature');
      if (p && !(+p >= 1 && +p <= n + 1)) return `Place must be from 1 to ${n + 1}.`;
      index = p ? +p - 1 : (sig >= 0 ? sig : n);
    }
    if (!liveOk(b ? 'Save this section in all 4 languages?' : 'Add this section in all 4 languages?')) return '';
    $('#saveBtn').disabled = true;
    guard(async () => {
      $('#dlg').close();
      await storySend({ op: b ? 'edit' : 'add', index, texts, type: b ? b.type : f.elements.kind.value }, `${b ? 'edit' : 'add'} section ${index + 1}`);
    });
    return '';
  });
}

async function songForm(s, count) {
  const book = BOOKS.find(b => b[0] === C.book);
  const fx = (s && s.fix) || {};
  const tr = isTr(C.book);
  const trOld = {};
  if (tr) {
    for (const l of ['mr', 'hi', 'en']) {
      const list = await cload(`i18n/${l}/${C.book}`, true);   // always fresh: never send back an old translation
      const x = s ? list.find(y => String(y.id) === String(s.id)) : null;
      trOld[l] = { songTitle: (x?.songTitle || '').trim(), songLyrics: (x?.songLyrics || '').replace(/\r/g, '').trim() };
    }
  }
  const trFields = () => ['mr', 'hi', 'en'].map(l => `<fieldset class="four"><legend>${LANGS4.find(x => x[0] === l)[1]} *</legend>
          <label><span>Title</span><input type="text" name="tr.${l}.t" value="${esc(trOld[l].songTitle)}"></label>
          <label><span>Text</span><textarea name="tr.${l}.l" rows="6">${esc(trOld[l].songLyrics)}</textarea></label></fieldset>`).join('');
  const f = dialog(`<h2>${s ? `Edit: ${esc(s.songTitle)}` : tr ? `<span>New chapter</span> · ${esc(book[1])}` : `New song in ${esc(book[1])}`}${testTag()}</h2>
    <div class="grid"><div>
      ${tr ? '<p class="hint"><span>All 4 languages are needed</span>: ಕನ್ನಡ, मराठी, हिंदी, English</p>' : ''}
      <label><span>Title (Kannada)</span>${tr ? ' *' : ''}<input type="text" name="title" value="${esc(s ? s.songTitle : '')}"><span class="count" data-for="title"></span></label>
      ${tr ? '' : `<label>Title in English letters <span class="hint">(search and the English app)</span><input type="text" name="title_eng" value="${esc(s ? s.songTitleEng : '')}"></label>`}
      <label><span>${tr ? 'Text (Kannada)' : 'Song text'}</span>${tr ? ' *' : ''} <span class="hint">${tr ? 'A blank line starts a new paragraph.' : 'Lines as they should show. A blank line starts a new verse.'}</span>
        <textarea name="lyrics" class="tall">${esc(s ? s.songLyrics : '')}</textarea><span class="count" data-for="lyrics"></span></label>
      ${tr ? trFields() : ''}
      ${s ? '' : `<label>Number in the book <span class="hint">(blank: at the end, ${count + 1})</span><input type="number" name="position" min="1" max="${count + 1}"></label>`}
      ${tr ? '' : `<details ${s && s.fix ? 'open' : ''}><summary>Script corrections for Marathi / Hindi / English <span class="hint">(only where the automatic script change is wrong)</span></summary>
        ${['mr', 'hi', 'en'].map(l => `<fieldset class="four"><legend>${LANGS4.find(x => x[0] === l)[1]}</legend>
          <label><span>Title</span><input type="text" name="fix.${l}.t" value="${esc(fx[l]?.songTitle || '')}"></label>
          <label><span>Text</span><textarea name="fix.${l}.l" rows="4">${esc(fx[l]?.songLyrics || '')}</textarea></label></fieldset>`).join('')}
      </details>`}
      <label class="check"><input type="checkbox" name="notify" ${s ? '' : 'checked'}> Send a notification
        <span class="hint">(<span>${s ? 'off for corrections; tick for a big change' : tr ? 'a tap opens this chapter' : 'a tap opens this song'}</span>)</span></label>
    </div>
    <div><div class="phone"><div class="notif" id="pvNotif"></div><div class="bar" id="pvBar"></div><div class="pv" id="pv"></div></div></div></div>`,
  ff => {
    const v = songVal(ff);
    if (!v.title) return 'A title is needed.';
    if (v.title.length > SONG_TITLE_MAX) return `The title is too long (at most ${SONG_TITLE_MAX} letters).`;
    if (!v.lyrics) return 'The song text is needed.';
    if (v.lyrics.length > LYRICS_MAX) return `The song text is too long (at most ${LYRICS_MAX} letters).`;
    if (v.position && !(+v.position >= 1 && +v.position <= count + 1)) return `Number must be from 1 to ${count + 1}.`;
    const payload = { file: C.book, title: v.title, title_eng: v.title_eng, lyrics: v.lyrics, fix: v.fix };
    let trNew = null;
    if (tr) {
      trNew = {};
      for (const [l, name] of [['mr', 'Marathi'], ['hi', 'Hindi'], ['en', 'English']]) {
        const t = (ff.elements[`tr.${l}.t`].value || '').trim(), x = (ff.elements[`tr.${l}.l`].value || '').replace(/\r/g, '').trim();
        if (!t) return `Fill the ${name} title.`;
        if (!x) return `Fill the ${name} text.`;
        if (t.length > SONG_TITLE_MAX) return `The ${name} title is too long (at most ${SONG_TITLE_MAX} letters).`;
        if (x.length > LYRICS_MAX) return `The ${name} text is too long (at most ${LYRICS_MAX} letters).`;
        trNew[l] = { songTitle: t, songLyrics: x };
      }
      payload.tr = JSON.stringify(trNew);
      delete payload.fix;
    }
    if (s) {
      payload.id = String(s.id);
      const same = v.title === s.songTitle && v.lyrics === (s.songLyrics || '').replace(/\r/g, '').trim()
        && v.title_eng === (s.songTitleEng || '') && JSON.stringify(v.fixObj) === JSON.stringify(normFix(s.fix))
        && (!tr || JSON.stringify(trNew) === JSON.stringify(trOld));
      if (same) return 'Nothing has changed.';
    } else payload.position = v.position;
    const ask = s ? (v.notify ? 'Save the correction and notify every devotee?' : 'Save the correction (no notification)?')
      : (v.notify ? `Add this ${tr ? 'chapter' : 'song'} and notify every devotee?` : `Add this ${tr ? 'chapter' : 'song'} without a notification?`);
    if (!liveOk(ask)) return '';
    $('#saveBtn').disabled = true;
    guard(async () => {
      if (!(await cfresh(C.book))) { $('#dlg').close(); return; }
      $('#dlg').close();
      await csave(s ? 'song-edit' : 'song-add', payload, `${book[1]}: ${s ? 'edit' : 'add'} ${v.title}`, v.notify);
    });
    return '';
  });
  const preview = () => {
    const v = songVal(f);
    $$('.count', f).forEach(c => {
      const n = (v[c.dataset.for] || '').length, max = c.dataset.for === 'title' ? SONG_TITLE_MAX : LYRICS_MAX;
      c.textContent = `${n} / ${max}`; c.classList.toggle('over', n > max);
    });
    $('#pvNotif').hidden = !v.notify;
    $('#pvNotif').innerHTML = `<b>${s ? `✎ ${esc(book[1])}: ತಿದ್ದಲಾಗಿದೆ` : `🆕 ${esc(book[1])}: ಹೊಸ ಹಾಡು`}</b>${esc(v.title || 'Title')}`;
    $('#pvBar').textContent = book[1];
    $('#pv').innerHTML = `<h3>${esc(v.title || 'Title')}</h3><p class="lyrics">${esc(v.lyrics || 'Song text')}</p>`;
  };
  f.oninput = preview; preview();
}

const normFix = fix => {
  const o = {};
  for (const l of ['mr', 'hi', 'en']) {
    const t = (fix?.[l]?.songTitle || '').trim(), x = (fix?.[l]?.songLyrics || '').trim();
    if (t || x) o[l] = { songTitle: t, songLyrics: x };
  }
  return o;
};
function songVal(f) {
  const g = n => (f.elements[n]?.value || '').replace(/\r/g, '').trim();
  const fixObj = normFix(Object.fromEntries(['mr', 'hi', 'en'].map(l => [l, { songTitle: g(`fix.${l}.t`), songLyrics: g(`fix.${l}.l`) }])));
  return { title: g('title'), title_eng: g('title_eng'), lyrics: g('lyrics'), position: g('position'),
    notify: f.elements.notify?.checked, fixObj, fix: JSON.stringify(fixObj) };
}

// ---------------- Nudimuttu: text and YouTube videos in one place ----------------

async function drawNtext(force) {
  const [content] = await Promise.all([cload('content.json', force), loadNudi()]);
  const items = (content.nudimuttugalu || []).map((x, i) => (typeof x === 'string' ? { id: i + 1, text: x } : x));
  const shown = items.filter(x => !x.archived), gone = items.filter(x => x.archived);
  // The video forms and Bulk paste check numbers against this list: the permanent IDs.
  S.nudi.list = shown.map(x => ({ n: x.id, text: x.text }));
  const host = $('#ntext .ccontent');
  const q = (C.nq || '').trim().toLowerCase();
  const list = C.nArchived ? gone : shown;
  const rows = list.map(x => ({ x, n: shown.indexOf(x) + 1 })).filter(({ x, n }) => !q || String(n) === q || String(x.id) === q || x.text.toLowerCase().includes(q));
  host.innerHTML = `<div class="row">
      <input type="search" id="ntSearch" placeholder="Search by number or text…" value="${esc(C.nq || '')}">
      <button id="ntArch">${C.nArchived ? `← Back (${shown.length})` : `Removed (${gone.length})`}</button>
      <button id="ntBulk" title="Many video links at once">Bulk paste videos</button>
      <button class="primary" id="ntNew">＋ New Nudimuttu</button></div>
    <div class="list">${rows.map(({ x, n }) => ncard(x, n)).join('') || '<div class="empty">Nothing here.</div>'}</div>`;
  $('#ntSearch').oninput = e => { C.nq = e.target.value; drawNtext().then(() => { const i = $('#ntSearch'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); };
  $('#ntArch').onclick = () => { C.nArchived = !C.nArchived; drawNtext(); };
  $('#ntBulk').onclick = () => bulkForm();
  $('#ntNew').onclick = () => ntextForm(null, shown.length);
  $$('.card.nudi', host).forEach(card => {
    const x = items.find(i => String(i.id) === card.dataset.id);
    const id = x.id, label = x.text.split('\n')[0].slice(0, 40);
    const links = S.nudi.items[String(id)] || [];
    const on = (sel, fn) => { const b = $(sel, card); if (b) b.onclick = () => guard(fn); };
    on('[data-edit]', () => ntextForm(x, shown.length));
    on('[data-vids]', () => { S.open = S.open === id ? null : id; drawNtext(); });
    on('[data-move]', async () => {
      const to = prompt(`Move this Nudimuttu to which number (1–${shown.length})?`);
      if (!to) return;
      if (!/^\d+$/.test(to) || +to < 1 || +to > shown.length) { alert(`Give a number from 1 to ${shown.length}.`); return; }
      if (await cfresh('content.json')) await csave('nudi-move', { id: String(id), position: to }, `Nudimuttu: move “${label}” to ${to}`);
    });
    on('[data-archive]', async () => {
      if (!confirm(`Remove this Nudimuttu from the app?\n\n${x.text}\n\nIt is kept (with its videos) and can be restored.`)) return;
      if (await cfresh('content.json')) await csave('nudi-archive', { id: String(id) }, `Nudimuttu: remove “${label}”`);
    });
    on('[data-restore]', async () => {
      if (await cfresh('content.json')) await csave('nudi-restore', { id: String(id) }, `Nudimuttu: restore “${label}”`);
    });
    // Videos (same checked forms as before)
    const order = (from, to) => { const o = links.map((_, i) => i + 1); o.splice(to, 0, o.splice(from, 1)[0]); return o.join(','); };
    $$('[data-up]', card).forEach(b => b.onclick = () => nudiRun('norder', { number: id, order: order(+b.dataset.up, +b.dataset.up - 1) }, `${id}`));
    $$('[data-down]', card).forEach(b => b.onclick = () => nudiRun('norder', { number: id, order: order(+b.dataset.down, +b.dataset.down + 1) }, `${id}`));
    $$('[data-del]', card).forEach(b => b.onclick = () => {
      const l = links[+b.dataset.del];
      if (confirm(`Remove the video “${l.title || l.id}”?`)) nudiRun('nremove', { number: id, which: l.id, all: 'false' }, `${id} – ${l.title || l.id}`);
    });
    $$('[data-replace]', card).forEach(b => b.onclick = () => {
      const l = links[+b.dataset.replace];
      const link = prompt(`New YouTube link in place of “${l.title || l.id}”:`);
      if (!link) return;
      if (!ytId(link)) { alert('That is not a YouTube video link.'); return; }
      nudiRun('nedit', { number: id, which: l.id, link }, `${id}`);
    });
  });
}

function ncard(x, n) {
  const links = S.nudi.items[String(x.id)] || [];
  const open = S.open === x.id;
  const vids = open ? `<div class="vids">${links.map((l, i) => `<div class="vid">
      <img src="https://i.ytimg.com/vi/${esc(l.id)}/mqdefault.jpg" alt="">
      <div class="t"><a href="https://youtu.be/${esc(l.id)}" target="_blank" rel="noopener">${esc(l.title || l.id)}</a>
        <div class="hint">${i + 1} of ${links.length}${l.by ? ' · added by ' + esc(l.by) : ''}</div></div>
      <div class="b"><button title="Move up" data-up="${i}" ${i === 0 ? 'disabled' : ''}>▲</button>
        <button title="Move down" data-down="${i}" ${i === links.length - 1 ? 'disabled' : ''}>▼</button>
        <button data-replace="${i}">Replace</button><button class="danger" data-del="${i}">Remove</button></div></div>`).join('')
    || '<div class="hint">No videos yet. Add links with Edit.</div>'}</div>` : '';
  return `<div class="card nudi" data-id="${x.id}"><div class="num">${x.archived ? '–' : n}</div>
    <div class="body"><div class="txt">${esc(x.text)}</div>
      <div class="meta">${links.length ? `<button class="badge" data-vids>▶ <span>Videos</span> ${links.length} ${open ? '▴' : '▾'}</button>` : '<span>No videos</span>'}
        <span>ID ${x.id}</span>${x.fix ? '<span class="badge">script fixes</span>' : ''}${x.archived ? `<span>removed ${esc(x.archived)}</span>` : ''}</div>${vids}</div>
    <div class="actions">${x.archived ? '<button data-restore>Restore</button>' : '<button data-edit>Edit</button><button data-move>Move</button><button class="danger" data-archive>Remove</button>'}</div></div>`;
}

function ntextForm(x, count) {
  const fx = (x && x.fix) || {};
  const have = x ? (S.nudi.items[String(x.id)] || []) : [];
  const room = MAX_LINKS - have.length;
  const f = dialog(`<h2>${x ? `Edit Nudimuttu (ID ${x.id})` : 'New Nudimuttu'}${testTag()}</h2>
    <label>Text (Kannada)<textarea name="text">${esc(x ? x.text : '')}</textarea><span class="count" data-for="text"></span></label>
    ${x ? '' : `<label>Number <span class="hint">(blank: at the end, ${count + 1})</span><input type="number" name="position" min="1" max="${count + 1}"></label>`}
    <label>YouTube videos to add <span class="hint">(optional, one link per line${x ? `; it has ${have.length} now, room for ${room} more. Reorder or remove them with ▶ on the card` : `; at most ${MAX_LINKS}`})</span>
      <textarea name="links" rows="3" placeholder="https://youtu.be/…" ${room <= 0 ? 'disabled' : ''}></textarea></label>
    <details ${x && x.fix ? 'open' : ''}><summary>Script corrections for Marathi / Hindi / English <span class="hint">(only where needed)</span></summary>
      ${['mr', 'hi', 'en'].map(l => `<label>${LANGS4.find(z => z[0] === l)[1]}<textarea name="fix.${l}" rows="3">${esc(fx[l] || '')}</textarea></label>`).join('')}
    </details>
    <label class="check"><input type="checkbox" name="notify" ${x ? '' : 'checked'}> Send a notification <span class="hint">(a tap opens Nudimuttugalu at this one)</span></label>`,
  ff => {
    const g = n => (ff.elements[n]?.value || '').replace(/\r/g, '').trim();
    const text = g('text');
    if (!text) return 'The text is needed.';
    if (text.length > NUDI_TEXT_MAX) return `Too long (at most ${NUDI_TEXT_MAX} letters).`;
    const links = g('links').split('\n').map(s => s.trim()).filter(Boolean);
    for (const l of links) if (!ytId(l)) return `“${l}” is not a YouTube video link.`;
    const ids = links.map(ytId);
    if (new Set(ids).size !== ids.length) return 'The same video is in the list twice.';
    if (ids.some(i => have.some(h => h.id === i))) return 'One of these videos is already linked here.';
    if (links.length > room) return `At most ${MAX_LINKS} videos per Nudimuttu (room for ${room} more).`;
    const fix = Object.fromEntries(['mr', 'hi', 'en'].map(l => [l, g(`fix.${l}`)]).filter(([, v]) => v));
    const notify = ff.elements.notify.checked;
    const textSame = x && text === x.text && JSON.stringify(fix) === JSON.stringify(x.fix || {});
    if (textSame && !links.length) return 'Nothing has changed.';
    const what = x ? (textSame ? `Add ${links.length} video(s)` : 'Save this correction' + (links.length ? ` and ${links.length} video(s)` : ''))
      : 'Add this Nudimuttu' + (links.length ? ` with ${links.length} video(s)` : '');
    if (!liveOk(`${what}${notify ? ' and notify every devotee' : ''}?`)) return '';
    guard(async () => {
      $('#dlg').close();
      if (x && textSame) {
        // Only videos: the Nudimuttu video form, as before.
        if (await freshNudi()) await startForm('nbulk', { lines: links.map(l => `${x.id}, ${l}`).join('\n'), notify: notify ? 'true' : 'false' }, `${x.id}: ${links.length} video(s)`);
        return;
      }
      if (!(await cfresh('content.json'))) return;
      const payload = { text, fix: JSON.stringify(fix), links: links.join('\n') };
      if (x) payload.id = String(x.id); else payload.position = g('position');
      await csave(x ? 'nudi-edit' : 'nudi-add', payload, `Nudimuttu: ${x ? 'edit' : 'add'} “${text.split('\n')[0].slice(0, 40)}”${links.length ? ` + ${links.length} video(s)` : ''}`, notify);
    });
    return '';
  });
  f.oninput = () => { const c = $('.count', f); const n = f.elements.text.value.length; c.textContent = `${n} / ${NUDI_TEXT_MAX}`; c.classList.toggle('over', n > NUDI_TEXT_MAX); };
  f.oninput();
}

// ---------------- whole small files (Utsava, Seva, Contact) ----------------

async function saveFile(file, data, label, ask) {
  if (!liveOk(ask)) return;
  if (!(await cfresh(file))) { $('#dlg').close(); return; }
  $('#dlg').close();
  await csave('file-set', { file, data: JSON.stringify(data) }, label);
}

async function mediaList() {
  return (await listDir(`${root()}content/media`)).map(f => f.name).filter(n => PHOTO_EXT.test(n));
}

// Utsava

async function drawUtsava(force) {
  const u = await cload('utsava.json', force);
  const host = $('#utsava .ccontent');
  host.innerHTML = `<div class="row"><span class="soft" style="flex:1">The festivals shown on the Utsava page, in this order.
      Photo albums are added through the Photos form, as before.</span>
      <button class="primary" id="fesNew">＋ New festival</button></div>
    <div class="list">${u.festivals.map((x, i) => `<div class="card fes" data-i="${i}">
      <div class="body"><h4>${esc(x.name?.kn || x.id)}</h4><div class="meta">
        <span>${esc(x.name?.en || '')}</span><span>${esc(x.when?.kn || '')}</span>
        <span>${x.dates ? '📅 ' + esc(x.dates.join(', ')) : x.yearly ? 'every year' : ''}</span>
        <span>${esc(x.place?.kn || '')}</span>
        <span>${themeSwatch(x.theme)} ${esc(THEME_NAMES[x.theme || ''] || x.theme)}${x.toran ? ' · toran' : ''}</span></div></div>
      <div class="actions"><button data-edit>Edit</button>
        <button data-up ${i === 0 ? 'disabled' : ''}>▲</button><button data-down ${i === u.festivals.length - 1 ? 'disabled' : ''}>▼</button>
        <button class="danger" data-del>Remove</button></div></div>`).join('')}</div>`;
  $('#fesNew').onclick = () => guard(() => fesForm(u, -1));
  $$('.card.fes', host).forEach(card => {
    const i = +card.dataset.i, x = u.festivals[i];
    const copy = () => JSON.parse(JSON.stringify(u));
    $('[data-edit]', card).onclick = () => guard(() => fesForm(u, i));
    const swap = j => guard(async () => { const d = copy(); [d.festivals[i], d.festivals[j]] = [d.festivals[j], d.festivals[i]]; await saveFile('utsava.json', d, `Utsava: move ${x.name?.en || x.id}`, 'Change the festival order in the app?'); });
    $('[data-up]', card).onclick = () => swap(i - 1);
    $('[data-down]', card).onclick = () => swap(i + 1);
    $('[data-del]', card).onclick = () => guard(async () => {
      if (u.festivals.length === 1) { alert('At least one festival must stay.'); return; }
      if (!confirm(`Remove “${x.name?.kn || x.id}” from the Utsava page?\n(The old version stays in GitHub history.)`)) return;
      const d = copy(); d.festivals.splice(i, 1);
      await saveFile('utsava.json', d, `Utsava: remove ${x.name?.en || x.id}`);
    });
  });
}

const THEME_NAMES = { '': 'Gold & saffron', blue: 'Blue & purple', green: 'Green & olive', maroon: 'Maroon & pink', amber: 'Amber' };
const THEME_COLORS = { '': ['#C98A1B', '#E8701A'], blue: ['#2B4C9B', '#6A3FA0'], green: ['#2E7D32', '#7C8B2A'], maroon: ['#7A1F2B', '#C2477A'], amber: ['#E0A100', '#F2C230'] };
const themeSwatch = t => { const c = THEME_COLORS[t || ''] || THEME_COLORS['']; return `<i class="swatch" style="background:linear-gradient(90deg,${c[0]},${c[1]})"></i>`; };

async function fesForm(u, i) {
  const x = i >= 0 ? u.festivals[i] : { id: '', days: 1, dates: [], name: {}, when: {}, programme: [{ title: {}, items: {} }], venue: {}, place: {}, map: '' };
  const media = await mediaList();
  const prog = x.programme && x.programme.length ? x.programme : [{ title: {}, items: {} }];
  dialog(`<h2>${i >= 0 ? 'Edit festival' : 'New festival'}${testTag()}</h2>
    <div class="two">
      <label>Short ID <span class="hint">(English letters, never changes; e.g. guru-purnima)</span><input type="text" name="id" value="${esc(x.id)}" ${i >= 0 ? 'readonly' : ''}></label>
      <label>Days<input type="number" name="days" min="1" max="30" value="${esc(x.days || 1)}"></label>
    </div>
    <label>Dates <span class="hint">(YYYY-MM-DD, separated by commas; first day of each year's festival)</span><input type="text" name="dates" value="${esc((x.dates || []).join(', '))}"></label>
    ${x.yearly ? `<p class="hint">This festival also repeats every year on its own (${esc(JSON.stringify(x.yearly))}); that is kept.</p>` : ''}
    ${four('name', 'Name', x.name)}
    ${four('when', 'When (tithi, length)', x.when)}
    ${prog.map((p, k) => `${prog.length > 1 || (p.title && p.title.kn) ? four(`pt${k}`, `Programme part ${k + 1}: heading`, p.title) : ''}
      ${four(`pi${k}`, `Programme${prog.length > 1 ? ' part ' + (k + 1) : ''}: one line per item`, p.items, true)}`).join('')}
    ${four('venue', 'Venue (full address)', x.venue)}
    ${four('place', 'Place (short)', x.place)}
    <label>Map link<input type="text" name="map" value="${esc(x.map || '')}" placeholder="https://maps.app.goo.gl/…"></label>
    <label>Cover picture (optional) <span class="hint">To add one, <a href="${MEDIA_UPLOAD}${root()}content/media" target="_blank" rel="noopener">upload it on GitHub</a>, then reopen this form. Never cropped.</span>
      <select name="cover"><option value="">None</option>${media.map(m => `<option ${x.cover === 'media/' + m ? 'selected' : ''} value="media/${esc(m)}">${esc(m)}</option>`).join('')}</select></label>
    <label>Home theme on the festival day(s) <span class="hint">(the app's top bar takes these colours on its own, and goes back to normal the next day)</span>
      <div class="themes">${Object.entries(THEME_NAMES).map(([k, n]) => `<label class="theme"><input type="radio" name="theme" value="${k}" ${(x.theme === 'gold' ? '' : x.theme || '') === k ? 'checked' : ''}>${themeSwatch(k)} ${esc(n)}</label>`).join('')}</div></label>
    <label class="check"><input type="checkbox" name="toran" ${x.toran ? 'checked' : ''}> Show toran under the top bar</label>`,
  f => {
    const g = n => (f.elements[n]?.value || '').trim();
    const d = JSON.parse(JSON.stringify(x));
    d.id = g('id');
    if (!/^[a-z0-9-]{2,40}$/.test(d.id)) return 'The ID must be small English letters, digits and “-”.';
    if (i < 0 && u.festivals.some(y => y.id === d.id)) return 'That ID is already used.';
    d.days = parseInt(g('days'), 10) || 1;
    const dates = g('dates').split(/[,\s]+/).filter(Boolean);
    if (dates.some(t => !/^\d{4}-\d{2}-\d{2}$/.test(t) || isNaN(Date.parse(t)))) return 'Each date must look like 2027-02-18.';
    if (dates.length || !x.yearly) d.dates = dates; else delete d.dates;
    for (const k of ['name', 'when', 'venue', 'place']) d[k] = readFour(f, k);
    const miss = missing4(d.name);
    if (miss.length) return `The name is missing in: ${miss.join(', ')}.`;
    d.programme = prog.map((p, k) => ({ title: f.elements[`pt${k}.kn`] ? readFour(f, `pt${k}`) : (p.title || { kn: '', mr: '', hi: '', en: '' }), items: readFour(f, `pi${k}`, true) }));
    d.map = g('map');
    if (d.map && !d.map.startsWith('https://')) return 'The map link must start with https://';
    if (g('cover')) d.cover = g('cover'); else delete d.cover;
    const th = (f.querySelector('[name=theme]:checked') || {}).value || '';
    if (th && th !== 'gold') d.theme = th; else delete d.theme;
    if (f.elements.toran.checked) d.toran = true; else delete d.toran;
    const all = JSON.parse(JSON.stringify(u));
    if (i >= 0) all.festivals[i] = d; else all.festivals.push(d);
    if (JSON.stringify(all) === JSON.stringify(u)) return 'Nothing has changed.';
    guard(() => saveFile('utsava.json', all, `Utsava: ${i >= 0 ? 'edit' : 'add'} ${d.name.en || d.id}`, 'Save this festival to the app?'));
    return '';
  });
}

// Seva · Bank · UPI

async function drawSeva(force) {
  const s = await cload('seva.json', force);
  const host = $('#seva .ccontent');
  const shown = s.sevas.filter(x => !x.archived);
  host.innerHTML = `<div class="card"><div class="body"><h4>🏦 Bank and UPI</h4>
      <div class="meta"><span>UPI <b>${esc(s.upi.id)}</b></span><span>A/c <b>${esc(s.bank.accNo)}</b></span><span>IFSC <b>${esc(s.bank.ifsc)}</b></span>
      ${s.changed ? `<span>last changed ${esc(s.changed)}</span>` : ''}</div>
      <p class="hint">Changing these shows devotees a “details updated” note for 30 days, and their saved QR is replaced.</p>
      <label class="r80"><input type="checkbox" class="switch" id="r80" ${s.receipt80g ? 'checked' : ''}><span><b>Show the 80G line on receipts</b><br><span class="hint">“Donation exempt under 80G · Reg ${esc(s.bank.reg80g || '—')}”</span></span></label></div>
      <div class="actions"><button id="bankEdit">Edit bank / UPI</button><button id="rcPrev">👁 Preview receipt</button><button id="bankPrev">👁 Preview bank share</button></div></div>
    <div class="row" style="margin-top:12px"><b style="flex:1">Sevas (${shown.length})</b><button id="donEdit">Donation amounts</button><button class="primary" id="sevaNew">＋ New seva</button></div>
    <div class="list">${s.sevas.map((x, i) => `<div class="card seva" data-i="${i}">
      <div class="num">${esc(x.icon || '🙏')}</div>
      <div class="body"><h4>${esc(x.name?.kn)}</h4><div class="meta"><span>${esc(x.name?.en)}</span><span><b>₹${esc(x.amount)}</b></span>${x.archived ? '<span>removed</span>' : ''}</div>
      <div class="meta"><span class="fstate${sevaDays(x).length ? '' : ' on'}">${esc(daysText(x))}</span>${whenText(x) ? `<span>🕖 ${esc(whenText(x))}</span>` : ''}${x.group ? `<span>📂 ${esc(typeof x.group === 'string' ? x.group : x.group.en || x.group.kn)}</span>` : ''}${x.featured ? '<span class="fstate on">⭐ highlighted</span>' : ''}</div></div>
      <div class="actions">${x.archived ? '<button data-restore>Restore</button>' : `<button data-edit>Edit</button>
        <button data-up ${i === 0 ? 'disabled' : ''}>▲</button><button data-down ${i === s.sevas.length - 1 ? 'disabled' : ''}>▼</button>
        <button class="danger" data-del>Remove</button>`}</div></div>`).join('')}</div>`;
  const copy = () => JSON.parse(JSON.stringify(s));
  $('#bankEdit').onclick = () => bankForm(s);
  $('#r80').onchange = ev => guard(async () => {
    const want = ev.target.checked;
    ev.target.checked = !want;   // shown as saved only after the save
    if (want && !s.bank.reg80g) { alert('Add the 80G registration in “Edit bank / UPI” first.'); return; }
    const d = copy(); d.receipt80g = want;
    await saveFile('seva.json', d, `Seva: 80G line on receipts ${want ? 'on' : 'off'}`, want ? 'Show the 80G line on every seva receipt?' : 'Stop showing the 80G line on receipts?');
  });
  $('#rcPrev').onclick = () => { const x = shown[0] || {}; receiptView({ receipt: 'R-0000-0001', sevaName: x.name?.en, seva: x.id, amount: x.amount || 101, name: 'Devotee name', upiRef: '123456789012', lang: 'kn', t: new Date() }, s, true); };
  $('#bankPrev').onclick = () => bankShareView(s);
  $('#donEdit').onclick = () => guard(async () => {
    const v = prompt('Quick amounts on the Donate screen (₹, separated by commas):', s.donate.amounts.join(', '));
    if (!v) return;
    const amounts = v.split(/[,\s]+/).filter(Boolean).map(Number);
    if (!amounts.length || amounts.some(a => !Number.isInteger(a) || a <= 0)) { alert('Whole rupee amounts only.'); return; }
    const d = copy(); d.donate.amounts = amounts; if (!amounts.includes(d.donate.default)) d.donate.default = amounts[Math.min(2, amounts.length - 1)];
    await saveFile('seva.json', d, 'Seva: donation amounts', 'Change the donation amounts in the app?');
  });
  $('#sevaNew').onclick = () => sevaForm(s, -1);
  $$('.card.seva', host).forEach(card => {
    const i = +card.dataset.i, x = s.sevas[i];
    const on = (sel, fn) => { const b = $(sel, card); if (b) b.onclick = () => guard(fn); };
    on('[data-edit]', () => sevaForm(s, i));
    const swap = j => async () => { const d = copy(); [d.sevas[i], d.sevas[j]] = [d.sevas[j], d.sevas[i]]; await saveFile('seva.json', d, `Seva: move ${x.name?.en}`, 'Change the seva order in the app?'); };
    on('[data-up]', swap(i - 1)); on('[data-down]', swap(i + 1));
    on('[data-del]', async () => { if (!confirm(`Remove “${x.name?.kn}” from the app? It can be restored.`)) return; const d = copy(); d.sevas[i].archived = new Date().toISOString().slice(0, 10); await saveFile('seva.json', d, `Seva: remove ${x.name?.en}`); });
    on('[data-restore]', async () => { const d = copy(); delete d.sevas[i].archived; await saveFile('seva.json', d, `Seva: restore ${x.name?.en}`, 'Show this seva in the app again?'); });
  });
}

function sevaForm(s, i) {
  const x = i >= 0 ? s.sevas[i] : { id: '', icon: '🙏', name: {}, note: '', amount: '' };
  dialog(`<h2>${i >= 0 ? 'Edit seva' : 'New seva'}${testTag()}</h2>
    <div class="two"><label>Icon (one emoji)<input type="text" name="icon" value="${esc(x.icon || '')}"></label>
      <label>Amount (₹)<input type="number" name="amount" min="1" value="${esc(x.amount)}"></label></div>
    ${four('name', 'Name', x.name)}
    <fieldset class="four"><legend>Days this seva is done <span class="hint">(none ticked = every day)</span></legend>
      <div class="days">${WEEK.map(([k, n]) => `<label class="day"><input type="checkbox" name="day.${k}" ${sevaDays(x).includes(k) ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div></fieldset>
    ${four('when', 'When it\'s done (optional: all 4 or none), like “7 am, during Guru puja”', typeof x.when === 'string' ? sameFour(x.when) : x.when)}
    ${four('group', 'Group (optional: all 4 or none), like “Abhisheka” — sevas with the same group are listed together', typeof x.group === 'string' ? sameFour(x.group) : x.group)}
    <label class="check"><input type="checkbox" name="featured" ${x.featured ? 'checked' : ''}> Highlight at the top of the Seva list <span class="hint">(one seva only, like Annadana)</span></label>
    ${four('note4', 'Short line on the highlighted card (optional: all 4 or none)', x.note4)}
    <label>Payment note <span class="hint">(shown in the devotee's UPI app; English letters)</span><input type="text" name="note" maxlength="50" value="${esc(x.note || '')}"></label>`,
  f => {
    const g = n => (f.elements[n]?.value || '').trim();
    const d = JSON.parse(JSON.stringify(s));
    const y = { ...x, icon: g('icon'), amount: parseInt(g('amount'), 10), name: readFour(f, 'name'), note: g('note') };
    const miss = missing4(y.name);
    if (miss.length) return `The name is needed in all 4 languages (missing: ${miss.join(', ')}).`;
    const days = WEEK.map(([k]) => k).filter(k => f.elements[`day.${k}`]?.checked);
    if (days.length && days.length < 7) y.days = days; else delete y.days;
    const w = readFour(f, 'when'), wn = LANGS4.filter(([l]) => w[l]).length;
    if (wn && wn < 4) return `“When it's done” is needed in all 4 languages, or leave all 4 empty (missing: ${missing4(w).join(', ')}).`;
    if (wn) y.when = w; else delete y.when;
    for (const [k, label] of [['group', 'The group'], ['note4', 'The highlighted-card line']]) {
      const v = readFour(f, k), n = LANGS4.filter(([l]) => v[l]).length;
      if (n && n < 4) return `${label} is needed in all 4 languages, or leave all 4 empty (missing: ${missing4(v).join(', ')}).`;
      if (n) y[k] = v; else delete y[k];
    }
    if (f.elements.featured?.checked) y.featured = true; else delete y.featured;
    if (!(y.amount > 0)) return 'Give the amount in whole rupees.';
    if (!y.note) y.note = y.name.en;
    if (i < 0) {
      let id = y.name.en.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'seva';
      while (d.sevas.some(z => z.id === id)) id += '_2';
      y.id = id; d.sevas.push(y);
    } else d.sevas[i] = y;
    if (y.featured) d.sevas.forEach(z => { if (z !== y && z.featured) delete z.featured; });
    if (JSON.stringify(d) === JSON.stringify(s)) return 'Nothing has changed.';
    guard(() => saveFile('seva.json', d, `Seva: ${i >= 0 ? 'edit' : 'add'} ${y.name.en}`, 'Save this seva to the app?'));
    return '';
  });
}

function bankForm(s) {
  const b = s.bank, u = s.upi;
  dialog(`<h2>Bank and UPI${testTag()}</h2>
    <p class="warn">⚠ Devotees send money to these details. Check every digit against the bank's papers before saving.</p>
    <div class="two"><label>UPI ID<input type="text" name="upi" value="${esc(u.id)}"></label>
      <label>UPI payee name (as the bank has it)<input type="text" name="payee" value="${esc(u.payee || '')}"></label></div>
    <label>QR link <span class="hint">(the text inside the bank's QR, starts with upi://pay?)</span><input type="text" name="qr" value="${esc(u.qrUri)}"></label>
    <div class="two"><label>Account number<input type="text" name="acc" value="${esc(b.accNo)}" autocomplete="off"></label>
      <label>Account number again<input type="text" name="acc2" value="${esc(b.accNo)}" autocomplete="off"></label></div>
    <div class="two"><label>IFSC<input type="text" name="ifsc" value="${esc(b.ifsc)}"></label>
      <label>Account name (exact)<input type="text" name="accName" value="${esc(b.accName)}"></label></div>
    <div class="two"><label>80G registration<input type="text" name="reg80g" value="${esc(b.reg80g || '')}"></label>
      <label>CSR number<input type="text" name="csr" value="${esc(b.csr || '')}"></label></div>
    <div class="two"><label>NGO Darpan<input type="text" name="darpan" value="${esc(b.darpan || '')}"></label>
      <label>Trust registration<input type="text" name="trust" value="${esc(b.trust || '')}"></label></div>
    ${four('bankName', 'Bank name devotees see (Bank tab, share, receipts)', typeof b.bankName === 'object' && b.bankName ? b.bankName : { kn: 'ಯೂನಿಯನ್ ಬ್ಯಾಂಕ್ ಆಫ್ ಇಂಡಿಯಾ', mr: 'युनियन बँक ऑफ इंडिया', hi: 'यूनियन बैंक ऑफ इंडिया', en: 'Union Bank of India' })}
    ${four('accNameShow', 'Account name devotees see in the app (Bank tab, receipts)', b.accNameShow || { kn: b.accName, mr: b.accName, hi: b.accName, en: b.accName })}
    ${four('upiName', 'UPI name devotees see in the app (Pay with UPI)', u.name || { kn: u.payee, mr: u.payee, hi: u.payee, en: u.payee })}
    <p class="hint">The app shows these in each language (bank name from devotee app 9.34). If you change “Account name” or “UPI payee name” above and leave these as they were, they follow the new name.</p>`,
  f => {
    const g = n => (f.elements[n]?.value || '').trim();
    const acc = g('acc').replace(/\s/g, '');
    if (acc !== g('acc2').replace(/\s/g, '')) return 'The two account numbers are not the same.';
    if (!/^\d{6,20}$/.test(acc)) return 'The account number must be 6 to 20 digits.';
    const ifsc = g('ifsc').toUpperCase();
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return 'The IFSC code is not valid (like UBIN0537497).';
    if (!/^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$/.test(g('upi'))) return 'The UPI ID is not valid (like name@bank).';
    if (!g('qr').startsWith('upi://pay?')) return 'The QR link must start with upi://pay?';
    if (!g('qr').includes(`pa=${g('upi')}`)) return 'The QR link does not contain this UPI ID (pa=…). Check both.';
    const d = JSON.parse(JSON.stringify(s));
    Object.assign(d.upi, { id: g('upi'), payee: g('payee'), qrUri: g('qr') });
    Object.assign(d.bank, { accNo: acc, ifsc, accName: g('accName'), reg80g: g('reg80g'), csr: g('csr'), darpan: g('darpan'), trust: g('trust') });
    // The app shows these 4-language names. A language left as the old name follows the new one.
    const follow = (shown, oldName, newName) => {
      const o = {};
      for (const [l] of LANGS4) o[l] = (shown[l] || '').trim() === '' || ((shown[l] || '').trim() === (oldName || '').trim() && newName !== oldName) ? newName : shown[l].trim();
      return o;
    };
    d.bank.accNameShow = follow(readFour(f, 'accNameShow'), b.accName, d.bank.accName);
    d.upi.name = follow(readFour(f, 'upiName'), u.payee, d.upi.payee);
    if (!d.upi.name.kn) d.upi.name = follow(readFour(f, 'upiName'), u.payee, d.upi.payee || d.bank.accName);
    d.bank.bankName = readFour(f, 'bankName');
    { const m = missing4(d.bank.bankName); if (m.length) return `Bank name missing in: ${m.join(', ')}.`; }
    if (JSON.stringify(d) === JSON.stringify(s)) return 'Nothing has changed.';
    const moneyChanged = d.upi.id !== u.id || d.upi.qrUri !== u.qrUri || acc !== String(b.accNo) || ifsc !== b.ifsc || d.bank.accName !== b.accName;
    guard(() => saveFile('seva.json', d, 'Seva: bank / UPI details',
      moneyChanged ? `Change where devotees send money?\n\nUPI: ${d.upi.id}\nA/c: ${acc}\nIFSC: ${ifsc}\n\nDevotees will see a “details updated” note.` : 'Save these details?'));
    return '';
  });
}

// Contact

const WEB_TITLE = { kn: 'ಮಠದ ವೆಬ್‌ಸೈಟ್', mr: 'मठाची वेबसाइट', hi: 'मठ की वेबसाइट', en: 'Math website' };

async function drawContact(force) {
  const c = await cload('contact.json', force);
  const host = $('#contact .ccontent');
  host.innerHTML = `<div class="card"><div class="body"><h4>${esc(c.name?.kn)}</h4><div class="meta">
      <span>📞 ${esc(c.phone)}</span><span>🙏 <span>Seva bookings:</span> ${c.sevaWhatsapp ? esc(c.sevaWhatsapp) : `${esc(c.phone)} <span>(same as phone)</span>`}</span><span>✉ ${esc(c.email)}</span><span>📍 ${esc(c.place?.kn)}</span><span>🌐 ${c.website?.on ? esc(c.website.url) : 'Website: off'}</span>
      <span><span>Social links:</span> ${c.social.length}</span></div></div><div class="actions"><button class="primary" id="ctEdit">Edit</button></div></div>`;
  $('#ctEdit').onclick = () => contactForm(c);
}

function contactForm(c) {
  dialog(`<h2>Contact${testTag()}</h2>
    <div class="two"><label>Phone<input type="text" name="phone" value="${esc(c.phone)}"></label>
      <label>Email<input type="text" name="email" value="${esc(c.email)}"></label></div>
    <label>Seva booking WhatsApp number <span class="hint">(devotees' seva booking requests go here on WhatsApp; blank = the phone number above, which must then have WhatsApp)</span>
      <input type="text" name="sevaWhatsapp" value="${esc(c.sevaWhatsapp || '')}" placeholder="+91 …"></label>
    <div class="two"><label>Map link<input type="text" name="maps" value="${esc(c.maps)}"></label>
      <label>WhatsApp channel link<input type="text" name="whatsapp" value="${esc(c.whatsapp)}"></label></div>
    ${four('name', 'Math name', c.name)}
    ${four('place', 'Address / place', c.place)}
    ${four('placeShort', 'Place (short)', c.placeShort)}
    <fieldset class="four" style="grid-template-columns:1fr"><legend>Math website <span class="hint">(a card on the app's Contact page; switch it off to hide it, no new app needed)</span></legend>
      <label class="chk"><input type="checkbox" name="webOn" ${c.website?.on ? 'checked' : ''}> <span>Show the website in the app</span></label>
      <label>Website link<input type="text" name="webUrl" value="${esc(c.website?.url || '')}" placeholder="https://…"></label></fieldset>
    ${four('webTitle', 'Website card title', c.website?.title || WEB_TITLE)}
    <fieldset class="four" style="grid-template-columns:1fr"><legend>Social and other links <span class="hint">(shown on the app's Contact page, in this order; at most ${SOCIAL_MAX})</span></legend>
      <div id="socRows"></div>
      <div><button type="button" id="socAdd">＋ Add a link</button></div></fieldset>`,
  f => {
    const g = n => (f.elements[n]?.value || '').trim();
    const d = JSON.parse(JSON.stringify(c));
    Object.assign(d, { phone: g('phone'), email: g('email'), maps: g('maps'), whatsapp: g('whatsapp'),
      name: readFour(f, 'name'), place: readFour(f, 'place'), placeShort: readFour(f, 'placeShort') });
    if (!/^\+?[\d\s-]{8,16}$/.test(d.phone)) return 'The phone number is not valid.';
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(d.email)) return 'The email is not valid.';
    d.sevaWhatsapp = g('sevaWhatsapp');
    if (d.sevaWhatsapp && !/^\+?\d{10,15}$/.test(d.sevaWhatsapp.replace(/[\s-]/g, ''))) return 'The seva booking WhatsApp number is not valid (like +91 99806 13267).';
    if (!d.sevaWhatsapp && !c.sevaWhatsapp) delete d.sevaWhatsapp;
    for (const k of ['name', 'place']) { const m = missing4(d[k]); if (m.length) return `${k === 'name' ? 'Math name' : 'Address'} missing in: ${m.join(', ')}.`; }
    d.social = [];
    for (const row of $$('.socrow', f)) {
      const k = row.dataset.k, base = rows[k] || {};
      if (f.elements[`socdel${k}`].checked) continue;
      const x = { ...base, type: f.elements[`soct${k}`].value, url: g(`soc${k}`), label: readFour(f, `socl${k}`) };
      if (!x.url) return 'A link is empty: fill it in or tick “Remove”.';
      if (!x.url.startsWith('https://')) return `“${x.url}” must start with https://`;
      const miss = missing4(x.label);
      if (miss.length) return `The name of the ${x.url} link is missing in: ${miss.join(', ')}.`;
      d.social.push(x);
    }
    if (d.social.length > SOCIAL_MAX) return `At most ${SOCIAL_MAX} links.`;
    if ([d.maps, d.whatsapp].some(u => u && !u.startsWith('https://'))) return 'Every link must start with https://';
    const web = { on: !!f.elements.webOn?.checked, url: g('webUrl'), title: readFour(f, 'webTitle') };
    if (web.on || web.url || c.website) {
      if (web.on && !/^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/\S*)?$/.test(web.url)) return 'The Math website link must be a full https:// address.';
      const mw = missing4(web.title);
      if (web.on && mw.length) return `The website card title is missing in: ${mw.join(', ')}.`;
      d.website = web;
    }
    if (JSON.stringify(d) === JSON.stringify(c)) return 'Nothing has changed.';
    guard(() => saveFile('contact.json', d, 'Contact details', 'Save the contact details to the app?'));
    return '';
  });
  const rows = c.social.map(x => ({ ...x }));
  const host = $('#socRows');
  const addRow = (x, k) => {
    const el = document.createElement('div');
    el.className = 'socrow'; el.dataset.k = k;
    el.innerHTML = `<div class="two"><label>Kind<select name="soct${k}">${Object.entries(SOCIAL_TYPES).map(([t, v]) =>
        `<option value="${t}" ${x.type === t ? 'selected' : ''}>${v.icon} ${v.en}${v.now ? '' : ' (needs the next app update)'}</option>`).join('')}</select></label>
      <label>Link<input type="text" name="soc${k}" value="${esc(x.url || '')}" placeholder="https://…"></label></div>
      ${four(`socl${k}`, 'Name shown in the app', x.label)}
      <label class="check"><input type="checkbox" name="socdel${k}"> Remove this link</label><hr>`;
    host.appendChild(el);
    const sel = $(`[name=soct${k}]`, el);
    sel.onchange = () => { // a new kind: fill the usual name where it is still empty or the old default
      const was = SOCIAL_TYPES[x.type] || {}, now = SOCIAL_TYPES[sel.value];
      for (const [l] of LANGS4) {
        const inp = el.querySelector(`[name="socl${k}.${l}"]`);
        if (!inp.value || inp.value === (was.label || {})[l]) inp.value = now.label[l];
      }
      x.type = sel.value;
    };
  };
  rows.forEach(addRow);
  $('#socAdd').onclick = () => {
    if ($$('.socrow', host).length >= SOCIAL_MAX) { alert(`At most ${SOCIAL_MAX} links.`); return; }
    const x = { type: 'website', url: '', label: { ...SOCIAL_TYPES.website.label } };
    rows.push(x); addRow(x, rows.length - 1);
  };
}

const SOCIAL_MAX = 8;
// now: shown by the app already installed (v9.21); the others show after the next app update.
const SOCIAL_TYPES = {
  youtube: { icon: '▶', en: 'YouTube', now: true, label: { kn: 'ಯೂಟ್ಯೂಬ್', mr: 'यूट्यूब', hi: 'यूट्यूब', en: 'YouTube' } },
  instagram: { icon: '◎', en: 'Instagram', now: true, label: { kn: 'ಇನ್‌ಸ್ಟಾಗ್ರಾಮ್', mr: 'इन्स्टाग्राम', hi: 'इंस्टाग्राम', en: 'Instagram' } },
  facebook: { icon: 'f', en: 'Facebook', now: true, label: { kn: 'ಫೇಸ್‌ಬುಕ್', mr: 'फेसबुक', hi: 'फेसबुक', en: 'Facebook' } },
  facebook_page: { icon: 'f', en: 'Facebook page', now: true, label: { kn: 'ಫೇಸ್‌ಬುಕ್ ಪುಟ', mr: 'फेसबुक पेज', hi: 'फेसबुक पेज', en: 'Facebook page' } },
  whatsapp: { icon: '✆', en: 'WhatsApp', now: false, label: { kn: 'ವಾಟ್ಸ್‌ಆ್ಯಪ್', mr: 'व्हॉट्सॲप', hi: 'व्हाट्सऐप', en: 'WhatsApp' } },
  telegram: { icon: '✈', en: 'Telegram', now: false, label: { kn: 'ಟೆಲಿಗ್ರಾಮ್', mr: 'टेलिग्राम', hi: 'टेलीग्राम', en: 'Telegram' } },
  x: { icon: '𝕏', en: 'X (Twitter)', now: false, label: { kn: 'ಎಕ್ಸ್', mr: 'एक्स', hi: 'एक्स', en: 'X' } },
  website: { icon: '🌐', en: 'Website / other link', now: false, label: { kn: 'ವೆಬ್‌ಸೈಟ್', mr: 'वेबसाइट', hi: 'वेबसाइट', en: 'Website' } },
};

// ---------------- Parayana sankalpa (7 days) ----------------

/** Same rules as tools/content.py check_sankalpa: the 7 days read chapters 1..N once each, in order. */
function sankalpaProblem(d) {
  let expect = 1;
  for (let i = 0; i < 7; i++) {
    const x = d.days[i], n = i + 1;
    if (!Number.isInteger(x.from) || !Number.isInteger(x.to)) return `Day ${n}: give both chapters (from and to).`;
    if (x.from !== expect) {
      return x.from < expect ? `Day ${n} starts at ${x.from}: it repeats chapters. It should start at ${expect}.`
        : `Day ${n} starts at ${x.from}: it leaves out chapter ${expect}${x.from - 1 > expect ? '–' + (x.from - 1) : ''}. It should start at ${expect}.`;
    }
    if (x.to < x.from) return `Day ${n}: "to" (${x.to}) is before "from" (${x.from}).`;
    expect = x.to + 1;
    const filled = LANGS4.filter(([l]) => (x.note?.[l] || '').trim());
    if (filled.length && filled.length !== 4) return `Day ${n}: the note is needed in all 4 languages, or leave all 4 empty (missing: ${missing4(x.note).join(', ')}).`;
  }
  if (expect - 1 !== d.chapters) return `Day 7 must end at chapter ${d.chapters} (now it ends at ${expect - 1}).`;
  return '';
}

/** Even split of n chapters over 7 days: the first days get the extra chapter. */
function sankalpaSplit(n) {
  const out = []; let a = 1;
  for (let i = 0; i < 7; i++) { const c = Math.floor(n / 7) + (i < n % 7 ? 1 : 0); out.push([a, a + c - 1]); a += c; }
  return out;
}

async function drawSankalpa(force) {
  const s = await cload('sankalpa.json', force);
  const host = $('#sankalpa .ccontent');
  const rows = s.days.map((x, i) => `<tr><td>Day ${i + 1}</td><td>${x.from}–${x.to}</td><td>${x.to - x.from + 1}</td>
      <td class="soft">${x.note?.kn ? esc(x.note.kn) : '—'}</td></tr>`).join('');
  const bad = sankalpaProblem(s);
  host.innerHTML = `<div class="card"><div class="body">
      <h4>📿 ${esc(s.button?.kn || '')} <span class="badge" style="background:${s.enabled ? 'var(--saffron)' : '#9E9E9E'}">${s.enabled ? 'On in the app' : 'Off'}</span></h4>
      <div class="meta"><span><span>Chapters in 7 days:</span> ${s.chapters}</span><span>⏰ <span>Default reminder</span> ${esc(s.reminder)}</span><span>Version ${s.version || 1}</span></div>
      ${bad ? `<div class="banner bad">${esc(bad)}</div>` : ''}
      <table class="sktable"><thead><tr><th>Day</th><th>Chapters</th><th>Count</th><th>Note (ಕನ್ನಡ)</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="hint">Devotees who already started a sankalpa keep the plan they started with. A change here applies to sankalpas started after it.</p>
    </div><div class="actions"><button class="primary" id="skEdit">Edit</button></div></div>`;
  $('#skEdit').onclick = () => sankalpaForm(s);
}

function sankalpaForm(s) {
  const dayRow = (x, i) => `<div class="skrow" data-i="${i}">
      <div class="skline"><b>Day ${i + 1}</b>
        <label>From<input type="number" name="from${i}" min="1" max="${s.chapters}" value="${x.from}"></label>
        <label>To<input type="number" name="to${i}" min="1" max="${s.chapters}" value="${x.to}"></label>
        <span class="skcount"></span>
        <button type="button" class="sknote">${LANGS4.some(([l]) => x.note?.[l]) ? '✎ Note' : '＋ Note'}</button></div>
      <div class="sknotebox" ${LANGS4.some(([l]) => x.note?.[l]) ? '' : 'hidden'}>${four(`note${i}`, `Day ${i + 1} note (optional: fill all 4 languages, or leave all 4 empty)`, x.note)}</div></div>`;
  const f = dialog(`<h2>📿 Parayana sankalpa${testTag()}</h2>
    <label class="check"><input type="checkbox" name="enabled" ${s.enabled ? 'checked' : ''}> Show the 7-day sankalpa in the app</label>
    <div class="two"><label>Default reminder time<input type="time" name="reminder" value="${esc(s.reminder || '06:00')}"></label>
      <label>Chapters in Gurucharitamruta<input type="number" name="chapters" value="${s.chapters}" min="7" max="500"></label></div>
    <fieldset class="four" style="grid-template-columns:1fr"><legend>Chapters for each day <span class="hint">(every chapter once, in order, no gaps)</span></legend>
      ${s.days.map(dayRow).join('')}
      <div class="skfoot"><span id="skCheck"></span><button type="button" id="skSplit">⚖ Split evenly for me</button></div></fieldset>
    ${four('button', 'Button name in the app', s.button)}
    ${four('done', 'Message when the 7 days are complete', s.done, true)}`,
  f => {
    const d = read();
    const bad = sankalpaProblem(d);
    if (bad) return bad;
    for (const [k, label] of [['button', 'Button name'], ['done', 'Finish message']]) {
      const m = missing4(d[k]); if (m.length) return `${label} missing in: ${m.join(', ')}.`;
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(d.reminder)) return 'Choose the reminder time.';
    if (JSON.stringify(d) === JSON.stringify(s)) return 'Nothing has changed.';
    guard(() => saveFile('sankalpa.json', d, 'Parayana sankalpa plan', 'Save this sankalpa plan to the app?'));
    return '';
  });
  const num = n => { const v = (f.elements[n].value || '').trim(); return v === '' ? NaN : Number(v); };
  const read = () => {
    const d = JSON.parse(JSON.stringify(s));
    d.enabled = f.elements.enabled.checked;
    d.reminder = f.elements.reminder.value;
    d.chapters = num('chapters');
    d.days = s.days.map((x, i) => ({ ...x, from: num(`from${i}`), to: num(`to${i}`), note: readFour(f, `note${i}`) }));
    d.button = readFour(f, 'button');
    d.done = readFour(f, 'done');
    return d;
  };
  const refresh = () => {
    const d = read();
    $$('.skrow', f).forEach((r, i) => {
      const x = d.days[i], c = x.to - x.from + 1;
      $('.skcount', r).textContent = Number.isFinite(c) && c > 0 ? `${c} chapter${c === 1 ? '' : 's'}` : '';
    });
    const bad = Number.isInteger(d.chapters) ? sankalpaProblem(d) : 'Give the number of chapters.';
    const el = $('#skCheck');
    el.textContent = bad || `✓ All ${d.chapters} chapters, each once`;
    el.className = bad ? 'skbad' : 'skok';
  };
  f.oninput = refresh;
  $$('.sknote', f).forEach(b => { b.onclick = () => { const box = b.closest('.skrow').querySelector('.sknotebox'); box.hidden = !box.hidden; }; });
  $('#skSplit').onclick = () => {
    const n = num('chapters');
    if (!Number.isInteger(n) || n < 7) { alert('Give the number of chapters first.'); return; }
    sankalpaSplit(n).forEach(([a, b], i) => { f.elements[`from${i}`].value = a; f.elements[`to${i}`].value = b; });
    refresh();
  };
  refresh();
}

// ---------------- Patrike (monthly newsletter, v9.23) ----------------

const MONTHS_KN = ['ಜನವರಿ', 'ಫೆಬ್ರವರಿ', 'ಮಾರ್ಚ್', 'ಏಪ್ರಿಲ್', 'ಮೇ', 'ಜೂನ್', 'ಜುಲೈ', 'ಆಗಸ್ಟ್', 'ಸೆಪ್ಟೆಂಬರ್', 'ಅಕ್ಟೋಬರ್', 'ನವೆಂಬರ್', 'ಡಿಸೆಂಬರ್'];
const istMonth = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 7);
const monthName = id => { const [y, m] = id.split('-'); return `${MONTHS_KN[+m - 1]} ${y}`; };
const sameFour = t => ({ kn: t, mr: t, hi: t, en: t });

async function nudiIds(force) {
  const content = await cload('content.json', force);
  return (content.nudimuttugalu || []).map((x, i) => (typeof x === 'string' ? { id: i + 1, text: x } : x)).filter(x => !x.archived);
}

/** A draft for the month from the festivals and dated announcements. Nothing is sent. */
async function patrikeDraft(id) {
  const [u, nudis, ann] = await Promise.all([cload('utsava.json'), nudiIds(), loadFiles(`${root()}announcements/items`)]);
  const events = [];
  let cover = '';
  for (const f of u.festivals || []) {
    if (f.archived) continue;
    for (const d of f.dates || []) {
      if (d.slice(0, 7) !== id) continue;
      events.push({ day: d.slice(8, 10), text: { ...{ kn: '', mr: '', hi: '', en: '' }, ...(f.name || {}) } });
      if (!cover && f.cover) cover = f.cover;
    }
  }
  for (const a of ann) if ((a.date || '').slice(0, 7) === id) events.push({ day: a.date.slice(8, 10), text: sameFour(a.title) });
  events.sort((x, y) => x.day.localeCompare(y.day));
  const [y, m] = id.split('-').map(Number);
  const nudi = nudis.length ? nudis[(y * 12 + m) % nudis.length].id : 0;
  return { id, cover, message: { kn: '', mr: '', hi: '', en: '' }, events: events.slice(0, 12), nudi, published: false };
}

async function drawPatrike(force) {
  const p = await cload('patrike.json', force);
  const host = $('#patrike .ccontent');
  const issues = [...(p.issues || [])].sort((a, b) => b.id.localeCompare(a.id));
  const cur = istMonth();
  const has = issues.some(x => x.id === cur);
  host.innerHTML = `<div class="row"><span class="soft" style="flex:1">The monthly patrike shows only in the app's 🔔 list, pinned for its month.
      A draft stays here until you publish it; nothing is sent by itself.</span>
      ${has ? '' : `<button class="primary" id="ptNew">＋ Make ${esc(monthName(cur))} draft</button>`}</div>
    <div class="list">${issues.map(x => `<div class="card" data-id="${esc(x.id)}">
      ${x.cover ? `<img class="thumb" style="object-fit:contain" src="${esc(rawContent(x.cover))}" alt="">` : ''}
      <div class="body"><h4>📰 ${esc(monthName(x.id))} <span class="badge" style="background:${x.published ? 'var(--saffron)' : '#9E9E9E'}">${x.published ? 'Published' : 'Draft'}</span></h4>
        <div class="msgtxt">${esc(x.message?.kn || '(no message yet)')}</div>
        <div class="meta"><span>${(x.events || []).length} events</span><span>💬 Nudimuttu ${esc(x.nudi || '—')}</span>
          ${x.publishedAt ? `<span>Sent ${esc(fmtTime(Date.parse(x.publishedAt)))}</span>` : ''}</div></div>
      <div class="actions"><button data-edit>Edit</button>${x.published ? '' : '<button class="primary" data-pub>Publish + notify</button>'}</div></div>`).join('')
      || '<div class="empty">No patrike yet.</div>'}</div>`;
  const nb = $('#ptNew');
  if (nb) nb.onclick = () => guard(async () => patrikeForm(p, await patrikeDraft(cur), true));
  $$('.card[data-id]', host).forEach(card => {
    const x = issues.find(i => i.id === card.dataset.id);
    $('[data-edit]', card).onclick = () => guard(() => patrikeForm(p, x, false));
    const pb = $('[data-pub]', card);
    if (pb) pb.onclick = () => guard(() => patrikeSave(p, x, true));
  });
}

const rawContent = f => `https://raw.githubusercontent.com/${OWNER}/${REPO}/main/${root()}content/${f}`;

function patrikeProblem(x) {
  let m = missing4(x.message || {});
  if (m.length) return `The message from the math is missing in: ${m.join(', ')}.`;
  const sv = x.seva || {};
  if (LANGS4.some(([l]) => sv[l]) && (m = missing4(sv)).length) return `The seva line is missing in: ${m.join(', ')} (or leave all 4 empty).`;
  if ((x.events || []).length > 12) return 'At most 12 events.';
  for (const [i, e] of (x.events || []).entries()) {
    if (!/^\d{1,2}(-\d{1,2})?$/.test(e.day || '')) return `Event ${i + 1}: the date must be a day like 18 or 18-20.`;
    if ((m = missing4(e.text || {})).length) return `Event ${i + 1} is missing in: ${m.join(', ')}.`;
  }
  if (!Number.isInteger(x.nudi) || x.nudi < 0) return 'Choose a Nudimuttu number.';
  return '';
}

async function patrikeSave(p, x, publish) {
  const bad = patrikeProblem(x);
  if (bad) { alert(bad); return false; }
  if (!(await cfresh('patrike.json'))) { $('#dlg').close(); return false; }
  const ask = publish ? `Publish the ${monthName(x.id)} patrike and send a notification to every devotee now?` : `Save the ${monthName(x.id)} patrike as a draft (devotees don't see it)?`;
  if (!liveOk(ask)) return false;
  const d = JSON.parse(JSON.stringify(p));
  const y = JSON.parse(JSON.stringify(x));
  if (publish) { y.published = true; y.publishedAt = new Date().toISOString(); }
  d.issues = (d.issues || []).filter(i => i.id !== y.id);
  d.issues.push(y);
  d.issues.sort((a, b) => a.id.localeCompare(b.id));
  $('#dlg').close();
  const payload = { file: 'patrike.json', data: JSON.stringify(d) };
  if (publish) payload.publish = y.id;
  await csave('file-set', payload, `Patrike ${y.id}${publish ? ': publish' : ': draft'}`, !!publish);
  return true;
}

async function patrikeForm(p, x, isNew) {
  const [media, nudis] = await Promise.all([mediaList(), nudiIds()]);
  let events = JSON.parse(JSON.stringify(x.events || []));
  const evRows = () => events.map((e, i) => `<div class="ptev" data-i="${i}"><div class="skline"><b>Event ${i + 1}</b>
      <label>Day<input type="text" name="ed${i}" value="${esc(e.day)}" placeholder="18"></label>
      <button type="button" class="danger" data-rm="${i}">Remove</button></div>${four(`et${i}`, `Event ${i + 1}`, e.text)}</div>`).join('');
  const f = dialog(`<h2>📰 Patrike · ${esc(monthName(x.id))}${testTag()}</h2>
    <div class="grid"><div>
    <label>Cover picture (optional; never cropped) <span class="hint">To add one, <a href="${MEDIA_UPLOAD}${root()}content/media" target="_blank" rel="noopener">upload it on GitHub</a>, then reopen this form.</span>
      <select name="cover"><option value="">None</option>${media.map(m => `<option ${x.cover === 'media/' + m ? 'selected' : ''} value="media/${esc(m)}">${esc(m)}</option>`).join('')}</select></label>
    ${four('message', 'Message from the math (all 4 languages)', x.message, true)}
    ${four('seva', 'Seva line (optional: all 4 or none)', x.seva)}
    <fieldset class="four" style="grid-template-columns:1fr"><legend>Events this month</legend><div id="ptEvents">${evRows()}</div>
      <button type="button" id="ptAdd">＋ Add event</button></fieldset>
    <label>Nudimuttu of the month<select name="nudi">${nudis.map(n => `<option value="${n.id}" ${n.id === x.nudi ? 'selected' : ''}>${n.id} · ${esc(String(n.text || '').slice(0, 60))}</option>`).join('')}</select></label>
    <label class="check"><input type="checkbox" name="pub" ${x.published ? 'checked disabled' : ''}> Publish now and notify devotees <span class="hint">(untick = save as a draft)</span></label>
    </div><div><div class="phone"><div class="bar">📰 ಪತ್ರಿಕೆ</div><div class="pv" id="ptPv"></div></div></div></div>`,
  form => {
    const y = read();
    const bad = patrikeProblem(y);
    if (bad) return bad;
    const publish = !x.published && form.elements.pub.checked;
    if (!publish && !isNew && JSON.stringify(y) === JSON.stringify(x)) return 'Nothing has changed.';
    guard(() => patrikeSave(p, y, publish));
    return '';
  });
  const syncEvents = () => { events = events.map((e, i) => ({ day: (f.elements[`ed${i}`]?.value || '').trim(), text: readFour(f, `et${i}`) })); };
  const redraw = () => {
    $('#ptEvents').innerHTML = evRows();
    $$('[data-rm]', f).forEach(b => b.onclick = () => { syncEvents(); events.splice(+b.dataset.rm, 1); redraw(); });
    preview();
  };
  const read = () => {
    syncEvents();
    const y = { ...JSON.parse(JSON.stringify(x)), cover: f.elements.cover.value, message: readFour(f, 'message'), events: JSON.parse(JSON.stringify(events)),
      nudi: parseInt(f.elements.nudi.value, 10) || 0 };
    const sv = readFour(f, 'seva');
    if (LANGS4.some(([l]) => sv[l])) y.seva = sv; else delete y.seva;
    return y;
  };
  const preview = () => {
    const y = read();
    const n = nudis.find(z => z.id === y.nudi);
    $('#ptPv').innerHTML = (y.cover ? `<img style="object-fit:contain;max-height:220px" src="${esc(rawContent(y.cover))}" alt="">` : '')
      + `<h3>${esc(monthName(y.id))}</h3>`
      + `<p>${esc(y.message.kn || '…')}</p>`
      + (y.events.length ? `<div class="d"><b>ಈ ತಿಂಗಳ ಕಾರ್ಯಕ್ರಮಗಳು</b></div>` + y.events.map(e => `<p>📅 ${esc(e.day)} · ${esc(e.text.kn)}</p>`).join('') : '')
      + (y.seva ? `<p>🙏 ${esc(y.seva.kn)}</p>` : '')
      + (n ? `<div class="d"><b>💬 ನುಡಿಮುತ್ತು</b></div><p>${esc(String(n.text || ''))}</p>` : '')
      + `<div class="until">📤 WhatsApp ಗೆ ಚಿತ್ರವಾಗಿ ಹಂಚಿ</div>`;
    const err = patrikeProblem(y);
    $('#saveBtn').textContent = !x.published && f.elements.pub.checked ? 'Publish + notify' : 'Save';
    $('.err', f).textContent = err && err.startsWith('Event') ? err : '';
  };
  f.oninput = preview;
  $('#ptAdd').onclick = () => { syncEvents(); if (events.length >= 12) { alert('At most 12 events.'); return; } events.push({ day: '', text: {} }); redraw(); };
  redraw();
}

// ---------------- Pages ----------------

async function drawPages(force) {
  const file = C.lang === 'kn' ? 'content.json' : `i18n/${C.lang}/content.json`;
  const content = await cload(file, force);
  const page = content.pages?.[C.page];
  const host = $('#pages .ccontent');
  const tabs = page && page.tabs;
  host.innerHTML = `<div class="row">
      <select id="pgSel">${Object.entries(PAGE_NAMES).map(([k, n]) => `<option value="${k}" ${k === C.page ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
      <div class="tabs" style="margin:0">${LANGS4.map(([l, n]) => `<button data-lang="${l}" class="${l === C.lang ? 'on' : ''}">${n}</button>`).join('')}</div></div>
    ${!page ? `<div class="empty">This page has no ${esc(LANGS4.find(x => x[0] === C.lang)[1])} version yet: the app shows Kannada. Save one here to add it.</div>` : ''}
    ${tabs ? '<div class="empty">This page has tabs (one per Swamiji). Changing it here comes in the next update.</div>' : ''}
    ${!tabs ? `<form id="pgForm" class="pageedit">
      <label>Title<input type="text" name="title" value="${esc(page?.title || '')}"></label>
      <div id="blocks"></div>
      <div class="row"><button type="button" data-addb="text">＋ Paragraph</button><button type="button" data-addb="heading">＋ Heading</button>
        <button type="button" data-addb="image">＋ Picture</button><span style="flex:1"></span>
        <button class="primary" type="submit">Save page</button></div>
      <p class="hint"><span>Pictures:</span> <a href="${MEDIA_UPLOAD}${root()}content/media" target="_blank" rel="noopener">upload on GitHub</a> <span>first (they show full width, never cropped). The app's built-in banner and signature are kept as they are.</span></p>
    </form>` : ''}`;
  $('#pgSel').onchange = e => guard(async () => { C.page = e.target.value; await drawPages(); });
  $$('[data-lang]', host).forEach(b => b.onclick = () => guard(async () => { C.lang = b.dataset.lang; await drawPages(); }));
  if (tabs) return;
  const media = await mediaList();
  let blocks = JSON.parse(JSON.stringify(page?.blocks || [{ type: 'text', text: '' }]));
  const draw = () => {
    $('#blocks').innerHTML = blocks.map((b, i) => `<div class="blk" data-i="${i}">
      <div class="bh"><b>${{ text: 'Paragraph', heading: 'Heading', image: 'Picture', banner: 'Banner (built in)', signature: 'Signature (built in)' }[b.type] || b.type}</b>
        <span style="flex:1"></span><button type="button" data-bu ${i === 0 ? 'disabled' : ''}>▲</button>
        <button type="button" data-bd ${i === blocks.length - 1 ? 'disabled' : ''}>▼</button><button type="button" class="danger" data-bx>✕</button></div>
      ${b.type === 'text' || b.type === 'heading' ? `<textarea data-t rows="${b.type === 'heading' ? 1 : 6}">${esc(b.text || '')}</textarea>` : ''}
      ${b.type === 'image' ? `<select data-img><option value="">Choose…</option>${(String(b.image || '').startsWith('media/') || !b.image ? '' : `<option selected value="${esc(b.image)}">${esc(b.image)} (built in)</option>`)}${media.map(m => `<option ${b.image === 'media/' + m ? 'selected' : ''} value="media/${esc(m)}">${esc(m)}</option>`).join('')}</select>` : ''}
    </div>`).join('');
    $$('.blk').forEach(el => {
      const i = +el.dataset.i;
      const t = $('[data-t]', el); if (t) t.oninput = () => { blocks[i].text = t.value; };
      const s = $('[data-img]', el); if (s) s.onchange = () => { blocks[i].image = s.value; };
      $('[data-bu]', el).onclick = () => { [blocks[i - 1], blocks[i]] = [blocks[i], blocks[i - 1]]; draw(); };
      $('[data-bd]', el).onclick = () => { [blocks[i + 1], blocks[i]] = [blocks[i], blocks[i + 1]]; draw(); };
      $('[data-bx]', el).onclick = () => { if (confirm('Delete this part of the page?')) { blocks.splice(i, 1); draw(); } };
    });
  };
  draw();
  $$('[data-addb]', host).forEach(b => b.onclick = () => { blocks.push(b.dataset.addb === 'image' ? { type: 'image', image: '' } : { type: b.dataset.addb, text: '' }); draw(); });
  $('#pgForm').onsubmit = ev => {
    ev.preventDefault();
    guard(async () => {
      const title = $('#pgForm').title.value.trim();
      const out = blocks.filter(b => (b.type !== 'text' && b.type !== 'heading') || (b.text || '').trim())
        .filter(b => b.type !== 'image' || b.image);
      if (!title) { alert('The page needs a title.'); return; }
      if (!out.some(b => b.type === 'text' || b.type === 'heading')) { alert('The page needs some text.'); return; }
      if (page && JSON.stringify({ title, blocks: out }) === JSON.stringify({ title: page.title, blocks: page.blocks })) { alert('Nothing has changed.'); return; }
      if (!liveOk(`Save “${PAGE_NAMES[C.page]}” (${LANGS4.find(x => x[0] === C.lang)[1]}) to the app?`)) return;
      if (!(await cfresh(file))) return;
      await csave('page-set', { page: C.page, lang: C.lang, data: JSON.stringify({ title, blocks: out }) }, `Page ${C.page} (${C.lang})`);
    });
  };
}

// ---------------- ⚙ Features (v9.24): on/off switches for the new features ----------------
// v1.0.2: three tabs: App features · Side menu ☰ · Home screen. Side menu and Home lines: a missing key = On.

const FEATURE_LIST = [
  ['family', '🙏', 'Family blessings', 'Side menu “ನನ್ನ ಕುಟುಂಬ” and the morning blessing notifications'],
  ['prayers', '🙏', 'Prarthane (prayers)', 'Side menu “ಪ್ರಾರ್ಥನೆ”: send form, My prayers, and your 🙏 Prayers inbox'],
  ['sevaReceipts', '🧾', 'Seva payment receipts', '“ನಾನು ಪಾವತಿಸಿದ್ದೇನೆ” on seva pages, My sevas, receipts'],
  ['sharePicture', '🟢', 'Share as picture', 'WhatsApp picture on Nudimuttu and festival pages (the ▶ video icon stays either way)'],
  ['annadana', '🍚', 'Annadana days', 'Side menu “ಅನ್ನದಾನ ದಿನಗಳು”: calendar, booking form, today’s annadana in 🔔'],
  ['search', '🔍', 'Search', '🔍 in the Home top bar: songs, Nudimuttu, festivals and announcements'],
  ['darshan', '🛕', 'Darshan timings', 'Side menu “ದರ್ಶನ ಸಮಯ”, the open/closed pill on Home, aarti reminders (set the times in 🛕 Darshan)'],
];

/** Side menu lines in the devotee app's groups. [key, icon, ಕನ್ನಡ, English, where]:
 *  where 'menu' = features.json menu.<key>; 'f' = the App features switch of that name (same setting);
 *  'always' = no switch (Settings); 'contact' = set in Contact. */
const MENU_GROUPS = [
  ['ದಿನನಿತ್ಯ', 'Daily', [
    ['updates', '📢', 'ಹೊಸದೇನು', 'What’s new', 'menu'],
    ['panchang', '🌅', 'ಇಂದಿನ ಪಂಚಾಂಗ', 'Today’s panchanga', 'menu'],
    ['japa', '📿', 'ಜಪ ಮಾಲೆ', 'Japa mala', 'menu'],
    ['darshan', '🛕', 'ದರ್ಶನ ಸಮಯ', 'Darshan timings', 'f'],
    ['sankalpa', '🙏', 'ಸಪ್ತಾಹ ಸಂಕಲ್ಪ', 'Saptaha sankalpa', 'menu'],
    ['prayers', '🕯', 'ಪ್ರಾರ್ಥನೆ', 'Prayer', 'f'],
    ['family', '👪', 'ನನ್ನ ಕುಟುಂಬ', 'My family', 'f']]],
  ['ಸೇವೆ', 'Seva', [
    ['sevaReceipts', '🧾', 'ನನ್ನ ಸೇವೆಗಳು', 'My sevas', 'f'],
    ['annadana', '🍚', 'ಅನ್ನದಾನ ದಿನಗಳು', 'Annadana days', 'f']]],
  ['ಮಾಹಿತಿ', 'About', [
    ['book', '📖', 'ಗ್ರಂಥ ಪರಿಚಯ', 'About the book (8 pages)', 'menu'],
    ['itihasa', '🛕', 'ಶ್ರೀ ಮಠದ ಇತಿಹಾಸ', 'History of the Math', 'menu'],
    ['nannaBagge', '👤', 'ನನ್ನ ಬಗ್ಗೆ', 'About me', 'menu'],
    ['contact', '☎', 'ಸಂಪರ್ಕಿಸಿ', 'Contact', 'menu'],
    ['website', '🌐', 'ಶ್ರೀ ಮಠದ ವೆಬ್‌ಸೈಟ್', 'Math website', 'contact']]],
  ['ಆ್ಯಪ್', 'App', [
    ['settings', '⚙', 'ಸೆಟ್ಟಿಂಗ್ಸ್', 'Settings', 'always'],
    ['share', '📤', 'ಅಪ್ಲಿಕೇಶನ್ ಹಂಚಿರಿ', 'Share the app', 'menu']]],
];

const HOME_GROUPS = [
  ['', 'Top of the Home screen', [
    ['slides', '🖼', 'ಮೇಲಿನ ಚಿತ್ರಗಳು', 'Photo slides at the top'],
    ['darshanPill', '🛕', 'ದರ್ಶನ ಸ್ಥಿತಿ', 'Darshan open/closed pill'],
    ['nextFest', '📅', 'ಮುಂದಿನ ಉತ್ಸವ', 'Next festival']]],
  ['', 'Cards', [
    ['kavyaLahari', '📜', 'ಕಾವ್ಯ ಲಹರಿ', 'Kavya Lahari'],
    ['kavyaSudha', '📖', 'ಕಾವ್ಯ ಸುಧಾ', 'Kavya Sudha'],
    ['kavyamruta', '🪷', 'ಕಾವ್ಯಾಮೃತ', 'Kavyamruta'],
    ['parampare', '🎵', 'ಗುರು ಪರಂಪರೆ ಹಾಡುಗಳು', 'Guru parampare songs'],
    ['siddhaStory', '📕', 'ಶ್ರೀ ಸಿದ್ಧ ಶಂಕರ ಸ್ವಾಮಿ ಚರಿತ್ರೆ', 'Siddha Shankar charitre'],
    ['guruCharite', '📗', 'ಶ್ರೀ ಶಂಕರಾನಂದ ಸ್ವಾಮಿ ಚರಿತ್ರೆ', 'Shankarananda charitre'],
    ['guruStuti', '🙏', 'ಶ್ರೀ ಶಂಕರಾನಂದ ಸ್ವಾಮಿ ಸ್ತುತಿ', 'Shankarananda stuti'],
    ['nudimuttu', '💬', 'ನುಡಿಮುತ್ತುಗಳು', 'Nudimuttu'],
    ['audio', '🎧', 'ಭಜನೆ ಮತ್ತು ಪ್ರವಚನ', 'Bhajane and pravachana'],
    ['utsava', '🎉', 'ಶ್ರೀ ಮಠದ ಉತ್ಸವಗಳು', 'Utsavas'],
    ['favourites', '❤', 'ಮೆಚ್ಚಿನವು', 'Favourites'],
    ['seva', '🪔', 'ಸೇವೆ ಮತ್ತು ದೇಣಿಗೆ', 'Seva and donation']]],
];

let featTab = 'app';
/** On/off of one line in a draft features.json: side menu / Home keys are On unless set false. */
const featOn = (d, tab, key, where) => tab === 'app' || where === 'f' ? !!d[key]
  : ((d[tab] || {})[key] !== false);

async function drawFeatures(force) {
  const f = await cload('features.json', force);
  const host = $('#features .ccontent');
  const d = JSON.parse(JSON.stringify(f));
  const tabs = [['app', 'App features'], ['menu', 'Side menu ☰'], ['home', 'Home screen']];
  const sw = (tab, key, where, on) => `<input type="checkbox" class="switch" data-tab="${tab}" data-f="${key}" data-w="${where || ''}" ${on ? 'checked' : ''}>`;
  const line = (tab, [key, icon, kn, en, where]) => {
    const on = featOn(d, tab, key, where);
    const right = where === 'always' ? `<span class="fstate on">Always shown</span>`
      : where === 'contact' ? `<span class="hint fnote">Set in ☎ Contact</span>` : sw(tab, key, where, on);
    const note = where === 'f' ? `<span class="hint fnote">Same switch as App features</span>` : '';
    return `<label class="feat fline" data-key="${tab}.${key}">
      <span class="ficon fbadge">${icon}</span><span class="ftext"><b class="notr">${esc(kn)}</b>
      <span class="hint">${esc(en)} <span class="fchg" hidden>Changed</span></span>${note}</span>${right}</label>`;
  };
  const groups = (tab, list) => list.map(([kn, en, items]) => `<div class="fgroup">
      <div class="fghead"><span>${esc(en)}</span>${kn ? ` · <span class="notr">${esc(kn)}</span>` : ''}</div>
      <div class="fcard">${items.map(it => line(tab, it)).join('')}</div></div>`).join('');
  const body = {
    app: () => `<p class="hint">Switch a feature on or off for every devotee. Off = it disappears from the app (menu, buttons,
        notifications) with no empty gap. What devotees saved on their phone is kept, and comes back when you switch it on again.</p>
      <div class="feats">${FEATURE_LIST.map(([k, icon, name, what]) => `<label class="feat">
        <span class="ficon">${icon}</span><span class="ftext"><b>${esc(name)}</b><span class="hint">${esc(what)}</span></span>
        <span class="fstate ${f[k] ? 'on' : ''}">${f[k] ? 'On' : 'Off'}</span>
        ${sw('app', k, '', f[k])}</label>`).join('')}</div>`,
    menu: () => `<p class="hint">Choose which lines devotees see in the ☰ side menu. A line that is off is hidden; its page and saved data stay. Changes reach phones when they next sync.</p>
      <p class="hint fneeds">Works in devotee app 1.0.2 and newer. Older versions show every line.</p>${groups('menu', MENU_GROUPS)}`,
    home: () => `<p class="hint">Choose which cards devotees see on the devotee app’s home screen. A card that is off is hidden; its pages and saved data stay. Changes reach phones when they next sync.</p>
      <p class="hint fneeds">Works in devotee app 1.0.2 and newer. Older versions show every card.</p>${groups('home', HOME_GROUPS)}`,
  };
  const saveLabel = { app: 'Save', menu: 'Save menu', home: 'Save home screen' };
  host.innerHTML = `<div class="card"><div class="body">
      <h4>⚙ Features in the app${testTag()}</h4>
      <div class="ftabs" role="tablist">${tabs.map(([k, n]) => `<button type="button" role="tab" data-tab="${k}" class="${k === featTab ? 'on' : ''}">${esc(n)}</button>`).join('')}</div>
      <div id="featBody">${body[featTab]()}</div>
      <div class="row fbar" style="margin-top:12px;align-items:center">
        <button id="featCancel" disabled>Cancel</button>
        <button class="primary" id="featSave" disabled>${esc(saveLabel[featTab])}</button>
        <span class="hint">Phones pick it up the next time the app opens (or within a few minutes).</span></div>
    </div></div>`;
  const read = () => {
    const x = JSON.parse(JSON.stringify(f));
    $$('input[data-f]', host).forEach(c => {
      const { tab, f: key, w } = c.dataset;
      if (tab === 'app' || w === 'f') x[key] = c.checked;
      else if (c.checked) { if (x[tab]) delete x[tab][key]; }   // On = no key (a missing key means On)
      else x[tab] = Object.assign({}, x[tab], { [key]: false });
    });
    for (const t of ['menu', 'home']) if (x[t] && !Object.keys(x[t]).length) delete x[t];
    return x;
  };
  const changes = x => {
    const out = [];
    if (featTab === 'app') FEATURE_LIST.forEach(([k, , n]) => { if (!!x[k] !== !!f[k]) out.push([n, !!x[k]]); });
    else (featTab === 'menu' ? MENU_GROUPS : HOME_GROUPS).forEach(([, , items]) => items.forEach(([k, , kn, en, w]) => {
      if (w === 'always' || w === 'contact') return;
      const a = featOn(f, featTab, k, w), b = featOn(x, featTab, k, w);
      if (a !== b) out.push([`${kn} (${en})`, b]);
    }));
    return out;
  };
  host.oninput = () => {
    $$('input[data-f]', host).forEach(c => {
      const row = c.closest('label');
      const st = row.querySelector('.fstate');
      if (st) { st.textContent = c.checked ? 'On' : 'Off'; st.classList.toggle('on', c.checked); }
      const chg = row.querySelector('.fchg');
      if (chg) chg.hidden = c.checked === featOn(f, c.dataset.tab, c.dataset.f, c.dataset.w);
    });
    const dirty = JSON.stringify(read()) !== JSON.stringify(f);
    $('#featSave').disabled = !dirty;
    $('#featCancel').disabled = !dirty;
  };
  $$('.ftabs button', host).forEach(b => b.onclick = () => {
    if (b.dataset.tab === featTab) return;
    if (!$('#featSave').disabled && !confirm('Leave without saving your changes?')) return;
    featTab = b.dataset.tab;
    drawFeatures();
  });
  $('#featCancel').onclick = () => drawFeatures();
  $('#featSave').onclick = () => guard(async () => {
    const x = read();
    const ch = changes(x);
    if (featTab === 'app') {
      const list = ch.map(([n, on]) => `${n}: ${on ? 'On' : 'Off'}`);
      await saveFile('features.json', x, `Features: ${list.join(', ')}`, `Change in the app for every devotee?\n\n${list.join('\n')}`);
      return;
    }
    const off = ch.filter(c => !c[1]).map(c => c[0]), on = ch.filter(c => c[1]).map(c => c[0]);
    const what = featTab === 'menu' ? 'side menu' : 'Home screen';
    const ask = [featTab === 'menu' ? 'Change the side menu for every devotee?' : 'Change the Home screen for every devotee?',
      off.length ? `\nHidden for every devotee:\n${off.join('\n')}` : '',
      on.length ? `\nShown again:\n${on.join('\n')}` : ''].filter(Boolean).join('\n');
    const label = `Features · ${what}: ${[...off.map(n => `${n} Off`), ...on.map(n => `${n} On`)].join(', ')}`;
    await saveFile('features.json', x, label, ask);
  });
}

// ---------------- 🛕 Darshan timings (v1.0.1): weekly sessions, aarti, special days, closed today ----------------

const DWEEK = [['mon', 'ಸೋಮವಾರ', 'Monday'], ['tue', 'ಮಂಗಳವಾರ', 'Tuesday'], ['wed', 'ಬುಧವಾರ', 'Wednesday'], ['thu', 'ಗುರುವಾರ', 'Thursday'],
  ['fri', 'ಶುಕ್ರವಾರ', 'Friday'], ['sat', 'ಶನಿವಾರ', 'Saturday'], ['sun', 'ಭಾನುವಾರ', 'Sunday']];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
let dsSeq = 0;
/** Timing edits never notify: only “Close today” does (else an edit on a closed day would notify again). */
async function saveDarshan(x, label, ask) {
  if (!liveOk(ask)) return;
  if (!(await cfresh('darshan.json'))) { $('#dlg').close(); return; }
  $('#dlg').close();
  await csave('file-set', { file: 'darshan.json', data: JSON.stringify(x) }, label, false);
}
const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const sessText = list => (list || []).length ? list.map(x => `${x.open}–${x.close}`).join(' · ') : 'No darshan';

function sessionsProblem(where, list) {
  let last = '';
  for (const [i, x] of (list || []).entries()) {
    if (!HHMM.test(x.open || '') || !HHMM.test(x.close || '')) return `${where}, session ${i + 1}: choose both times.`;
    if (x.close <= x.open) return `${where}, session ${i + 1}: it must close after it opens.`;
    if (last && x.open < last) return `${where}: sessions must be in time order and must not overlap.`;
    last = x.close;
    const m = missing4(x.name || {}); if (m.length) return `${where}, session ${i + 1}: the name is missing in: ${m.join(', ')}.`;
  }
  return '';
}

/** Same rules as tools/content.py check_darshan, so the form says what is wrong before saving. */
function darshanProblem(d) {
  let m = missing4(d.place || {}); if (m.length) return `The place name is missing in: ${m.join(', ')}.`;
  for (const [k, , en] of DWEEK) { const p = sessionsProblem(en, d.weekly[k]); if (p) return p; }
  for (const [i, a] of (d.aarti || []).entries()) {
    if (!HHMM.test(a.time || '')) return `Aarti ${i + 1}: choose the time.`;
    m = missing4(a.name || {}); if (m.length) return `Aarti ${i + 1}: the name is missing in: ${m.join(', ')}.`;
  }
  const at = d.aartiTimes;
  if (at) {
    const pair = (where, p) => {
      p = p || {};
      if ((p.m && !HHMM.test(p.m)) || (p.e && !HHMM.test(p.e))) return `Aarti times, ${where}: choose the time again.`;
      if (p.m && p.e && p.e <= p.m) return `Aarti times, ${where}: the evening aarti must be after the morning aarti.`;
      return '';
    };
    const p = at.mode === 'byday' ? DWEEK.map(([k, , en]) => pair(en, (at.week || {})[k])).find(Boolean) : pair('every day', at.same);
    if (p) return p;
    if (at.today) { const q = pair('only today', at.today); if (q) return q; }
  }
  const seen = new Set();
  for (const x of d.special || []) {
    if (!/^20\d\d-\d\d-\d\d$/.test(x.date || '')) return 'Every special day needs a date.';
    if (seen.has(x.date)) return `${x.date} is there twice.`;
    seen.add(x.date);
    m = missing4(x.name || {}); if (m.length) return `${x.date}: the name is missing in: ${m.join(', ')}.`;
    if (!x.closed) { if (!(x.sessions || []).length) return `${x.date}: add a session, or mark the day closed.`; const p = sessionsProblem(x.date, x.sessions); if (p) return p; }
  }
  if (d.closedToday?.date) { m = missing4(d.closedToday.message || {}); if (m.length) return `The “closed today” message is missing in: ${m.join(', ')}.`; }
  if (d.phone && !/^\+?\d{10,15}$/.test(d.phone.replace(/[ -]/g, ''))) return 'The phone number is not valid (like +91 99806 13267).';
  if (d.mapUrl && !/^https:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|www\.google\.com\/maps|maps\.google\.com)\//.test(d.mapUrl)) return 'The map link must be a Google Maps link (https://maps.app.goo.gl/…).';
  return '';
}

async function drawDarshan(force) {
  const d = await cload('darshan.json', force);
  const f = await cload('features.json', force);
  const host = $('#darshan .ccontent');
  const today = istToday(), closed = d.closedToday?.date === today;
  const special = (d.special || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  host.innerHTML = `<div class="card"><div class="body">
      <h4>🛕 Darshan timings${testTag()} <span class="fstate ${f.darshan ? 'on' : ''}">${f.darshan ? 'On in the app' : 'Off: devotees don’t see it yet'}</span></h4>
      <p class="hint">India time. Devotees see open / closed worked out from these times; nobody has to switch it by hand.
        Turn the whole feature on or off in ⚙ Features.</p></div></div>
    <div class="card ${closed ? 'warn' : ''}"><div class="body">
      <h4>${closed ? '⛔ Darshan is closed today' : 'Close darshan today'}</h4>
      ${closed ? `<p>${esc(d.closedToday.message?.kn || '')}</p><p class="hint">Turns off by itself at midnight.</p>` : '<p class="hint">For an eclipse or a sudden closure. Turns off by itself at midnight.</p>'}
      <div class="row">${closed ? '<button id="dsOpen">Open darshan again today</button>' : '<button class="primary" id="dsClose">Close today…</button>'}</div>
    </div></div>
    <div class="card"><div class="body"><h4>Weekly timings</h4>
      <div class="list">${DWEEK.map(([k, kn, en]) => `<div class="meta"><span><b>${kn}</b> ${en}</span><span>${esc(sessText(d.weekly[k]))}</span></div>`).join('')}</div>
      <div class="meta"><span>${d.phone ? '📞 ' + esc(d.phone) : 'No phone'}</span><span>${d.mapUrl ? '📍 map link set' : 'No map link'}</span></div>
      <div class="row"><button class="primary" id="dsWeek">Edit weekly timings and details</button></div></div></div>
    ${aartiCard(d)}
    <div class="card"><div class="body"><h4>Special days</h4>
      <p class="hint">On a special day these timings replace the weekly ones. Past days can be removed.</p>
      <div class="list">${special.map(x => `<div class="meta" data-date="${esc(x.date)}"><span><b>${esc(x.date)}</b> ${esc(x.name?.kn || '')}</span>
        <span>${x.closed ? 'Closed all day' : esc(sessText(x.sessions))}</span>${x.date < today ? '<span class="soft">past</span>' : ''}
        <button data-sedit>Edit</button><button data-sdel>Remove</button></div>`).join('') || '<p class="soft">None.</p>'}</div>
      <div class="row"><button class="primary" id="dsNew">＋ New special day</button></div></div></div>`;
  const copy = () => JSON.parse(JSON.stringify(d));
  $('#dsWeek').onclick = () => darshanWeekForm(d);
  $('#dsAarti').onclick = () => darshanAartiForm(d);
  if ($('#dsAartiUsual')) $('#dsAartiUsual').onclick = () => aartiUseUsual(d);
  $('#dsNew').onclick = () => darshanSpecialForm(d, null);
  $$('[data-sedit]', host).forEach(b => { b.onclick = () => darshanSpecialForm(d, b.parentElement.dataset.date); });
  $$('[data-sdel]', host).forEach(b => {
    b.onclick = () => guard(async () => {
      const date = b.parentElement.dataset.date, x = copy();
      x.special = x.special.filter(s => s.date !== date);
      if (!liveOk(`Remove the special day ${date}?`)) return;
      if (!(await cfresh('darshan.json'))) return;
      await csave('file-set', { file: 'darshan.json', data: JSON.stringify(x) }, `Darshan: remove special day ${date}`, false);
    });
  });
  if (closed) $('#dsOpen').onclick = () => guard(async () => {
    const x = copy(); x.closedToday = { date: '', message: { kn: '', mr: '', hi: '', en: '' } };
    if (!liveOk('Open darshan again today? Devotees see the normal timings again.')) return;
    if (!(await cfresh('darshan.json'))) return;
    await csave('file-set', { file: 'darshan.json', data: JSON.stringify(x) }, 'Darshan: open again today', false);
  });
  else $('#dsClose').onclick = () => darshanCloseForm(d);
}

// ---- 🪔 Aarti times (admin 1.0.2): morning and evening, the same every day or by day ----
// The app reads only "aarti" (today's list). The Content: Save form and the nightly "Aarti: today's times"
// job fill it from "aartiTimes"; a blank time means no aarti then.
const AARTI_NAMES = {
  m: { kn: 'ಬೆಳಿಗ್ಗೆ ಆರತಿ', mr: 'सकाळची आरती', hi: 'सुबह की आरती', en: 'Morning aarti' },
  e: { kn: 'ಸಂಜೆ ಆರತಿ', mr: 'सायंकाळची आरती', hi: 'शाम की आरती', en: 'Evening aarti' },
};
/** The admin's aarti times; from the older single "aarti" list when not set yet. */
function aartiPlan(d) {
  if (d.aartiTimes) return JSON.parse(JSON.stringify(d.aartiTimes));
  const ts = (d.aarti || []).map(a => a.time).filter(Boolean).sort();
  const same = { m: ts.find(t => t < '12:00') || '', e: ts.find(t => t >= '12:00') || '' };
  return { mode: 'same', same, week: Object.fromEntries(DWEEK.map(([k]) => [k, { ...same }])) };
}
const istWeekday = () => DWEEK[(new Date(Date.now() + 330 * 60000).getUTCDay() + 6) % 7][0];
/** Today's usual pair (same every day, or this weekday's), without an "Only today" change. */
const aartiUsual = plan => (plan.mode === 'byday' ? (plan.week || {})[istWeekday()] : plan.same) || {};
/** An "Only today" change that is for today (an older one no longer counts: the nightly job removes it). */
const aartiOne = plan => (plan.today && plan.today.date === istToday() ? plan.today : null);
function aartiToday(plan) {
  const p = aartiOne(plan) || aartiUsual(plan);
  return ['m', 'e'].filter(k => p[k]).map(k => ({ name: AARTI_NAMES[k], time: p[k] }));
}
const ampm = t => {
  if (!t) return '—';
  const [h, m] = t.split(':').map(Number);
  return `${(h + 11) % 12 + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const dayEn = k => DWEEK.find(x => x[0] === k)[2];

function aartiCard(d) {
  const p = aartiPlan(d), today = istWeekday(), one = aartiOne(p), u = aartiUsual(p);
  const rows = p.mode === 'byday'
    ? DWEEK.map(([k, kn, en]) => `<div class="meta aday${k === today ? ' today' : ''}"><span><b>${kn}</b> <span>${en}</span>${k === today ? ' <span class="fstate on">Today</span>' : ''}</span>
        <span>☀ ${ampm((p.week[k] || {}).m)}</span><span>🌙 ${ampm((p.week[k] || {}).e)}</span></div>`).join('')
    : `<div class="meta"><span>☀ Morning aarti <b>${ampm(p.same.m)}</b></span><span>🌙 Evening aarti <b>${ampm(p.same.e)}</b></span></div>`;
  const oneBox = one ? `<div class="aone"><div class="aonet"><span>Today only</span> · <span class="notr">${istToday()}</span></div>
      <div class="meta"><span>☀ Morning aarti <b>${ampm(one.m)}</b></span><span>🌙 Evening aarti <b>${ampm(one.e)}</b></span></div>
      <p class="hint">The usual times come back by themselves tomorrow at 12:01 AM. Next week is not changed.</p>
      <div class="row"><button id="dsAartiUsual">Use the usual times today</button></div></div>` : '';
  return `<div class="card"><div class="body"><h4>🪔 Aarti times <span class="fstate on">${p.mode === 'byday' ? 'By day' : 'Same every day'}</span></h4>
      ${oneBox}
      ${one ? `<div class="meta"><span>Usual today:</span><span>☀ ${ampm(u.m)}</span><span>🌙 ${ampm(u.e)}</span></div>` : ''}
      <div class="list">${rows}</div>
      <p class="hint">Devotees see these in ದರ್ಶನ ಸಮಯ and their aarti reminder follows them.${p.mode === 'byday' ? ' Each day’s times go to the app just after midnight.' : ''}</p>
      <div class="row"><button class="primary" id="dsAarti">Change aarti time</button></div></div></div>`;
}

/** Back to the usual times today: the "Only today" change is removed. */
function aartiUseUsual(d) {
  const x = JSON.parse(JSON.stringify(d));
  x.aartiTimes = aartiPlan(d);
  delete x.aartiTimes.today;
  x.aarti = aartiToday(x.aartiTimes);
  guard(() => saveDarshan(x, 'Darshan: usual aarti times today', 'Use the usual aarti times today?'));
}

/** Change for: only today (the default), every <this weekday>, or every day (same every day or by day). */
function darshanAartiForm(d) {
  const p = aartiPlan(d), wk = istWeekday(), u = aartiUsual(p), one = aartiOne(p);
  const pair = (pre, v) => `<div class="row"><label>☀ Morning aarti<input type="time" name="${pre}.m" value="${esc(v.m || '')}"></label>
    <label>🌙 Evening aarti<input type="time" name="${pre}.e" value="${esc(v.e || '')}"></label></div>`;
  const opt = (v, title, hint, on) => `<label class="aopt"><input type="radio" name="scope" value="${v}" ${on ? 'checked' : ''}>
    <span><b>${title}</b><span class="hint">${hint}</span></span></label>`;
  const f = dialog(`<h2>🪔 Change aarti time${testTag()}</h2>
    <div class="ascope" role="radiogroup" aria-label="Change for"><div class="aslabel">Change for</div>
      ${opt('today', 'Only today', `<span>Usual times come back tomorrow</span> · <span class="notr">${istToday()}</span>`, true)}
      ${opt('weekday', `<span>Every</span> <span>${dayEn(wk)}</span>`, 'Changes the weekly By-day time', false)}
      ${opt('all', 'Every day', 'Same every day, or a time for each day of the week', false)}</div>
    <div id="arOne">${pair('one', one || u)}
      <p class="hint"><span>Usual today:</span> <span class="notr">${ampm(u.m)} · ${ampm(u.e)}</span></p></div>
    <div id="arWk" hidden>${pair('wk', u)}</div>
    <div id="arAll" hidden>
      <div class="aseg" role="radiogroup" aria-label="Aarti times"><label><input type="radio" name="mode" value="same" ${p.mode !== 'byday' ? 'checked' : ''}> Same every day</label>
        <label><input type="radio" name="mode" value="byday" ${p.mode === 'byday' ? 'checked' : ''}> By day</label></div>
      <div id="arSame" ${p.mode === 'byday' ? 'hidden' : ''}>${pair('same', p.same || {})}</div>
      <div id="arWeek" ${p.mode === 'byday' ? '' : 'hidden'}>
        ${DWEEK.map(([k, kn, en]) => `<h3 style="margin:12px 0 0">${kn} · ${en}</h3>${pair(`w.${k}`, (p.week || {})[k] || {})}`).join('')}
        <div class="row"><button type="button" id="arCopy">Use Monday’s times for every day</button></div></div></div>
    <p class="hint">Leave a time empty for no aarti then. Only the times change; the names stay “Morning aarti” and “Evening aarti” in all four languages.</p>`,
  form => {
    const x = read(), bad = darshanProblem(x);
    if (bad) return bad;
    if (JSON.stringify(x) === JSON.stringify(d)) return 'Nothing has changed.';
    const sc = scope();
    guard(() => saveDarshan(x, sc === 'today' ? 'Darshan: aarti time today only' : 'Darshan: aarti times',
      sc === 'today' ? 'Change today’s aarti time?' : 'Save these aarti times to the app?'));
    return '';
  });
  const v = n => f.elements[n].value;
  const scope = () => f.querySelector('input[name=scope]:checked').value;
  const read = () => {
    const x = JSON.parse(JSON.stringify(d)), t = aartiPlan(d), sc = scope();
    if (sc === 'today') {
      t.today = { date: istToday(), m: v('one.m'), e: v('one.e') };
    } else {
      delete t.today;   // a lasting change: today follows it too
      if (sc === 'weekday') {
        if (t.mode !== 'byday') t.week = Object.fromEntries(DWEEK.map(([k]) => [k, { ...(t.same || {}) }]));
        t.mode = 'byday';
        t.week[wk] = { m: v('wk.m'), e: v('wk.e') };
      } else {
        t.mode = f.querySelector('input[name=mode]:checked').value;
        t.same = { m: v('same.m'), e: v('same.e') };
        t.week = Object.fromEntries(DWEEK.map(([k]) => [k, { m: v(`w.${k}.m`), e: v(`w.${k}.e`) }]));
      }
    }
    x.aartiTimes = t;
    x.aarti = aartiToday(t);
    return x;
  };
  $('#arCopy').onclick = () => {
    for (const [k] of DWEEK.slice(1)) { f.elements[`w.${k}.m`].value = v('w.mon.m'); f.elements[`w.${k}.e`].value = v('w.mon.e'); }
    f.oninput();
  };
  f.oninput = () => {
    const sc = scope(), by = f.querySelector('input[name=mode]:checked').value === 'byday';
    $('#arOne').hidden = sc !== 'today'; $('#arWk').hidden = sc !== 'weekday'; $('#arAll').hidden = sc !== 'all';
    $('#arSame').hidden = by; $('#arWeek').hidden = !by;
    $('.err', f).textContent = darshanProblem(read());
  };
}

const sessRows = (pre, list) => `<div class="sess" data-pre="${pre}">${(list || []).map((x, i) => sessRow(pre, i, x)).join('')}</div>
  <button type="button" data-addsess="${pre}">＋ Add session</button>`;
const sessRow = (pre, i, x) => `<div class="sessrow" style="border:1px solid #e6d9cc;border-radius:10px;padding:8px;margin:6px 0">
  <div class="row"><label>Opens<input type="time" name="${pre}.${i}.open" value="${esc(x.open || '')}"></label>
  <label>Closes<input type="time" name="${pre}.${i}.close" value="${esc(x.close || '')}"></label>
  <button type="button" data-delsess>Remove session</button></div>${four(`${pre}.${i}.name`, 'Session name', x.name)}</div>`;

function readSessions(f, pre) {
  const out = [];
  $$(`.sess[data-pre="${pre}"] .sessrow`, f).forEach(r => {
    const open = $('input[name$=".open"]', r).value, close = $('input[name$=".close"]', r).value;
    const base = $('input[name$=".open"]', r).name.replace(/\.open$/, '');
    out.push({ name: readFour(f, `${base}.name`), open, close });
  });
  return out.sort((a, b) => (a.open || '').localeCompare(b.open || ''));
}

function wireSessions(f) {
  f.addEventListener('click', ev => {
    const add = ev.target.closest('[data-addsess]'), del = ev.target.closest('[data-delsess]');
    if (add) {
      const pre = add.dataset.addsess, box = $(`.sess[data-pre="${pre}"]`, f);
      box.insertAdjacentHTML('beforeend', sessRow(pre, 'n' + (++dsSeq), { name: {} }));
    } else if (del) del.closest('.sessrow').remove();
  });
}

function darshanWeekForm(d) {
  const f = dialog(`<h2>🛕 Weekly timings${testTag()}</h2>
    ${four('place', 'Place name', d.place)}
    ${DWEEK.map(([k, kn, en]) => `<h3 style="margin:12px 0 0">${kn} · ${en}</h3>${sessRows(`w.${k}`, d.weekly[k])}`).join('')}
    <label><input type="checkbox" id="dsSame"> Use Monday’s timings for Tuesday to Sunday</label>
    ${four('note', 'Note for devotees (optional)', d.note, true)}
    <label>Phone for “Call the Math” (optional)<input type="tel" name="phone" value="${esc(d.phone || '')}" placeholder="+91 99806 13267"></label>
    <label>Google Maps link for “Directions” (optional)<input type="url" name="mapUrl" value="${esc(d.mapUrl || '')}" placeholder="https://maps.app.goo.gl/…"></label>`,
  form => {
    const x = read(), bad = darshanProblem(x);
    if (bad) return bad;
    if (JSON.stringify(x) === JSON.stringify(d)) return 'Nothing has changed.';
    guard(() => saveDarshan(x, 'Darshan: weekly timings', 'Save these darshan timings to the app?'));
    return '';
  });
  wireSessions(f);
  const read = () => {
    const x = JSON.parse(JSON.stringify(d));
    x.place = readFour(f, 'place');
    for (const [k] of DWEEK) x.weekly[k] = readSessions(f, `w.${k}`);
    if ($('#dsSame').checked) for (const [k] of DWEEK.slice(1)) x.weekly[k] = JSON.parse(JSON.stringify(x.weekly.mon));
    x.note = readFour(f, 'note');
    x.phone = f.elements.phone.value.trim();
    x.mapUrl = f.elements.mapUrl.value.trim();
    return x;
  };
  f.oninput = () => { $('.err', f).textContent = darshanProblem(read()); };
}

function darshanSpecialForm(d, date) {
  const old = (d.special || []).find(x => x.date === date) || { date: '', name: {}, closed: false, sessions: [] };
  const f = dialog(`<h2>🛕 ${date ? 'Edit' : 'New'} special day${testTag()}</h2>
    <label>Date<input type="date" name="date" value="${esc(old.date)}" required></label>
    ${four('name', 'Name (festival, eclipse…)', old.name)}
    <label><input type="checkbox" name="closed" ${old.closed ? 'checked' : ''}> No darshan all day</label>
    <div id="dsSess" ${old.closed ? 'hidden' : ''}>${sessRows('s', old.sessions)}</div>`,
  form => {
    const x = JSON.parse(JSON.stringify(d)), y = read();
    x.special = (x.special || []).filter(s => s.date !== date && s.date !== y.date).concat([y]).sort((a, b) => a.date.localeCompare(b.date));
    const bad = darshanProblem(x); if (bad) return bad;
    if (date && date !== y.date && (d.special || []).some(s => s.date === y.date)) return `${y.date} already has a special day.`;
    guard(() => saveDarshan(x, `Darshan: special day ${y.date}`, `Save the special day ${y.date} to the app?`));
    return '';
  });
  wireSessions(f);
  const read = () => {
    const closed = f.elements.closed.checked, y = { date: f.elements.date.value, name: readFour(f, 'name'), closed };
    if (!closed) y.sessions = readSessions(f, 's');
    return y;
  };
  f.oninput = () => { $('#dsSess').hidden = f.elements.closed.checked; };
}

function darshanCloseForm(d) {
  const f = dialog(`<h2>⛔ Close darshan today${testTag()}</h2>
    <p class="hint">Today (${istToday()}) only. Devotees see this message in a red card; it turns off by itself at midnight.</p>
    ${four('msg', 'Message to devotees', d.closedToday?.message, true)}
    <label><input type="checkbox" name="notify" checked> Send a notification to every devotee (only those with darshan timings on)</label>`,
  form => {
    const x = JSON.parse(JSON.stringify(d));
    x.closedToday = { date: istToday(), message: readFour(f, 'msg') };
    const bad = darshanProblem(x); if (bad) return bad;
    const notify = f.elements.notify.checked;
    guard(async () => {
      if (!liveOk(`Close darshan today${notify ? ' and notify every devotee' : ''}?`)) return;
      if (!(await cfresh('darshan.json'))) { $('#dlg').close(); return; }
      $('#dlg').close();
      await csave('file-set', { file: 'darshan.json', data: JSON.stringify(x) }, 'Darshan: closed today', notify);
    });
    return '';
  });
}

// ---------------- 🙏 Blessings (v9.24): the family-blessing messages ----------------

const BLESS_TYPES = [['birthday', '🎂 Birthday'], ['anniversary', '💍 Anniversary'], ['punya', '🪔 Punya smarane'], ['other', '✨ Other day']];

function blessingsProblem(d) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time || '')) return 'Choose the default time.';
  for (const [t, n] of BLESS_TYPES) {
    for (const [k, label] of [['title', 'title'], ['line', 'blessing line']]) {
      const m = missing4(d[t]?.[k] || {}); if (m.length) return `${n}: the ${label} is missing in: ${m.join(', ')}.`;
      if (LANGS4.some(([l]) => (d[t][k][l] || '').length > 120)) return `${n}: the ${label} is too long (120 letters at most).`;
    }
    const nameless = LANGS4.filter(([l]) => !(d[t].title[l] || '').includes('{name}')).map(([, x]) => x);
    if (nameless.length) return `${n}: every title needs {name} (missing in: ${nameless.join(', ')}).`;
  }
  return '';
}

async function drawBlessings(force) {
  const b = await cload('blessings.json', force);
  const host = $('#blessings .ccontent');
  host.innerHTML = `<div class="row"><span class="soft" style="flex:1">The words on the family-blessing notification and page. Devotees' names and dates
      stay on their phones; you never see them. {name} is filled in on the phone.</span>
      <button class="primary" id="blEdit">Edit</button></div>
    <div class="list">${BLESS_TYPES.map(([t, n]) => `<div class="card"><div class="body"><h4>${n}</h4>
      <div class="meta"><span>${esc(b[t].title.kn)}</span><span>${esc(b[t].line.kn)}</span></div>
      <div class="meta"><span>${esc(b[t].title.en)}</span><span>${esc(b[t].line.en)}</span></div></div></div>`).join('')}
      <div class="meta"><span>⏰ <span>Default time</span> ${esc(b.time)}</span><span>Version ${b.version || 1}</span></div></div>`;
  $('#blEdit').onclick = () => blessingsForm(b);
}

function blessingsForm(b) {
  const f = dialog(`<h2>🙏 Blessings${testTag()}</h2>
    <div class="grid"><div>
    <label>Default time of the notification<input type="time" name="time" value="${esc(b.time || '07:00')}"></label>
    ${BLESS_TYPES.map(([t, n]) => `<h3 style="margin:8px 0 0">${n}</h3>${four(`${t}.title`, 'Title (must contain {name})', b[t].title)}${four(`${t}.line`, 'Blessing line', b[t].line)}`).join('')}
    <p class="hint">Punya smarane is a remembrance day: keep its words calm (no “ಶುಭಾಶಯ”). All 4 languages are needed for each.</p>
    </div><div>
      <label>Preview<select id="blPv">${BLESS_TYPES.map(([t, n]) => `<option value="${t}">${n}</option>`).join('')}</select></label>
      <div class="phone"><div class="notif" id="blNotif"></div><div class="bar" id="blBar">ಸ್ಮರಣೆ</div><div class="pv"><div class="blcard" id="blCard"></div></div></div>
    </div></div>`,
  form => {
    const d = read();
    const bad = blessingsProblem(d);
    if (bad) return bad;
    if (JSON.stringify(d) === JSON.stringify(b)) return 'Nothing has changed.';
    guard(() => saveFile('blessings.json', d, 'Blessing messages', 'Save these blessing messages to the app?'));
    return '';
  });
  const read = () => {
    const d = JSON.parse(JSON.stringify(b));
    d.time = f.elements.time.value;
    for (const [t] of BLESS_TYPES) d[t] = { title: readFour(f, `${t}.title`), line: readFour(f, `${t}.line`) };
    return d;
  };
  const preview = () => {
    const d = read(), t = $('#blPv').value, x = d[t], title = (x.title.kn || '').replace('{name}', 'ಅಮ್ಮ');
    const icon = { birthday: '🎂', anniversary: '💍', punya: '🪔', other: '✨' }[t];
    $('#blNotif').innerHTML = `<b>${icon} ${esc(title)}</b>${esc(x.line.kn || '')}`;
    $('#blCard').className = 'blcard' + (t === 'punya' ? ' grey' : '');
    $('#blCard').innerHTML = `<div style="font-size:30px">${icon}</div><h3>${esc(title)}</h3><p>${esc(x.line.kn || '')}</p><p class="hint">💬 ನುಡಿಮುತ್ತು of the day</p>`;
    $('#blBar').textContent = t === 'punya' ? 'ಸ್ಮರಣೆ' : 'ಶುಭಾಶಯ';
    const bad = blessingsProblem(d);
    $('.err', f).textContent = bad;
  };
  f.oninput = preview;
  $('#blPv').onchange = preview;
  preview();
}


// ---------------- pictures to share: seva receipt and bank details ----------------

const WEEK = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
const sevaDays = x => (Array.isArray(x.days) ? x.days : []).map(d => String(d).toLowerCase().slice(0, 3)).filter(d => WEEK.some(([k]) => k === d));
const daysText = x => { const d = sevaDays(x); return d.length && d.length < 7 ? WEEK.filter(([k]) => d.includes(k)).map(([, n]) => n).join(' · ') : 'Every day'; };
const whenText = x => (typeof x.when === 'string' ? x.when : x.when?.en || x.when?.kn || '');
const APP_LINK = 'https://play.google.com/store/apps/details?id=com.gokakyaragallmathofficial.kavyalaharikavyasudha';
const MATH_NAME = { kn: 'ಶ್ರೀ ಸದ್ಗುರು ಯರಗಲ್ಲ ಸ್ವಾಮಿ ಸಂಸ್ಥಾನ ಮಠ', mr: 'श्री सद्गुरु यरगल्ल स्वामी संस्थान मठ', hi: 'श्री सद्गुरु यरगल्ल स्वामी संस्थान मठ', en: 'Sri Sadguru Yaragalla Swami Samsthan Math' };
const RC_WORDS = {
  kn: { title: 'ಸೇವಾ ರಸೀದಿ', name: 'ಭಕ್ತರ ಹೆಸರು', seva: 'ಸೇವೆ', got: 'ಮಠಕ್ಕೆ ತಲುಪಿದೆ', bless: 'ಗುರುಕೃಪೆ ಸದಾ ಇರಲಿ' },
  mr: { title: 'सेवा पावती', name: 'भक्ताचे नाव', seva: 'सेवा', got: 'मठाला मिळाले', bless: 'गुरुकृपा सदैव राहो' },
  hi: { title: 'सेवा रसीद', name: 'भक्त का नाम', seva: 'सेवा', got: 'मठ को प्राप्त', bless: 'गुरुकृपा सदा बनी रहे' },
  en: { title: 'Seva Receipt', name: 'Devotee', seva: 'Seva', got: 'Received by the Math', bless: 'May Guru’s grace be with you always' },
};
const BANKS = { UBIN: 'Union Bank of India', SBIN: 'State Bank of India', CNRB: 'Canara Bank', KKBK: 'Kotak Mahindra Bank', HDFC: 'HDFC Bank', ICIC: 'ICICI Bank', BARB: 'Bank of Baroda', KARB: 'Karnataka Bank' };
// The name set in Bank and UPI (English) wins; else guess it from the IFSC.
const bankName = (ifsc, set) => (set && typeof set === 'object' ? set.en : set) || BANKS[String(ifsc || '').slice(0, 4).toUpperCase()] || '';

function rupeeWords(n) {
  n = Math.floor(Number(n) || 0);
  const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = x => (x < 20 ? a[x] : b[Math.floor(x / 10)] + (x % 10 ? ' ' + a[x % 10] : ''));
  const three = x => (x >= 100 ? a[Math.floor(x / 100)] + ' Hundred' + (x % 100 ? ' ' + two(x % 100) : '') : two(x));
  if (!n) return 'Zero Rupees only';
  const parts = [];
  const cr = Math.floor(n / 1e7), lk = Math.floor(n / 1e5) % 100, th = Math.floor(n / 1e3) % 100, rest = n % 1000;
  if (cr) parts.push(three(cr) + ' Crore');
  if (lk) parts.push(two(lk) + ' Lakh');
  if (th) parts.push(two(th) + ' Thousand');
  if (rest) parts.push(three(rest));
  return parts.join(' ') + ' Rupees only';
}

const LOGO_SRC = typeof window !== 'undefined' && window.AdminNative ? 'logo.png' : 'logo.png';
function loadImg(src) { return new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }); }
const FONT = '"Noto Sans Kannada","Noto Sans Devanagari","Noto Sans",sans-serif';

function fitText(c, text, max, size, weight) {
  let s = size;
  do { c.font = `${weight || ''} ${s}px ${FONT}`; s -= 2; } while (c.measureText(text).width > max && s > 14);
}
function wrapLines(c, text, max) {
  const out = []; let line = '';
  for (const w of String(text).split(/\s+/)) {
    const t = line ? line + ' ' + w : w;
    if (c.measureText(t).width > max && line) { out.push(line); line = w; } else line = t;
  }
  if (line) out.push(line);
  return out;
}
function round(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

async function header(c, W, title, sub) {
  const g = c.createLinearGradient(0, 0, W, 300); g.addColorStop(0, '#7A1E0E'); g.addColorStop(1, '#B8360F');
  c.fillStyle = g; c.fillRect(0, 0, W, 300);
  const logo = await loadImg(LOGO_SRC);
  c.save(); c.beginPath(); c.arc(W / 2, 92, 62, 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill(); c.lineWidth = 6; c.strokeStyle = '#FFD54F'; c.stroke(); c.clip();
  if (logo) c.drawImage(logo, W / 2 - 60, 32, 120, 120); c.restore();
  c.fillStyle = '#FFE08A'; c.textAlign = 'center'; fitText(c, title, W - 120, 40, '800'); c.fillText(title, W / 2, 208);
  if (sub) { c.fillStyle = '#fff'; fitText(c, sub, W - 140, 28, '600'); c.fillText(sub, W / 2, 252); }
}
function pill(c, W, y, text) {
  c.font = `800 32px ${FONT}`; const w = c.measureText(text).width + 70;
  round(c, W / 2 - w / 2, y - 34, w, 64, 32); c.fillStyle = '#FFD54F'; c.fill();
  c.fillStyle = '#5A2A10'; c.textAlign = 'center'; c.fillText(text, W / 2, y + 10);
}
function footer(c, W, H, line) {
  c.fillStyle = '#FFF3C4'; c.fillRect(0, H - 90, W, 90);
  c.fillStyle = '#5A2A10'; c.textAlign = 'center'; fitText(c, line, W - 80, 26, '600'); c.fillText(line, W / 2, H - 36);
}
function frame(c, W, H) { c.lineWidth = 5; c.strokeStyle = '#D9A441'; round(c, 16, 16, W - 32, H - 32, 26); c.stroke(); }

async function receiptPicture(x, s) {
  const L = RC_WORDS[x.lang] ? x.lang : 'kn', T = RC_WORDS[L];
  const show80 = !!(s && s.receipt80g && s.bank?.reg80g);
  const W = 1080, H = show80 ? 1420 : 1340;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d');
  c.fillStyle = '#FFFDF7'; c.fillRect(0, 0, W, H);
  await header(c, W, MATH_NAME[L], s?.bank?.accName || '');
  pill(c, W, 312, '🧾 ' + T.title);
  const sv = (s?.sevas || []).find(z => z.id === x.seva);
  const sevaName = sv?.name?.[L] || x.sevaName || x.seva || '';
  const d = x.receivedAt?.toDate ? x.receivedAt.toDate() : x.t?.toDate ? x.t.toDate() : new Date(x.t || Date.now());
  c.textAlign = 'center'; c.fillStyle = '#7a6a5a'; c.font = `500 30px ${FONT}`;
  c.fillText(`${x.receipt || ''} · ${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`, W / 2, 410);
  c.fillStyle = '#5A2A10'; fitText(c, `${sv?.icon || '🙏'} ${sevaName}`, W - 160, 44, '700'); c.fillText(`${sv?.icon || '🙏'} ${sevaName}`, W / 2, 480);
  c.fillStyle = '#8E2410'; c.font = `800 120px ${FONT}`; c.fillText(`₹${Number(x.amount || 0).toLocaleString('en-IN')}`, W / 2, 610);
  c.fillStyle = '#7a6a5a'; fitText(c, rupeeWords(x.amount), W - 160, 30, 'italic 500'); c.fillText(rupeeWords(x.amount), W / 2, 660);
  const rows = [[T.name, x.name || ''], ['UPI', String(x.upiRef || '')]];
  let y = 730;
  for (const [k, v] of rows) {
    c.strokeStyle = '#E8D9C2'; c.setLineDash([8, 8]); c.lineWidth = 2; c.beginPath(); c.moveTo(90, y); c.lineTo(W - 90, y); c.stroke(); c.setLineDash([]);
    c.textAlign = 'left'; c.fillStyle = '#7a6a5a'; c.font = `500 32px ${FONT}`; c.fillText(k, 100, y + 52);
    c.textAlign = 'right'; c.fillStyle = '#222'; fitText(c, v, 560, 34, '700'); c.fillText(v, W - 100, y + 52);
    y += 80;
  }
  // stamp
  c.save(); c.translate(W / 2, y + 110); c.rotate(-0.06);
  c.strokeStyle = '#2E7D32'; c.lineWidth = 6; round(c, -300, -52, 600, 104, 18); c.stroke();
  c.fillStyle = '#2E7D32'; c.textAlign = 'center'; fitText(c, '✓ ' + T.got, 560, 40, '800'); c.fillText('✓ ' + T.got, 0, 14); c.restore();
  y += 250;
  if (show80) {
    c.fillStyle = '#1B5E20'; c.textAlign = 'center'; const t80 = `Donation exempt under Section 80G · Reg ${s.bank.reg80g}`;
    fitText(c, t80, W - 160, 28, '600'); c.fillText(t80, W / 2, y); y += 70;
  }
  c.fillStyle = '#8E2410'; c.textAlign = 'center'; fitText(c, `🙏 ${T.bless} 🙏`, W - 160, 36, '700'); c.fillText(`🙏 ${T.bless} 🙏`, W / 2, y);
  footer(c, W, H, 'ಶ್ರೀಶಂಕರಾನಂದಾಮೃತಮ್ · Shankaranandamrutam app');
  frame(c, W, H);
  return cv;
}

function bankText(s) {
  const b = s.bank || {}, u = s.upi || {};
  return [
    'Sri Sadguru Yaragalla Swami Samsthan Math', '',
    'Devotees who wish to donate to the Math may send it to the account below by cheque / DD / money order / cash.', '',
    `Account Name: ${b.accName || ''}`, `Account No: ${b.accNo || ''}`, `IFSC: ${b.ifsc || ''}`,
    bankName(b.ifsc, b.bankName) ? `Bank: ${bankName(b.ifsc, b.bankName)}` : '', u.id ? `UPI ID: ${u.id}` : '', '',
    'Donations are exempt under Sections 12A and 80G of the Income Tax Act, 1961.',
    b.reg80g ? `80G Reg ID: ${b.reg80g}` : '', b.csr ? `CSR ID: ${b.csr}` : '', b.darpan ? `Darpan ID: ${b.darpan}` : '', b.trust ? `Trust ID: ${b.trust}` : '',
    '', `📲 ${APP_LINK}`,
  ].filter((l, i, a) => l !== '' || (a[i - 1] !== '' && i > 0)).join('\n');
}

async function bankPicture(s) {
  const b = s.bank || {}, W = 1080, H = 1300;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d');
  c.fillStyle = '#FFFDF7'; c.fillRect(0, 0, W, H);
  await header(c, W, MATH_NAME.kn, 'Bank details for donations');
  // bank card
  const g = c.createLinearGradient(60, 340, W - 60, 700); g.addColorStop(0, '#7A1212'); g.addColorStop(0.6, '#B3261E'); g.addColorStop(1, '#D4741A');
  round(c, 60, 340, W - 120, 380, 34); c.fillStyle = g; c.fill();
  c.fillStyle = '#fff'; c.textAlign = 'left'; c.font = `600 32px ${FONT}`; c.fillText(bankName(b.ifsc, b.bankName) || 'Bank', 110, 410);
  c.font = `800 64px ${FONT}`; c.fillText(String(b.accNo || '').replace(/(\d{4})(?=\d)/g, '$1 '), 110, 510);
  c.globalAlpha = .8; c.font = `600 22px ${FONT}`; c.fillText('ACCOUNT NAME', 110, 570); c.fillText('IFSC', 760, 570); c.globalAlpha = 1;
  c.font = `700 30px ${FONT}`; wrapLines(c, b.accName || '', 600).slice(0, 3).forEach((l, i) => c.fillText(l, 110, 612 + i * 38));
  c.fillText(b.ifsc || '', 760, 612);
  // 80G box
  round(c, 60, 760, W - 120, 380, 30); c.fillStyle = '#E7F5E9'; c.fill();
  c.fillStyle = '#F5A623'; c.beginPath(); c.arc(150, 840, 52, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#5A2A10'; c.textAlign = 'center'; c.font = `900 34px ${FONT}`; c.fillText('80G', 150, 852);
  c.textAlign = 'left'; c.fillStyle = '#1B5E20'; c.font = `800 42px ${FONT}`; c.fillText('Tax exemption', 230, 832);
  c.font = `500 28px ${FONT}`; c.fillText('Registered under 12A and 80G', 230, 874);
  [['80G', b.reg80g], ['CSR', b.csr], ['DARPAN', b.darpan], ['TRUST', b.trust]].forEach(([k, v], i) => {
    const x = 90 + (i % 2) * 460, y = 920 + Math.floor(i / 2) * 104;
    round(c, x, y, 440, 90, 16); c.fillStyle = '#fff'; c.fill();
    c.fillStyle = '#5c9a62'; c.font = `500 22px ${FONT}`; c.fillText(k, x + 20, y + 32);
    c.fillStyle = '#222'; fitText(c, String(v || '—'), 400, 30, '800'); c.fillText(String(v || '—'), x + 20, y + 72);
  });
  footer(c, W, H, 'ಶ್ರೀಶಂಕರಾನಂದಾಮೃತಮ್ ಆ್ಯಪ್ · Shankaranandamrutam app');
  frame(c, W, H);
  return cv;
}

// Share or keep a picture: in the app through the phone; on the website as a download.
function sharePicture(cv, name, text, how) {
  const png = cv.toDataURL('image/png');
  if (window.AdminNative && window.AdminNative.shareImage) {
    const r = window.AdminNative.shareImage(png.split(',')[1], name, text || '', how);
    if (r === 'saved') toast('Saved to the phone’s Pictures (AdminBhaktaShankar).');
    else if (r === 'fail') toast('Could not share the picture. Try again.', true);
    return;
  }
  if (how === 'pdf') {
    const w = window.open('', '_blank');
    if (w) { w.document.write(`<title>${esc(name)}</title><img src="${png}" style="width:100%;max-width:148mm" onload="print()">`); w.document.close(); }
    return;
  }
  const a = document.createElement('a'); a.href = png; a.download = name + '.png'; a.click();
  if (how === 'whatsapp' && text) window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
  else if (how === 'other' && text && navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast('Picture downloaded; the text is copied.'));
}

const WA_SVG = '<svg viewBox="0 0 32 32" width="24" height="24"><path fill="#fff" d="M16 3C9 3 3.3 8.6 3.3 15.6c0 2.4.7 4.7 1.9 6.7L3 29l6.9-2.2c1.9 1 4 1.6 6.1 1.6 7 0 12.7-5.7 12.7-12.7S23 3 16 3zm0 23.1c-1.9 0-3.8-.5-5.4-1.5l-.4-.2-4.1 1.3 1.3-4-.3-.4c-1.1-1.7-1.7-3.6-1.7-5.6C5.4 9.8 10.2 5 16 5s10.6 4.8 10.6 10.6S21.8 26.1 16 26.1zm5.8-7.9c-.3-.2-1.9-.9-2.2-1-.3-.1-.5-.2-.7.2-.2.3-.8 1-1 1.2-.2.2-.4.2-.7.1-.3-.2-1.3-.5-2.5-1.6-.9-.8-1.6-1.8-1.7-2.1-.2-.3 0-.5.1-.6l.5-.6c.2-.2.2-.3.3-.6.1-.2 0-.4 0-.6l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4-.3.3-1.2 1.1-1.2 2.8s1.2 3.2 1.4 3.5c.2.2 2.4 3.6 5.7 5 .8.3 1.4.6 1.9.7.8.3 1.5.2 2.1.1.6-.1 1.9-.8 2.2-1.5.3-.8.3-1.4.2-1.5-.1-.2-.3-.3-.6-.4z"/></svg>';

// A picture with WhatsApp + Other (and optionally PDF / Save) under it, in the form dialog.
async function pictureView(title, cv, name, text, extra, note) {
  const f = $('#dlgForm');
  f.innerHTML = `<h2>${esc(title)}</h2>${note ? `<p class="okline">${esc(note)}</p>` : ''}
    <div class="picwrap"><img class="pic" src="${cv.toDataURL('image/png')}" alt=""></div>
    <div class="sharebar"><button type="button" class="wab" data-how="whatsapp"><span class="lg">${WA_SVG}</span><span class="tx">SHARE</span></button>
      <button type="button" class="ob" data-how="other">↗ Other</button></div>
    ${extra.length ? `<div class="sharebar">${extra.map(([h, l]) => `<button type="button" class="ob" data-how="${h}">${l}</button>`).join('')}</div>` : ''}
    <div class="buttons"><button value="cancel" formnovalidate>Close</button></div>`;
  f.oninput = null;
  f.onsubmit = ev => { if (!(ev.submitter && ev.submitter.value === 'cancel')) ev.preventDefault(); };
  $$('[data-how]', f).forEach(b => { b.onclick = () => sharePicture(cv, name, text, b.dataset.how); });
  $('#dlg').showModal();
}

async function receiptView(x, s, preview) {
  s = s || await cload('seva.json');
  const cv = await receiptPicture(x, s);
  const text = `🧾 ${RC_WORDS[x.lang]?.title || RC_WORDS.kn.title} ${x.receipt || ''} · ₹${x.amount}\n📲 ${APP_LINK}`;
  await pictureView(preview ? 'Receipt preview (sample)' : `Receipt ${x.receipt || ''}`, cv, `receipt-${x.receipt || 'preview'}`, text,
    [['pdf', '⬇ PDF'], ['save', '🖼 Save picture']],
    preview ? 'This is how devotees see their receipt.' : '✓ Receipt given. The devotee is told and sees this in their app.');
}

async function bankShareView(s) {
  const cv = await bankPicture(s);
  await pictureView('Bank share preview', cv, 'bank-details', bankText(s), [['save', '🖼 Save picture']],
    'Devotees share this picture with the text below it from the Bank tab.');
  $('.picwrap', $('#dlgForm')).insertAdjacentHTML('afterend', `<pre class="sharetext">${esc(bankText(s))}</pre>`);
}

// ---------------- Photos: festival galleries (photos/<festival>/) and About Me (media/) ----------------
// The photos are saved straight into this repository in ONE save per batch (needs a key with
// "Contents: Read and write"). Festival photos are then resized, thumbnailed and published by the
// "Update photos" form; About Me photos are put on the page in all 4 languages by Content: Save.

const PHOTO_SIDE = 1600, PHOTO_Q = 0.88, PHOTOS_PER_BATCH = 30, PHOTO_IN_MAX = 40e6;
const RAW_MAIN = () => `https://raw.githubusercontent.com/${OWNER}/${REPO}/main/`;
const ABOUT = 'nanna_bagge';
const P = { picked: [] };

/** Makes a photo at most 1600 px on its long side (never cropped, turned the right way up) → JPEG base64. */
async function resizePhoto(file) {
  if (file.size > PHOTO_IN_MAX) throw new Error(`${file.name} is too big (${(file.size / 1e6).toFixed(0)} MB).`);
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error(`${file.name} is not a photo this device can open (use JPG, PNG or WebP).`); }
  const k = Math.min(1, PHOTO_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  const url = c.toDataURL('image/jpeg', PHOTO_Q);
  return { name: file.name, url, b64: url.slice(url.indexOf(',') + 1), w: c.width, h: c.height };
}

const photoSlug = s => String(s).toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'photo';

/** One commit on main: files = [{path, b64}] to add, [{path, del: true}] to delete. Retries if main moved. */
async function commitFiles(files, message) {
  const j = async (r, what) => {
    if (r.status === 403 || r.status === 404) throw new Error(`Your access key can't save photos yet (${what}). Make a new key with “Contents: Read and write” in Settings, then try again.`);
    if (!r.ok) throw new Error(`GitHub refused (${what}, HTTP ${r.status}): ${(await r.text()).slice(0, 160)}`);
    return r.json();
  };
  const blobs = [];
  for (const f of files) {
    if (f.del) { blobs.push({ path: f.path, mode: '100644', type: 'blob', sha: null }); continue; }
    const b = await j(await gh('/git/blobs', { method: 'POST', body: JSON.stringify({ content: f.b64, encoding: 'base64' }) }), 'saving a photo');
    blobs.push({ path: f.path, mode: '100644', type: 'blob', sha: b.sha });
    f.onDone?.();
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const ref = await j(await gh('/git/ref/heads/main'), 'reading main');
    const head = await j(await gh(`/git/commits/${ref.object.sha}`), 'reading main');
    const tree = await j(await gh('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: head.tree.sha, tree: blobs }) }), 'preparing the save');
    const commit = await j(await gh('/git/commits', { method: 'POST', body: JSON.stringify({ message, tree: tree.sha, parents: [ref.object.sha] }) }), 'saving');
    const r = await gh('/git/refs/heads/main', { method: 'PATCH', body: JSON.stringify({ sha: commit.sha, force: false }) });
    if (r.ok) return commit.sha;
    if (r.status !== 422 && r.status !== 409) await j(r, 'saving');
    await new Promise(res => setTimeout(res, 1500 + attempt * 2000));   // someone else saved first
  }
  throw new Error('Could not save: the repository kept changing. Please try again.');
}

async function drawPhotos(force) {
  const host = $('#photos .ccontent');
  const [fest, idxText, content] = await Promise.all([cload('utsava.json', force), readText('index.json'), cload('content.json', force)]);
  const idx = idxText ? JSON.parse(idxText).festivals || {} : {};
  const about = (content.pages?.[ABOUT]?.blocks || []).map((b, i) => ({ ...b, i })).filter(b => b.type === 'image');
  const img = p => (p.startsWith('media/') ? `${RAW_MAIN()}${root()}content/${p}` : 'logo.png');
  host.innerHTML = `<div class="card"><div class="body"><h4>👤 ನನ್ನ ಬಗ್ಗೆ · About Me${testTag()}</h4>
      <div class="meta"><span>The first photo is the round photo. Others show on the page below it, in all 4 languages.</span></div>
      <div class="pgrid">${about.map((b, k) => `<figure><img src="${esc(img(b.image))}" alt="">
        <figcaption><span>${k === 0 ? 'Round photo' : `Photo ${k + 1}`}</span>${b.image === 'me' ? ' <span>(built into the app)</span>' : ''}</figcaption>
        ${k ? `<button class="danger" data-adel="${b.i}">🗑 Delete</button>` : ''}</figure>`).join('')}</div></div>
      <div class="actions"><button class="primary" id="aboutCover">📷 Change round photo</button><button id="aboutAdd">＋ Add photos</button></div></div>`
    + fest.festivals.filter(f => !f.archived).map(f => {
      const list = idx[f.id] || [];
      return `<div class="card"><div class="body"><h4>🎉 ${esc(f.name?.kn)} <span class="soft">· <span>Photos</span> ${list.length}</span></h4>
        <div class="meta"><span><span>Gallery in the app:</span> <span class="notr">${esc(f.name?.en)}</span> · <span>live and test share the gallery</span></span></div>
        <div class="pgrid">${list.slice(-12).reverse().map(p => `<figure><img loading="lazy" src="${RAW_MAIN()}thumbs/${esc(f.id)}/${esc(p.name)}" alt="">
          <figcaption>${esc(p.name)}</figcaption><button class="danger" data-fdel="${esc(f.id)}/${esc(p.name)}">🗑 Delete</button></figure>`).join('')}
          ${list.length > 12 ? `<p class="soft"><span>Older photos not shown:</span> ${list.length - 12}</p>` : ''}</div></div>
        <div class="actions"><button class="primary" data-fadd="${esc(f.id)}">＋ Add photos</button></div></div>`;
    }).join('');
  $('#aboutCover').onclick = () => photoForm({ kind: 'about', op: 'cover', title: 'Change the round photo', multi: false });
  $('#aboutAdd').onclick = () => photoForm({ kind: 'about', op: 'add', title: 'Add photos to About Me', multi: true });
  $$('[data-fadd]', host).forEach(b => { b.onclick = () => photoForm({ kind: 'fest', id: b.dataset.fadd, title: `Add photos: ${fest.festivals.find(f => f.id === b.dataset.fadd)?.name?.kn}`, multi: true }); });
  $$('[data-fdel]', host).forEach(b => { b.onclick = () => guard(async () => {
    if (!confirm(`Delete this photo from the app's gallery?\n${b.dataset.fdel}\n\nYou can't undo this here.`)) return;
    const [id, name] = b.dataset.fdel.split('/');
    await commitFiles([{ path: `photos/${id}/${name}`, del: true }], `Photos: delete ${id}/${name}`);
    toast('Deleted. The app gallery updates in about 5 minutes.');
    setTimeout(() => contentShow('photos', true), 1500);
  }); });
  $$('[data-adel]', host).forEach(b => { b.onclick = () => guard(async () => {
    if (!liveOk('Delete this photo from About Me in the LIVE app?') || !confirm('Delete this photo from About Me? You can’t undo this here.')) return;
    await csave('page-images', { images: JSON.stringify({ page: ABOUT, op: 'remove', index: Number(b.dataset.adel) }) }, 'About Me: delete a photo');
  }); });
}

function photoForm(o) {
  P.picked = [];
  const f = dialog(`<h2>${esc(o.title)}${o.kind === 'about' ? testTag() : ''}</h2>
    <label class="drop">⬆ <b>Choose ${o.multi ? 'photos (one or many)' : 'a photo'}</b>
      <span class="hint">From this computer, or the phone's gallery or camera · JPG, PNG or WebP · at most ${PHOTOS_PER_BATCH} at a time</span>
      <input type="file" name="files" accept="image/*" ${o.multi ? 'multiple' : ''} hidden></label>
    <div class="pgrid" id="pick"></div>
    <p class="hint">Photos are never cropped: they are only made smaller (at most ${PHOTO_SIDE} px) so the app stays fast.</p>
    <div class="prog" hidden><div></div></div><p class="hint" id="pmsg"></p>`,
  () => {
    if (!P.picked.length) return 'Choose at least one photo.';
    guard(() => uploadPhotos(o, f));
    return '';
  });
  $('#saveBtn', f).textContent = '⬆ Upload';
  const draw = () => {
    $('#pick', f).innerHTML = P.picked.map((p, i) => `<figure><img src="${p.url}" alt=""><figcaption>${i + 1}. ${esc(p.name)}</figcaption>
      <button type="button" data-rm="${i}">✕ Remove</button></figure>`).join('');
    $$('[data-rm]', f).forEach(b => { b.onclick = () => { P.picked.splice(Number(b.dataset.rm), 1); draw(); }; });
    $('#saveBtn', f).textContent = P.picked.length ? `⬆ Upload ${P.picked.length} photo${P.picked.length > 1 ? 's' : ''}` : '⬆ Upload';
  };
  f.elements.files.onchange = async ev => {
    const files = [...ev.target.files];
    ev.target.value = '';
    const bad = [];
    for (const file of files) {
      if (P.picked.length >= (o.multi ? PHOTOS_PER_BATCH : 1)) { if (!o.multi) P.picked = []; else { bad.push(`only ${PHOTOS_PER_BATCH} at a time`); break; } }
      try { P.picked.push(await resizePhoto(file)); } catch (e) { bad.push(e.message); }
      draw();
    }
    $('.err', f).textContent = bad.join(' ');
  };
}

async function uploadPhotos(o, f) {
  if (o.kind === 'about' && !liveOk('Change the About Me photos in the LIVE app?')) return;
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
  const n = P.picked.length;
  let done = 0;
  const bar = $('.prog', f), msg = $('#pmsg', f);
  bar.hidden = false; $('#saveBtn', f).disabled = true;
  const files = P.picked.map((p, i) => ({
    path: o.kind === 'fest' ? `photos/${o.id}/${o.id}-${stamp}-${String(i + 1).padStart(2, '0')}-${photoSlug(p.name)}.jpg`
      : `${root()}content/media/about-${stamp}-${String(i + 1).padStart(2, '0')}.jpg`,
    b64: p.b64,
    onDone: () => { done++; bar.firstElementChild.style.width = `${Math.round(done / n * 90)}%`; msg.textContent = `Uploading ${done} of ${n}…`; },
  }));
  try {
    await commitFiles(files, o.kind === 'fest' ? `Photos: ${n} added to ${o.id}` : `${S.target === 'test' ? '[test] ' : ''}About Me: ${n} photo${n > 1 ? 's' : ''} uploaded`);
  } catch (e) {
    $('#saveBtn', f).disabled = false; bar.hidden = true; msg.textContent = '';
    $('.err', f).textContent = `${e.message} Nothing was saved.`;
    return;
  }
  bar.firstElementChild.style.width = '100%';
  $('#dlg').close();
  if (o.kind === 'fest') {
    toast(`${n} photo${n > 1 ? 's' : ''} saved. The app gallery updates in about 5 minutes (one “New photos” notification).`);
    setTimeout(() => contentShow('photos', true), 1500);
  } else {
    const images = files.map(x => x.path.slice(`${root()}content/`.length));
    await csave('page-images', { images: JSON.stringify({ page: ABOUT, op: o.op, images: o.op === 'cover' ? images.slice(0, 1) : images }) },
      `About Me: ${o.op === 'cover' ? 'new round photo' : `${n} photo${n > 1 ? 's' : ''} added`}`);
  }
}
