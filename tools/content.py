"""App content the Math edits online (v9.21 app): the books, Nudimuttugalu, pages, festivals,
seva / bank / UPI and contact details.

The master copy is in this repository, content/ (live) and test/content/ (only the test copy of
the app). Every change: check → save here (commit names the action and who did it) → publish:
a clean copy (archived items left out) goes to the public repository
shankaranandamrutam-published, the app is told through Firestore (feed/main or feed/test, field
"content") → only then, if asked for, the notification.

Nothing is ever erased: "remove" archives an item (it disappears from the app, stays here and can
be restored). Songs keep a permanent ID, so favourites and links keep pointing at the same song
when songs are added, moved or removed.

Usage: python tools/content.py <op>   (inputs come from environment variables, see each op)
  song-add | song-edit | song-move | song-archive | song-restore
  nudi-add | nudi-edit | nudi-move | nudi-archive | nudi-restore
  page-set | file-set | publish | check | aarti-today
"""
import base64
import datetime
import gzip
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (REPO, Fail, actor, clean_text, finish_ok, firebase, ms, now, read_json, root, run,
                    save_with_retry, say, target, write_json, write_versioned)

OWNER = REPO.split('/')[0]
PUBLISHED = os.environ.get('PUBLISHED_REPO', f'{OWNER}/shankaranandamrutam-published')

BOOKS = {
    'KavyaLahari.json': {'kn': 'ಕಾವ್ಯ ಲಹರಿ', 'mr': 'काव्य लहरी', 'hi': 'काव्य लहरी', 'en': 'Kavya Lahari'},
    'KavyaSudha.json': {'kn': 'ಕಾವ್ಯ ಸುಧಾ', 'mr': 'काव्य सुधा', 'hi': 'काव्य सुधा', 'en': 'Kavya Sudha'},
    'Kavyamruta.json': {'kn': 'ಕಾವ್ಯಾಮೃತ', 'mr': 'काव्यामृत', 'hi': 'काव्यामृत', 'en': 'Kavyamruta'},
    'ParampareHadugalu.json': {'kn': 'ಗುರು ಪರಂಪರೆ ಹಾಡುಗಳು', 'mr': 'गुरु परंपरा गीते', 'hi': 'गुरु परंपरा गीत',
                               'en': 'Guru Parampare Hadugalu'},
    'Stuti.json': {'kn': 'ಶ್ರೀ ಶಂಕರಾನಂದ ಸ್ವಾಮಿ ಸ್ತುತಿ', 'mr': 'श्री शंकरानंद स्वामी स्तुती',
                   'hi': 'श्री शंकरानंद स्वामी स्तुति', 'en': 'Sri Shankaranand Swami Stuti'},
    'GuruCharitamruta.json': {'kn': 'ಶ್ರೀ ಶಂಕರಾನಂದ ಸ್ವಾಮಿ ಚರಿತ್ರೆ', 'mr': 'श्री शंकरानंद स्वामी चरित्र',
                              'hi': 'श्री शंकरानंद स्वामी चरित्र', 'en': 'Sri Shankaranand Swami Charitre'},
}
# Books whose Marathi, Hindi and English are full translations (i18n/<lang>/<book>), kept chapter for chapter
# with the Kannada book by ID. Every add and edit needs all 4 languages.
TR_BOOKS = ('GuruCharitamruta.json',)
LANGS = ('kn', 'mr', 'hi', 'en')
FILES = list(BOOKS) + [f'i18n/{l}/{b}' for b in TR_BOOKS for l in ('mr', 'hi', 'en')] + ['content.json', 'i18n/mr/content.json', 'i18n/hi/content.json', 'i18n/en/content.json',
                       'utsava.json', 'seva.json', 'contact.json', 'sankalpa.json', 'patrike.json',
                       'features.json', 'blessings.json', 'annadana.json', 'darshan.json']
SMALL = ('seva.json', 'contact.json', 'utsava.json', 'sankalpa.json', 'patrike.json',
         'features.json', 'blessings.json', 'annadana.json', 'darshan.json')
# v9.24: the dashboard's ⚙ Features switches. Off = the feature is hidden in the app (its data on the phone is kept).
WEEKDAYS = ('mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun')
FEATURES = ('family', 'prayers', 'sevaReceipts', 'sharePicture', 'annadana', 'search', 'darshan')
# v1.0.2: side menu lines and Home screen parts, on/off. A missing key means On.
MENU_ITEMS = ('updates', 'panchang', 'japa', 'sankalpa', 'book', 'itihasa', 'nannaBagge', 'contact', 'share')
HOME_ITEMS = ('slides', 'darshanPill', 'nextFest', 'kavyaLahari', 'kavyaSudha', 'kavyamruta', 'parampare',
              'siddhaStory', 'guruCharite', 'guruStuti', 'nudimuttu', 'audio', 'utsava', 'favourites', 'seva')
BLESSING_TYPES = ('birthday', 'anniversary', 'punya', 'other')
DATE_RE = re.compile(r'^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$')
THEMES = ('gold', 'blue', 'green', 'maroon', 'amber')
PAGES = ('parichaya', 'itihasa', 'aashirvachana', 'prastavane', 'munnudi', 'nivedane', 'prakashakara_matu',
         'lekhakara_parichaya', 'nanna_bagge', 'story')
MEDIA_RE = re.compile(r'^media/[A-Za-z0-9_.-]+\.(png|jpg|jpeg|webp)$')
TITLE_MAX, LYRICS_MAX, NUDI_MAX = 200, 20000, 2000
OPEN = 'com.gokakyaragallmathofficial.OPEN_NOTIFICATION'


def env(name, default=''):
    return os.environ.get(name, default)


def folder():
    return f'{root()}content/'


def path(name):
    return folder() + name


def load(name):
    data = read_json(path(name), None)
    if data is None:
        raise Fail(f'{name} is missing from {folder()} (run the "seed" step first).')
    return data


# ---------- books ----------

def book(name):
    if name not in BOOKS:
        raise Fail(f'Unknown book "{name}". Choose one of: {", ".join(BOOKS)}.')
    return load(name)


def number_style(songs):
    """'1. ' or '1.' – whatever the book already uses."""
    for s in songs:
        m = re.match(r'^\d+(\.\s*)$', s.get('songNo', ''))
        if m:
            return m.group(1)
    return '. '


def renumber(songs):
    """Shown numbers follow the order; archived songs get none. IDs never change."""
    style, n = number_style(songs), 0
    for s in songs:
        if s.get('archived'):
            continue
        n += 1
        s['songNo'] = f'{n}{style}'


def new_id(items):
    """One more than any ID ever used in this list (archived ones count, so IDs are never reused)."""
    used = [int(str(s.get('id', ''))) for s in items if str(s.get('id', '')).isdigit()]
    return str(max(used, default=0) + 1)


def find(items, sid):
    sid = str(sid).strip()
    for i, s in enumerate(items):
        if str(s.get('id', '')) == sid:
            return i, s
    raise Fail(f'No item with ID {sid}.')


def position(items, raw, default_end=True):
    """1-based position among the songs shown in the app → index in the full list."""
    shown = [i for i, s in enumerate(items) if not s.get('archived')]
    raw = (raw or '').strip()
    if not raw:
        return len(items) if default_end else None
    if not raw.isdigit() or not 1 <= int(raw) <= len(shown) + 1:
        raise Fail(f'Position must be a number from 1 to {len(shown) + 1}.')
    p = int(raw)
    return shown[p - 1] if p <= len(shown) else len(items)


def song_fields(existing=None):
    s = dict(existing or {})
    title = clean_text(env('TITLE'))
    lyrics = clean_text(env('LYRICS'))
    if existing is None or title:
        if not title:
            raise Fail('The title is empty.')
        if len(title) > TITLE_MAX:
            raise Fail(f'The title is too long ({len(title)} letters, at most {TITLE_MAX}).')
        s['songTitle'] = title
    if existing is None or lyrics:
        if not lyrics:
            raise Fail('The song text is empty.')
        if len(lyrics) > LYRICS_MAX:
            raise Fail(f'The song text is too long ({len(lyrics)} letters, at most {LYRICS_MAX}).')
        s['songLyrics'] = lyrics
    for key, var in (('songTitleEng', 'TITLE_ENG'), ('author', 'AUTHOR'), ('authorEng', 'AUTHOR_ENG')):
        v = env(var, None)
        if v is not None and (existing is None or v.strip()):
            s[key] = clean_text(v)
    fix = env('FIX').strip()
    if fix:
        try:
            f = json.loads(fix)
        except ValueError:
            raise Fail('The script corrections are not valid.')
        out = {}
        for lang in ('mr', 'hi', 'en'):
            x = f.get(lang) or {}
            t, l = clean_text(x.get('songTitle', '')), clean_text(x.get('songLyrics', ''))
            if t or l:
                out[lang] = {'songTitle': t, 'songLyrics': l}
        if out:
            s['fix'] = out
        else:
            s.pop('fix', None)
    s.setdefault('songTitleEng', '')
    return s


def edited_stamp(s):
    s['edited'] = now().strftime('%Y-%m-%d')
    s['editedBy'] = actor()


def tr_input(required):
    """TR = {"mr": {"songTitle": .., "songLyrics": ..}, "hi": .., "en": ..}: the chapter in the other 3 languages."""
    raw = env('TR').strip()
    if not raw:
        if required:
            raise Fail('This book needs the chapter in Marathi, Hindi and English too.')
        return None
    try:
        tr = json.loads(raw)
    except ValueError:
        raise Fail('The translations are not valid.')
    out = {}
    for lang, label in (('mr', 'Marathi'), ('hi', 'Hindi'), ('en', 'English')):
        x = tr.get(lang) or {}
        t, l = clean_text(x.get('songTitle', '')), clean_text(x.get('songLyrics', ''))
        if not t:
            raise Fail(f'The {label} title is empty.')
        if not l:
            raise Fail(f'The {label} text is empty.')
        if len(t) > TITLE_MAX:
            raise Fail(f'The {label} title is too long ({len(t)} letters, at most {TITLE_MAX}).')
        if len(l) > LYRICS_MAX:
            raise Fail(f'The {label} text is too long ({len(l)} letters, at most {LYRICS_MAX}).')
        out[lang] = {'songTitle': t, 'songLyrics': l}
    return out


def sync_translations(name, songs, changed_id=None, tr=None):
    """Rewrites i18n/<lang>/<book> in the Kannada order, with the same IDs, numbers and removals."""
    for lang in ('mr', 'hi', 'en'):
        tname = f'i18n/{lang}/{name}'
        old = {str(x.get('id')): x for x in read_json(path(tname), [])}
        out = []
        for s in songs:
            sid = str(s.get('id'))
            x = dict(old.get(sid) or {'songTitle': '', 'songLyrics': ''})
            if tr and sid == str(changed_id):
                x.update(tr[lang])
            if not x.get('songTitle') and not x.get('songLyrics') and not s.get('archived'):
                raise Fail(f'Chapter ID {sid} has no {lang} translation yet: open it, fill all 4 languages and save.')
            x.update(id=sid, songNo=s.get('songNo', ''), songTitleEng='')
            x.pop('archived', None)
            if s.get('archived'):
                x['archived'] = s['archived']
            out.append({k: x[k] for k in ('id', 'songNo', 'songTitle', 'songTitleEng', 'songLyrics', 'archived') if k in x})
        write_json(path(tname), out)


def op_song():
    name, op = env('FILE').strip(), env('OP')
    result = {}

    tr = tr_input(op in ('song-add', 'song-edit')) if name in TR_BOOKS else None

    def apply():
        songs = book(name)
        if op == 'song-add':
            s = song_fields()
            s['id'] = new_id(songs)
            edited_stamp(s)
            songs.insert(position(songs, env('POSITION')), s)
            result.update(id=s['id'], title=s['songTitle'], kind='added')
            what = f'add "{s["songTitle"]}" (ID {s["id"]})'
        else:
            i, s = find(songs, env('ID'))
            if op == 'song-edit':
                songs[i] = song_fields(s)
                edited_stamp(songs[i])
                result.update(id=s['id'], title=songs[i]['songTitle'], kind='edited')
                what = f'edit ID {s["id"]}'
            elif op == 'song-move':
                songs.pop(i)
                to = position(songs, env('POSITION'), default_end=False)
                if to is None:
                    raise Fail('Give the new position.')
                songs.insert(to, s)
                what = f'move ID {s["id"]} to {env("POSITION")}'
            elif op == 'song-archive':
                if s.get('archived'):
                    raise Fail('That song is already removed.')
                s['archived'] = now().strftime('%Y-%m-%d')
                what = f'remove ID {s["id"]} (archived)'
            elif op == 'song-restore':
                if not s.get('archived'):
                    raise Fail('That song is not removed.')
                s.pop('archived')
                songs.pop(i)
                songs.insert(position(songs, env('POSITION')), s)
                what = f'restore ID {s["id"]}'
            else:
                raise Fail(f'Unknown action {op}.')
        renumber(songs)
        for s in songs:
            if str(s.get('id')) == result.get('id'):
                result['number'] = s['songNo'].strip().rstrip('.')
        write_json(path(name), songs)
        if name in TR_BOOKS:
            sync_translations(name, songs, result.get('id'), tr)
        return what

    desc, _ = save_with_retry(apply, lambda d: f'{name}: {d}', [folder()])
    publish()
    if result.get('kind') and notify_choice(result['kind'] == 'added'):
        notify_song(name, result)
    finish_ok(f'{BOOKS[name]["kn"]}: {desc}', id=result.get('id', ''))


# ---------- Nudimuttugalu (content.json "nudimuttugalu") ----------

def nudi_items(content):
    items = content.get('nudimuttugalu') or []
    out = []
    for i, x in enumerate(items):
        out.append(x if isinstance(x, dict) else {'id': i + 1, 'text': x})
    content['nudimuttugalu'] = out
    return out


def op_nudi():
    op = env('OP')
    result = {}

    def apply():
        content = load('content.json')
        items = nudi_items(content)
        text = clean_text(env('TEXT'))
        if op in ('nudi-add', 'nudi-edit') and (op == 'nudi-add' or text):
            if not text:
                raise Fail('The Nudimuttu text is empty.')
            if len(text) > NUDI_MAX:
                raise Fail(f'The Nudimuttu is too long ({len(text)} letters, at most {NUDI_MAX}).')
        if op == 'nudi-add':
            nid = int(new_id(items))
            x = {'id': nid, 'text': text}
            fix_nudi(x)
            items.insert(position(items, env('POSITION')), x)
            result.update(id=str(nid), title=text.split('\n')[0], kind='added')
            what = f'add Nudimuttu {nid}'
        else:
            i, x = find(items, env('ID'))
            if op == 'nudi-edit':
                if text:
                    x['text'] = text
                fix_nudi(x)
                result.update(id=str(x['id']), title=x['text'].split('\n')[0], kind='edited')
                what = f'edit Nudimuttu {x["id"]}'
            elif op == 'nudi-move':
                items.pop(i)
                to = position(items, env('POSITION'), default_end=False)
                if to is None:
                    raise Fail('Give the new position.')
                items.insert(to, x)
                what = f'move Nudimuttu {x["id"]}'
            elif op == 'nudi-archive':
                x['archived'] = now().strftime('%Y-%m-%d')
                what = f'remove Nudimuttu {x["id"]} (archived)'
            elif op == 'nudi-restore':
                x.pop('archived', None)
                what = f'restore Nudimuttu {x["id"]}'
            else:
                raise Fail(f'Unknown action {op}.')
        write_json(path('content.json'), content)
        return what

    links = [l.strip() for l in env('LINKS').replace(',', '\n').split('\n') if l.strip()]
    if links:
        import youtube
        for l in links:
            youtube.parse(l)  # a wrong link stops everything before anything is saved
    desc, _ = save_with_retry(apply, lambda d: f'Nudimuttugalu: {d}', [folder()])
    publish()
    if links:
        desc += '; ' + add_nudi_links(result['id'] if result.get('id') else env('ID'), links)
    if result.get('kind') and notify_choice(result['kind'] == 'added'):
        notify_song('nudimuttu', result)
    finish_ok(f'ನುಡಿಮುತ್ತುಗಳು: {desc}', id=result.get('id', ''))


def add_nudi_links(nid, links):
    """YouTube links for this Nudimuttu, saved like the Nudimuttu video forms do (no second notification)."""
    import nudimuttu
    n = nudimuttu.check_number(nid)
    entries = [nudimuttu.link_entry(l) for l in links]
    added = []

    def apply():
        data = nudimuttu.load()
        have = data['items'].setdefault(n, [])
        added.clear()
        for e in entries:
            if any(x['id'] == e['id'] for x in have + added):
                continue
            added.append(e)
        if len(have) + len(added) > nudimuttu.MAX_LINKS:
            raise Fail(f'Nudimuttu {n} would have more than {nudimuttu.MAX_LINKS} videos. The text was saved; the links were not.')
        if not added:
            return 'no new videos'
        have.extend(added)
        nudimuttu.save(data)
        return f'{len(added)} video(s)'

    what, _ = save_with_retry(apply, lambda d: f'Nudimuttu {n}: {d}', [f'{root()}nudimuttu'])
    if added and firebase(required=False):
        nudimuttu.publish()
    return what


def fix_nudi(x):
    fix = env('FIX').strip()
    if not fix:
        return
    try:
        f = json.loads(fix)
    except ValueError:
        raise Fail('The script corrections are not valid.')
    out = {l: clean_text(f.get(l, '')) for l in ('mr', 'hi', 'en') if clean_text(f.get(l, ''))}
    if out:
        x['fix'] = out
    else:
        x.pop('fix', None)


# ---------- pages ----------

def op_page():
    key, lang = env('PAGE').strip(), env('LANG', 'kn').strip()
    if key not in PAGES:
        raise Fail(f'Unknown page "{key}".')
    if lang not in LANGS:
        raise Fail('Language must be kn, mr, hi or en.')
    try:
        page = json.loads(env('DATA'))
    except ValueError:
        raise Fail('The page is not valid.')
    title = clean_text(page.get('title', ''))
    blocks = page.get('blocks')
    if not title or not isinstance(blocks, list) or not blocks:
        raise Fail('The page needs a title and some text.')
    clean = []
    for b in blocks:
        t = b.get('type')
        if t in ('text', 'heading'):
            txt = clean_text(b.get('text', ''))
            if txt:
                nb = {'type': t, 'text': txt}
                for k in ('align', 'bold', 'verse'):
                    if b.get(k):
                        nb[k] = b[k]
                clean.append(nb)
        elif t == 'image':
            img = str(b.get('image', ''))
            if img.startswith('media/') and not MEDIA_RE.match(img):
                raise Fail(f'Picture name not allowed: {img}')
            clean.append({'type': 'image', 'image': img})
        elif t in ('banner', 'signature'):
            clean.append(b)
    name = 'content.json' if lang == 'kn' else f'i18n/{lang}/content.json'

    def apply():
        content = load(name)
        if 'tabs' in content.get('pages', {}).get(key, {}):
            raise Fail('This page has tabs; it can not be changed with this form yet.')
        content.setdefault('pages', {})[key] = {**content['pages'].get(key, {}), 'title': title, 'blocks': clean}
        write_json(path(name), content)
        return f'page {key} ({lang})'

    desc, _ = save_with_retry(apply, lambda d: f'Pages: {d}', [folder()])
    publish()
    finish_ok(f'Saved: {desc}')


# ---------- whole small files: utsava.json, seva.json, contact.json ----------

def check_file(name, data):
    if name == 'seva.json':
        sevas = [s for s in data.get('sevas', []) if not s.get('archived')]
        if not sevas:
            raise Fail('At least one seva is needed.')
        for s in sevas:
            names = s.get('name') or {}
            missing = [l for l in LANGS if not str(names.get(l, '')).strip()]
            if missing:
                raise Fail(f'Seva "{names.get("kn", "?")}" needs its name in all 4 languages (missing: {", ".join(missing)}).')
            if not isinstance(s.get('amount'), int) or s['amount'] <= 0:
                raise Fail(f'Seva "{names.get("kn")}" needs an amount.')
            days = s.get('days')
            if days is not None:
                if not isinstance(days, list) or any(str(d).lower()[:3] not in WEEKDAYS for d in days):
                    raise Fail(f'Seva "{names.get("kn")}": the days must be weekday names (mon … sun).')
            when = s.get('when')
            if when is not None and not isinstance(when, str):
                filled = [l for l in LANGS if str((when or {}).get(l, '')).strip()]
                if filled and len(filled) < len(LANGS):
                    raise Fail(f'Seva "{names.get("kn")}": "when it\'s done" is needed in all 4 languages, or none.')
            for k in ('group', 'note4'):
                v = s.get(k)
                if v is not None and not isinstance(v, str):
                    filled = [l for l in LANGS if str((v or {}).get(l, '')).strip()]
                    if filled and len(filled) < len(LANGS):
                        raise Fail(f'Seva "{names.get("kn")}": "{k}" is needed in all 4 languages, or none.')
        if sum(1 for s in sevas if s.get('featured')) > 1:
            raise Fail('Only one seva can be highlighted at the top.')
        if 'receipt80g' in data and not isinstance(data['receipt80g'], bool):
            raise Fail('The 80G receipt switch must be on or off.')
        if data.get('receipt80g') and not str(data.get('bank', {}).get('reg80g', '')).strip():
            raise Fail('Add the 80G registration before showing the 80G line on receipts.')
        upi = data.get('upi', {})
        if not re.match(r'^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$', upi.get('id', '')):
            raise Fail('The UPI ID is not valid.')
        if not upi.get('qrUri', '').startswith('upi://pay?'):
            raise Fail('The QR link must start with upi://pay?')
        bank = data.get('bank', {})
        if not re.match(r'^\d{6,20}$', str(bank.get('accNo', '')).replace(' ', '')):
            raise Fail('The account number is not valid.')
        if not re.match(r'^[A-Z]{4}0[A-Z0-9]{6}$', str(bank.get('ifsc', '')).upper()):
            raise Fail('The IFSC code is not valid.')
    elif name == 'contact.json':
        for k in ('name', 'place'):
            missing = [l for l in LANGS if not str((data.get(k) or {}).get(l, '')).strip()]
            if missing:
                raise Fail(f'"{k}" is needed in all 4 languages (missing: {", ".join(missing)}).')
        if len(data.get('social', [])) > 8:
            raise Fail('At most 8 links.')
        for s in data.get('social', []):
            if not str(s.get('url', '')).startswith('https://'):
                raise Fail('Every social link must start with https://')
            if not re.fullmatch(r'[a-z_]{1,20}', str(s.get('type', ''))):
                raise Fail('Every link needs a kind (YouTube, Instagram, …).')
            missing = [l for l in LANGS if not str((s.get('label') or {}).get(l, '')).strip()]
            if missing:
                raise Fail(f'The name of {s.get("url")} is missing in: {", ".join(missing)}.')
        web = data.get('website')
        if web is not None:
            if not isinstance(web, dict) or not isinstance(web.get('on', False), bool):
                raise Fail('The Math website setting is not valid.')
            if web.get('on'):
                if not re.fullmatch(r'https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/[^\s]*)?', str(web.get('url', '')).strip()):
                    raise Fail('The Math website link must be a full https:// address.')
                missing = [l for l in LANGS if not str((web.get('title') or {}).get(l, '')).strip()]
                if missing:
                    raise Fail(f'The Math website title is needed in all 4 languages (missing: {", ".join(missing)}).')
        sw = str(data.get('sevaWhatsapp', '')).strip()
        if sw and not re.fullmatch(r'\+?\d{10,15}', sw.replace(' ', '').replace('-', '')):
            raise Fail('The seva booking WhatsApp number is not valid (like +91 99806 13267).')
    elif name == 'sankalpa.json':
        check_sankalpa(data)
    elif name == 'patrike.json':
        check_patrike(data)
    elif name == 'features.json':
        check_features(data)
    elif name == 'blessings.json':
        check_blessings(data)
    elif name == 'annadana.json':
        check_annadana(data)
    elif name == 'darshan.json':
        check_darshan(data)
    elif name == 'utsava.json':
        if not isinstance(data.get('festivals'), list) or not data['festivals']:
            raise Fail('No festivals.')
        for f in data['festivals']:
            if not f.get('id'):
                raise Fail('Every festival needs an id.')
            cover = f.get('cover', '')
            if cover and not MEDIA_RE.match(cover):
                raise Fail(f'Cover picture name not allowed: {cover}')
            if f.get('theme', '') not in ('',) + THEMES:
                raise Fail(f'Unknown Home theme: {f.get("theme")}')
            if not isinstance(f.get('toran', False), bool):
                raise Fail('"Toran" must be on or off.')
    else:
        raise Fail(f'{name} can not be changed with this form.')


def check_sankalpa(data):
    """7 days that read chapters 1..N once each, in order; texts in all 4 languages."""
    n = data.get('chapters')
    if not isinstance(n, int) or not 7 <= n <= 500:
        raise Fail('The number of chapters is not valid.')
    days = data.get('days')
    if not isinstance(days, list) or len(days) != 7:
        raise Fail('Exactly 7 days are needed.')
    expect = 1
    for i, d in enumerate(days, 1):
        a, b = d.get('from'), d.get('to')
        if not isinstance(a, int) or not isinstance(b, int):
            raise Fail(f'Day {i}: give both chapters (from and to).')
        if a != expect:
            what = 'repeats chapters' if a < expect else f'leaves out chapter {expect}' + (f'–{a - 1}' if a - 1 > expect else '')
            raise Fail(f'Day {i} starts at chapter {a}: it {what}. It should start at {expect}.')
        if b < a:
            raise Fail(f'Day {i}: "to" ({b}) is before "from" ({a}).')
        expect = b + 1
        note = d.get('note') or {}
        filled = [l for l in LANGS if str(note.get(l, '')).strip()]
        if filled and len(filled) != 4:
            missing = [l for l in LANGS if l not in filled]
            raise Fail(f'Day {i}: the note is needed in all 4 languages, or leave all 4 empty (missing: {", ".join(missing)}).')
        if any(len(str(note.get(l, ''))) > 300 for l in LANGS):
            raise Fail(f'Day {i}: the note is too long (300 letters at most).')
    if expect - 1 != n:
        raise Fail(f'Day 7 must end at chapter {n} (now it ends at {expect - 1}).')
    for k, label in (('button', 'Button name'), ('done', 'Finish message')):
        texts = data.get(k) or {}
        missing = [l for l in LANGS if not str(texts.get(l, '')).strip()]
        if missing:
            raise Fail(f'{label} is needed in all 4 languages (missing: {", ".join(missing)}).')
    if not isinstance(data.get('enabled'), bool):
        raise Fail('"enabled" must be on or off.')
    if not re.fullmatch(r'([01]\d|2[0-3]):[0-5]\d', str(data.get('reminder', ''))):
        raise Fail('The reminder time must look like 06:00.')


def check_patrike(data):
    """Monthly patrike: id YYYY-MM, the message in all 4 languages, events with text in all 4."""
    issues = data.get('issues')
    if not isinstance(issues, list):
        raise Fail('No patrike list.')
    seen = set()
    for x in issues:
        pid = str(x.get('id', ''))
        if not re.fullmatch(r'20\d\d-(0[1-9]|1[0-2])', pid):
            raise Fail(f'Patrike month "{pid}" must look like 2026-12.')
        if pid in seen:
            raise Fail(f'Two patrikes for {pid}.')
        seen.add(pid)
        missing = [l for l in LANGS if not str((x.get('message') or {}).get(l, '')).strip()]
        if missing:
            raise Fail(f'Patrike {pid}: the message from the math is needed in all 4 languages (missing: {", ".join(missing)}).')
        seva = x.get('seva') or {}
        filled = [l for l in LANGS if str(seva.get(l, '')).strip()]
        if filled and len(filled) != 4:
            raise Fail(f'Patrike {pid}: the seva line is needed in all 4 languages, or leave all 4 empty.')
        events = x.get('events') or []
        if len(events) > 12:
            raise Fail(f'Patrike {pid}: at most 12 events.')
        for e in events:
            if len(str(e.get('day', ''))) > 12:
                raise Fail(f'Patrike {pid}: an event date is too long.')
            missing = [l for l in LANGS if not str((e.get('text') or {}).get(l, '')).strip()]
            if missing:
                raise Fail(f'Patrike {pid}: event "{(e.get("text") or {}).get("kn", "?")}" needs all 4 languages (missing: {", ".join(missing)}).')
        cover = x.get('cover', '')
        if cover and not MEDIA_RE.match(cover) and not re.fullmatch(r'photos/[^/]+/[^/]+\.(jpg|jpeg|png|webp)', cover, re.I):
            raise Fail(f'Patrike {pid}: cover picture not allowed: {cover}')
        if not isinstance(x.get('nudi', 0), int) or x.get('nudi', 0) < 0:
            raise Fail(f'Patrike {pid}: the Nudimuttu number is not valid.')
        if not isinstance(x.get('published', False), bool):
            raise Fail(f'Patrike {pid}: "published" must be on or off.')


def check_features(data):
    """Only on/off switches, one per feature."""
    for k, v in data.items():
        if k == 'version':
            continue
        if k in ('menu', 'home'):
            known, label = (MENU_ITEMS, 'side menu') if k == 'menu' else (HOME_ITEMS, 'Home screen')
            if not isinstance(v, dict):
                raise Fail(f'The {label} switches must be a list of on/off.')
            for kk, vv in v.items():
                if kk not in known:
                    raise Fail(f'Unknown {label} item "{kk}".')
                if not isinstance(vv, bool):
                    raise Fail(f'{label} item "{kk}" must be on or off.')
            continue
        if k not in FEATURES:
            raise Fail(f'Unknown feature "{k}".')
        if not isinstance(v, bool):
            raise Fail(f'Feature "{k}" must be on or off.')
    missing = [k for k in FEATURES if k not in data]
    if missing:
        raise Fail(f'Switch missing for: {", ".join(missing)}.')


def check_blessings(data):
    """Family blessings: a title and a line for every day type, in all 4 languages; {name} in each title."""
    if not re.fullmatch(r'([01]\d|2[0-3]):[0-5]\d', str(data.get('time', ''))):
        raise Fail('The blessing time must look like 07:00.')
    for t in BLESSING_TYPES:
        x = data.get(t)
        if not isinstance(x, dict):
            raise Fail(f'The "{t}" message is missing.')
        for k, label in (('title', 'title'), ('line', 'blessing line')):
            texts = x.get(k) or {}
            missing = [l for l in LANGS if not str(texts.get(l, '')).strip()]
            if missing:
                raise Fail(f'{t}: the {label} is needed in all 4 languages (missing: {", ".join(missing)}).')
            if any(len(str(texts.get(l, ''))) > 120 for l in LANGS):
                raise Fail(f'{t}: the {label} is too long (120 letters at most).')
        nameless = [l for l in LANGS if '{name}' not in str(x['title'].get(l, ''))]
        if nameless:
            raise Fail(f'{t}: every title needs {{name}} (missing in: {", ".join(nameless)}).')


TIME_RE = re.compile(r'^([01]\d|2[0-3]):[0-5]\d$')


def check_names4(what, texts, need=True, most=60):
    texts = texts or {}
    if not isinstance(texts, dict):
        raise Fail(f'{what}: the text must be given in all 4 languages.')
    if need:
        missing = [l for l in LANGS if not str(texts.get(l, '')).strip()]
        if missing:
            raise Fail(f'{what}: needed in all 4 languages (missing: {", ".join(missing)}).')
    if any(len(str(texts.get(l, ''))) > most for l in LANGS):
        raise Fail(f'{what}: too long ({most} letters at most).')


def check_sessions(where, sessions):
    if not isinstance(sessions, list) or len(sessions) > 6:
        raise Fail(f'{where}: at most 6 darshan sessions.')
    last = ''
    for i, x in enumerate(sessions, 1):
        o, c = str(x.get('open', '')), str(x.get('close', ''))
        if not TIME_RE.match(o) or not TIME_RE.match(c):
            raise Fail(f'{where}, session {i}: times must look like 06:00.')
        if c <= o:
            raise Fail(f'{where}, session {i}: it must close after it opens.')
        if last and o < last:
            raise Fail(f'{where}: sessions must be in time order and must not overlap.')
        last = c
        check_names4(f'{where}, session {i} name', x.get('name'))


AARTI_NAMES = {
    'm': {'kn': 'ಬೆಳಿಗ್ಗೆ ಆರತಿ', 'mr': 'सकाळची आरती', 'hi': 'सुबह की आरती', 'en': 'Morning aarti'},
    'e': {'kn': 'ಸಂಜೆ ಆರತಿ', 'mr': 'सायंकाळची आरती', 'hi': 'शाम की आरती', 'en': 'Evening aarti'},
}


def check_aarti_times(t):
    """Admin 1.0.2: morning and evening aarti times, the same every day ("same") or per weekday ("byday").
    A blank time means no aarti then. The app itself still reads only "aarti" (today's list)."""
    if t is None:
        return
    if not isinstance(t, dict) or t.get('mode') not in ('same', 'byday'):
        raise Fail('Aarti times: choose "same every day" or "by day".')

    def pair(where, p):
        if not isinstance(p, dict):
            raise Fail(f'Aarti times, {where}: not valid.')
        m, e = str(p.get('m', '')), str(p.get('e', ''))
        for k, v in (('morning', m), ('evening', e)):
            if v and not TIME_RE.match(v):
                raise Fail(f'Aarti times, {where}: the {k} time must look like 07:00.')
        if m and e and e <= m:
            raise Fail(f'Aarti times, {where}: the evening aarti must be after the morning aarti.')
    pair('every day', t.get('same') or {})
    week = t.get('week') or {}
    if not isinstance(week, dict):
        raise Fail('Aarti times by day: not valid.')
    for d in WEEKDAYS:
        pair(d.capitalize(), week.get(d) or {})
    today = t.get('today')
    if today is not None:  # one day only ("Only today"): back to the usual times the next day
        if not isinstance(today, dict) or not re.match(r'^20\d\d-\d\d-\d\d$', str(today.get('date', ''))):
            raise Fail('Aarti times, only today: the date is not valid.')
        pair('today only', today)


def aarti_for(data, day):
    """Today's aarti list (what the app reads) from the admin's aarti times; None when there are none."""
    t = data.get('aartiTimes')
    if not isinstance(t, dict):
        return None
    one = t.get('today')
    if isinstance(one, dict) and one.get('date') == day.strftime('%Y-%m-%d'):
        p = one  # "Only today"
    else:
        p = (t.get('week') or {}).get(WEEKDAYS[day.weekday()]) if t.get('mode') == 'byday' else t.get('same')
    p = p or {}
    return [{'name': AARTI_NAMES[k], 'time': p[k]} for k in ('m', 'e') if p.get(k)]


def op_aarti_today():
    """Runs by itself just after midnight (India time): today's aarti times go to the app ("by day", or the usual
    times again after an "Only today" change, which is then removed)."""
    if not os.path.exists(path('darshan.json')):
        finish_ok('No darshan file.')
        return

    def apply():
        data = read_json(path('darshan.json'), {})
        today = aarti_for(data, now())
        if today is None:
            return 'nothing to change'
        t = data['aartiTimes']
        old_one = isinstance(t.get('today'), dict) and t['today'].get('date', '') < now().strftime('%Y-%m-%d')
        if today == data.get('aarti') and not old_one:
            return 'nothing to change'
        if old_one:
            del t['today']  # yesterday's "Only today" is over: the usual times again
        data['aarti'] = today
        data['version'] = int(data.get('version', 0)) + 1
        write_json(path('darshan.json'), data)
        return 'aarti times for today'

    desc, _ = save_with_retry(apply, lambda d: f'Darshan: {d}', [folder()])
    if desc != 'nothing to change':
        publish()
    finish_ok(f'Aarti: {desc}')


def check_darshan(data):
    """Darshan (visiting) timings: weekly sessions, aarti times, special days and the "closed today" switch.
    Times are IST, HH:MM. Every name and message in all 4 languages."""
    check_names4('The place name', data.get('place'))
    weekly = data.get('weekly')
    if not isinstance(weekly, dict):
        raise Fail('The weekly timings are missing.')
    for d in WEEKDAYS:
        check_sessions(d.capitalize(), weekly.get(d, []))
    aarti = data.get('aarti') or []
    if not isinstance(aarti, list) or len(aarti) > 6:
        raise Fail('At most 6 aarti times.')
    for i, a in enumerate(aarti, 1):
        if not TIME_RE.match(str(a.get('time', ''))):
            raise Fail(f'Aarti {i}: the time must look like 07:00.')
        check_names4(f'Aarti {i} name', a.get('name'))
    check_aarti_times(data.get('aartiTimes'))
    seen = set()
    special = data.get('special') or []
    if not isinstance(special, list) or len(special) > 60:
        raise Fail('At most 60 special days.')
    for x in special:
        d = str(x.get('date', ''))
        if not DATE_RE.match(d):
            raise Fail(f'Special day "{d}" must look like 2027-01-15.')
        if d in seen:
            raise Fail(f'{d} is there twice.')
        seen.add(d)
        check_names4(f'{d}: the name', x.get('name'))
        if not isinstance(x.get('closed', False), bool):
            raise Fail(f'{d}: "closed" must be on or off.')
        if not x.get('closed'):
            check_sessions(d, x.get('sessions') or [])
            if not x.get('sessions'):
                raise Fail(f'{d}: add at least one session, or mark the day closed.')
    ct = data.get('closedToday') or {}
    if not isinstance(ct, dict):
        raise Fail('"Closed today" is not valid.')
    if ct.get('date'):
        if not DATE_RE.match(str(ct['date'])):
            raise Fail('"Closed today" date must look like 2027-01-15.')
        check_names4('The "closed today" message', ct.get('message'), most=300)
    else:
        check_names4('The "closed today" message', ct.get('message'), need=False, most=300)
    check_names4('The note', data.get('note'), need=False, most=300)
    phone = str(data.get('phone', '')).strip()
    if phone and not re.fullmatch(r'\+?\d{10,15}', phone.replace(' ', '').replace('-', '')):
        raise Fail('The phone number is not valid (like +91 99806 13267).')
    url = str(data.get('mapUrl', '')).strip()
    if url and not re.match(r'^https://(maps\.app\.goo\.gl|goo\.gl/maps|www\.google\.com/maps|maps\.google\.com)/', url):
        raise Fail('The map link must be a Google Maps link (https://maps.app.goo.gl/…).')


def check_annadana(data):
    """Public part of the annadana calendar: amount, blocked days and booked days (date + the name
    only when the sponsor allowed it). Phone numbers and requests stay in Firestore, never here."""
    if not isinstance(data.get('amount'), int) or data['amount'] <= 0:
        raise Fail('The annadana amount is needed.')
    for k in ('showFeed',):
        if not isinstance(data.get(k, True), bool):
            raise Fail(f'"{k}" must be on or off.')
    seen = set()
    for b in data.get('blocked') or []:
        d = str(b.get('date', ''))
        if not DATE_RE.match(d):
            raise Fail(f'Blocked date "{d}" must look like 2027-01-15.')
        if len(str(b.get('note', ''))) > 60:
            raise Fail(f'{d}: the note is too long (60 letters at most).')
        seen.add(d)
    for b in data.get('booked') or []:
        d = str(b.get('date', ''))
        if not DATE_RE.match(d):
            raise Fail(f'Booked date "{d}" must look like 2027-01-15.')
        if d in seen:
            raise Fail(f'{d} is both blocked and booked, or booked twice.')
        seen.add(d)
        if not isinstance(b.get('show', False), bool) or not isinstance(b.get('notify', False), bool):
            raise Fail(f'{d}: "show" and "notify" must be on or off.')
        for k in ('title', 'by'):
            if len(str(b.get(k, ''))) > 100:
                raise Fail(f'{d}: "{k}" is too long (100 letters at most).')
        if not b.get('show') and (b.get('title') or b.get('by')):
            raise Fail(f'{d}: the sponsor did not allow their name in the app; leave the name empty.')
        if re.search(r'\d{6,}', str(b.get('title', '')) + str(b.get('by', ''))):
            raise Fail(f'{d}: no phone numbers in the public calendar.')


PATRIKE_HEAD = {'kn': '📰 ಮಠದ ಪತ್ರಿಕೆ', 'mr': '📰 मठाची पत्रिका', 'hi': '📰 मठ की पत्रिका', 'en': '📰 Math patrike'}


def notify_patrike(x):
    """One notification per app language; a tap opens that month's patrike."""
    session = firebase(required=False)
    if not session:
        say('No Firebase key: no notification sent.')
        return
    pid, s = session
    channel = 'test' if target() == 'test' else 'all'
    for lang in LANGS:
        body = str((x.get('message') or {}).get(lang, '')).strip().replace('\n', ' ')
        msg = {
            'condition': f"'{channel}' in topics && 'lang_{lang}' in topics",
            'notification': {'title': f"{PATRIKE_HEAD[lang]} · {x['id']}", 'body': body[:200]},
            'data': {'type': 'patrike', 'id': x['id']},
            'android': {'priority': 'high',
                        'notification': {'channel_id': 'announcements', 'tag': f'patrike-{x["id"]}',
                                         'click_action': OPEN}},
        }
        resp = s.post(f'https://fcm.googleapis.com/v1/projects/{pid}/messages:send', json={'message': msg}, timeout=30)
        print('Notification', lang, resp.status_code, resp.text[:200])
    say('Notification sent.')


DARSHAN_HEAD = {'kn': '🛕 ಇಂದು ದರ್ಶನ ಇರುವುದಿಲ್ಲ', 'mr': '🛕 आज दर्शन नाही', 'hi': '🛕 आज दर्शन नहीं होंगे',
                'en': '🛕 No darshan today'}


def notify_darshan(x):
    """Darshan closed today: one DATA-ONLY message per app language (the app shows it only while its
    darshan switch is on; a notification part would be shown by Android even when the switch is off)."""
    session = firebase(required=False)
    if not session:
        say('No Firebase key: no notification sent.')
        return
    pid, s = session
    channel = 'test' if target() == 'test' else 'all'
    for lang in LANGS:
        body = str((x.get('message') or {}).get(lang, '')).strip().replace('\n', ' ')
        msg = {
            'condition': f"'{channel}' in topics && 'lang_{lang}' in topics",
            'data': {'type': 'darshan', 'title': DARSHAN_HEAD[lang], 'body': body[:200]},
            'android': {'priority': 'high'},
        }
        resp = s.post(f'https://fcm.googleapis.com/v1/projects/{pid}/messages:send', json={'message': msg}, timeout=30)
        print('Notification', lang, resp.status_code, resp.text[:200])
    say('Notification sent.')


def bank_changed(old, new):
    keys = lambda d: (d.get('upi', {}).get('id'), d.get('upi', {}).get('qrUri'), d.get('upi', {}).get('qrImage'),
                      d.get('bank', {}).get('accNo'), d.get('bank', {}).get('ifsc'), d.get('bank', {}).get('accName'))
    return keys(old) != keys(new)


def op_file():
    name = env('FILE').strip()
    try:
        data = json.loads(env('DATA'))
    except ValueError:
        raise Fail('The form data is not valid.')
    check_file(name, data)

    def apply():
        old = read_json(path(name), {})
        if name == 'darshan.json' and aarti_for(data, now()) is not None:
            data['aarti'] = aarti_for(data, now())  # today's times from the admin's aarti times
        if name == 'seva.json':
            data['changed'] = now().strftime('%Y-%m-%d') if bank_changed(old, data) else old.get('changed', '')
        data['version'] = int(old.get('version', 0)) + 1
        write_json(path(name), data)
        return name

    desc, _ = save_with_retry(apply, lambda d: f'{d} updated', [folder()])
    publish()
    # A patrike just published: tell devotees (when the form asked to).
    pub = env('PUBLISH').strip()
    if name == 'patrike.json' and pub and notify_choice(False):
        issue = next((x for x in data.get('issues', []) if x.get('id') == pub and x.get('published')), None)
        if issue:
            notify_patrike(issue)
    # Darshan closed for today: tell devotees (only when the form asked to, and only for today).
    if name == 'darshan.json' and notify_choice(False):
        ct = data.get('closedToday') or {}
        if ct.get('date') == now().strftime('%Y-%m-%d'):
            notify_darshan(ct)
    finish_ok(f'Saved: {desc}')


# ---------- publishing ----------

def published_copy(name, data):
    """What the app gets: archived items left out, only the fields it reads."""
    if name in BOOKS or name.split('/')[-1] in TR_BOOKS:
        keep = ('id', 'songNo', 'songTitle', 'songTitleEng', 'songLyrics', 'author', 'authorEng', 'fix')
        return [{k: s[k] for k in keep if k in s} for s in data if not s.get('archived')]
    if name == 'content.json':
        data = dict(data)
        data['nudimuttugalu'] = [{k: v for k, v in x.items() if k in ('id', 'text', 'fix')}
                                 if isinstance(x, dict) else x
                                 for x in data.get('nudimuttugalu', [])
                                 if not (isinstance(x, dict) and x.get('archived'))]
        return data
    if name == 'seva.json':
        return {**data, 'sevas': [s for s in data.get('sevas', []) if not s.get('archived')]}
    if name == 'contact.json':
        return {**data, 'social': [s for s in data.get('social', []) if not s.get('archived')]}
    if name == 'utsava.json':
        return {**data, 'festivals': [f for f in data.get('festivals', []) if not f.get('archived')]}
    if name == 'patrike.json':  # drafts stay on the dashboard
        return {**data, 'issues': [x for x in data.get('issues', []) if x.get('published')]}
    return data


def build_tree(out):
    """Writes the files for this target into out/; returns {name: sha256}."""
    files = {}
    for name in FILES:
        data = read_json(path(name), None)
        if data is None:
            continue
        raw = (json.dumps(published_copy(name, data), ensure_ascii=False, separators=(',', ':')) + '\n').encode('utf-8')
        files[name] = raw
    media = folder() + 'media'
    if os.path.isdir(media):
        for f in sorted(os.listdir(media)):
            n = f'media/{f}'
            if MEDIA_RE.match(n):
                files[n] = open(os.path.join(media, f), 'rb').read()
    hashes = {}
    for name, raw in files.items():
        p = os.path.join(out, name)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, 'wb') as f:
            f.write(raw)
        hashes[name] = hashlib.sha256(raw).hexdigest()
    return hashes


def feed_copy():
    """The 🔔 feed, for phones that can't reach Firestore (the app reads it from manifest.json)."""
    try:
        import announcements
        import feed
        return {'announcements': announcements.live_feed(), 'photos': feed.photo_items(now())}
    except Exception as e:
        print('Feed copy skipped:', e)
        return {}


def copy_site(dest):
    """Festival photos, thumbnails, their index and announcement pictures (shared by live and test)."""
    for d in ('photos', 'thumbs'):
        if os.path.isdir(d):
            shutil.copytree(d, os.path.join(dest, d), dirs_exist_ok=True)
    if os.path.exists('index.json'):
        shutil.copy('index.json', os.path.join(dest, 'index.json'))
    if os.path.isdir('announcements'):
        os.makedirs(os.path.join(dest, 'announcements'), exist_ok=True)
        for f in os.listdir('announcements'):
            if f.lower().endswith(('.jpg', '.jpeg', '.png', '.webp')):
                shutil.copy(os.path.join('announcements', f), os.path.join(dest, 'announcements', f))


def publish():
    """Copies the content for this target to the published repository and tells the app."""
    token = env('PUBLISH_TOKEN').strip()
    if not token:
        raise Fail('Saved, but not published: the secret PUBLISH_TOKEN is not set.')
    for attempt in range(4):
        manifest = _publish_once(token)
        if manifest:
            break
        say('Someone else published at the same moment; trying again.')
        time.sleep(3 + attempt * 4)
    else:
        raise Fail('Saved, but not published: the published repository kept changing. Run "Publish again".')
    t = target()
    if firebase(required=False):
        write_versioned('feed/test' if t == 'test' else 'feed/main', {'content': manifest}, 'contentSeq', ms(now()))
        say('The app has been told (Firestore).')
    else:
        say('No Firebase key: phones will find the new content through the backup copy within a day.')
    return manifest


def _publish_once(token):
    """One try. Returns the manifest, or None when another publish moved the repository first."""
    t = target()
    work = tempfile.mkdtemp()
    repo = os.path.join(work, 'pub')
    url = env('PUBLISHED_URL') or f'https://x-access-token:{token}@github.com/{PUBLISHED}.git'
    if subprocess.run(['git', 'clone', '-q', '--depth=1', url, repo], capture_output=True).returncode != 0:
        raise Fail(f'Saved, but not published: could not open {PUBLISHED} (does it exist, and may the key write to it?).')
    seen = subprocess.run(['git', '-C', repo, 'rev-parse', 'HEAD'], capture_output=True, text=True).stdout.strip()
    staging = os.path.join(work, 'files')
    hashes = build_tree(staging)
    rev = hashlib.sha256('\n'.join(f'{k}:{v}' for k, v in sorted(hashes.items())).encode()).hexdigest()[:12]
    # Keep this rev and the one before (phones half-way through a download), drop older ones.
    tdir = os.path.join(repo, t)
    old = read_json(os.path.join(tdir, 'manifest.json'), {})
    keep = {rev, old.get('rev', '')}
    if os.path.isdir(tdir):
        for d in os.listdir(tdir):
            if os.path.isdir(os.path.join(tdir, d)) and d not in keep:
                shutil.rmtree(os.path.join(tdir, d))
    shutil.copytree(staging, os.path.join(tdir, rev), dirs_exist_ok=True)
    site = os.path.join(repo, 'site')
    copy_site(site)
    base = f'{t}/{{rev}}/'
    manifest = {
        'rev': rev,
        'bases': [f'https://cdn.jsdelivr.net/gh/{PUBLISHED}@main/{base}',
                  f'https://raw.githubusercontent.com/{PUBLISHED}/main/{base}'],
        'photos': f'https://raw.githubusercontent.com/{PUBLISHED}/main/site/',
        'files': hashes,
    }
    write_json(os.path.join(tdir, 'manifest.json'), {**manifest, 'feed': feed_copy(), 'at': ms(now())})
    with open(os.path.join(repo, 'README.md'), 'w', encoding='utf-8') as f:
        f.write('# Published app content\n\nWritten by the forms of the content repository. Do not edit by hand.\n')
    # One fresh commit each time, so this repository never grows.
    g = lambda *a: subprocess.run(['git', '-C', repo, *a], capture_output=True, text=True)
    g('checkout', '-q', '--orphan', 'fresh')
    g('add', '-A')
    who = actor()
    g('-c', f'user.name={who}', '-c', f'user.email={who}@users.noreply.github.com', 'commit', '-q', '-m',
      f'Publish {t} {rev}')
    lease = f'--force-with-lease=main:{seen}' if seen else '--force'
    p = g('push', '-q', lease, 'origin', 'fresh:main')
    shutil.rmtree(work, ignore_errors=True)
    if p.returncode != 0:
        if 'stale info' in p.stderr or 'rejected' in p.stderr:
            return None
        raise Fail(f'Saved, but not published: {p.stderr.strip()[:200]}')
    say(f'Published {len(hashes)} files ({t}, version {rev}).')
    return manifest


# ---------- notifications ----------

def notify_choice(default):
    v = env('NOTIFY').strip().lower()
    if not v:
        return default
    return v in ('true', 'yes', '1', 'on')


HEAD = {
    'added': {'kn': '🆕 {book}: ಹೊಸ ಹಾಡು', 'mr': '🆕 {book}: नवीन गीत', 'hi': '🆕 {book}: नया गीत', 'en': '🆕 New in {book}'},
    'edited': {'kn': '✎ {book}: ತಿದ್ದಲಾಗಿದೆ', 'mr': '✎ {book}: दुरुस्ती', 'hi': '✎ {book}: सुधार', 'en': '✎ Corrected in {book}'},
}
NUDI = {'kn': 'ನುಡಿಮುತ್ತುಗಳು', 'mr': 'नुडिमुत्तुगळु', 'hi': 'नुडिमुत्तुगळु', 'en': 'Nudimuttugalu'}


def notify_song(name, r):
    """One notification per app language; a tap opens that song (or Nudimuttu)."""
    session = firebase(required=False)
    if not session:
        say('No Firebase key: no notification sent.')
        return
    pid, s = session
    channel = 'test' if target() == 'test' else 'all'
    for lang in LANGS:
        bookname = NUDI[lang] if name == 'nudimuttu' else BOOKS[name][lang]
        title = HEAD[r['kind']][lang].format(book=bookname)
        body = (f"{r.get('number', r['id'])} · " if name != 'nudimuttu' else f"{r['id']} · ") + r.get('title', '')
        msg = {
            'condition': f"'{channel}' in topics && 'lang_{lang}' in topics",
            'notification': {'title': title, 'body': body[:300]},
            'data': {'type': 'song', 'file': name, 'id': str(r['id']), 'kind': r['kind']},
            'android': {'priority': 'high',
                        'notification': {'channel_id': 'announcements', 'tag': f'song-{name}-{r["id"]}',
                                         'click_action': OPEN}},
        }
        resp = s.post(f'https://fcm.googleapis.com/v1/projects/{pid}/messages:send', json={'message': msg}, timeout=30)
        print('Notification', lang, resp.status_code, resp.text[:200])
    say('Notification sent.')


# ---------- Sri Siddha Shankar Swami Charitre (content.json page "story"), one section in all 4 languages ----------

STORY = 'story'
# The Home tile name of this page (same in the devotee app, Admin website and Admin app).
STORY_NAME = {'kn': 'ಶ್ರೀ ಸಿದ್ಧ ಶಂಕರ ಸ್ವಾಮಿ ಚರಿತ್ರೆ', 'mr': 'श्री सिद्ध शंकर स्वामी चरित्र',
              'hi': 'श्री सिद्ध शंकर स्वामी चरित्र', 'en': 'Sri Siddha Shankar Swami Charitre'}
STORY_TYPES = ('text', 'heading')


def story_files():
    return {l: ('content.json' if l == 'kn' else f'i18n/{l}/content.json') for l in LANGS}


def op_story():
    """SECTION = gzip+base64 JSON {op: add|edit|move|remove, index, to, texts: {kn, mr, hi, en}, type, titles}.
    The 4 language copies of the page keep the same sections in the same order."""
    try:
        x = json.loads(gzip.decompress(base64.b64decode(env('SECTION'))).decode('utf-8'))
    except Exception:
        raise Fail('The section is not valid.')
    op = x.get('op')
    if op not in ('add', 'edit', 'move', 'remove'):
        raise Fail(f'Unknown action {op}.')
    texts = {}
    if op in ('add', 'edit'):
        for lang, label in (('kn', 'Kannada'), ('mr', 'Marathi'), ('hi', 'Hindi'), ('en', 'English')):
            t = clean_text((x.get('texts') or {}).get(lang, ''))
            if not t:
                raise Fail(f'The {label} text is empty.')
            if len(t) > LYRICS_MAX * 2:
                raise Fail(f'The {label} text is too long ({len(t)} letters, at most {LYRICS_MAX * 2}).')
            texts[lang] = t
    titles = {}
    for lang in LANGS:
        t = clean_text((x.get('titles') or {}).get(lang, ''))
        if t:
            titles[lang] = t
    kind = x.get('type') if x.get('type') in STORY_TYPES else 'text'

    def apply():
        pages = {l: load(n) for l, n in story_files().items()}
        lists = {l: pages[l].setdefault('pages', {}).get(STORY, {}).get('blocks') for l in LANGS}
        for l, b in lists.items():
            if not isinstance(b, list):
                raise Fail(f'The {l} copy of the charitre is missing.')
        n = len(lists['kn'])
        if any(len(b) != n for b in lists.values()):
            raise Fail('The 4 language copies have a different number of sections: fix them in Pages first.')
        try:
            i = int(x.get('index', n))
        except (TypeError, ValueError):
            raise Fail('Section number is not valid.')
        if not 0 <= i <= (n if op == 'add' else n - 1):
            raise Fail('That section is not there (someone changed it?). Reload and try again.')
        if op != 'add' and any(lists[l][i].get('type') not in STORY_TYPES for l in LANGS):
            raise Fail('That part is built in (picture, banner or signature) and can not be changed here.')
        for l in LANGS:
            b = lists[l]
            if op == 'add':
                b.insert(i, {'type': kind, 'text': texts[l]})
            elif op == 'edit':
                b[i] = {**b[i], 'text': texts[l]}
            elif op == 'remove':
                b.pop(i)
            else:
                to = int(x.get('to', i))
                if not 0 <= to < n:
                    raise Fail('The new place is not valid.')
                b.insert(to, b.pop(i))
            if titles.get(l):
                pages[l]['pages'][STORY]['title'] = titles[l]
        for l, name in story_files().items():
            write_json(path(name), pages[l])
        return f'section {i + 1} {op}'

    desc, _ = save_with_retry(apply, lambda d: f'{STORY_NAME["en"]}: {d}', [folder()])
    publish()
    finish_ok(f'Saved: {desc}')


# ---------- photos of a page (About Me): the same pictures in all 4 language copies ----------

PHOTO_PAGES = ('nanna_bagge',)


def op_page_images():
    """IMAGES = JSON {page, op: cover|add|remove, images: [media/x.jpg, ...], index}.
    cover: the page's first picture (the round photo) becomes images[0].
    add: the pictures go in after the first picture, in order. remove: takes out the picture at index.
    The photo files were saved into media/ by the Admin website or app just before."""
    try:
        x = json.loads(env('IMAGES'))
    except Exception:
        raise Fail('The photo change is not valid.')
    page, op = x.get('page'), x.get('op')
    if page not in PHOTO_PAGES:
        raise Fail(f'Photos can only be changed here on: {", ".join(PHOTO_PAGES)}.')
    if op not in ('cover', 'add', 'remove'):
        raise Fail(f'Unknown action {op}.')
    images = [str(i) for i in (x.get('images') or [])]
    if op != 'remove':
        if not images or len(images) > 30:
            raise Fail('Choose between 1 and 30 photos.')
        for img in images:
            if not MEDIA_RE.match(img):
                raise Fail(f'Picture name not allowed: {img}')

    def apply():
        for img in images:
            if op != 'remove' and not os.path.isfile(folder() + img):
                raise Fail(f'The photo {img} was not saved. Upload it again.')
        pages = {l: load(n) for l, n in story_files().items()}
        lists = {l: pages[l].setdefault('pages', {}).get(page, {}).get('blocks') for l in LANGS}
        for l, b in lists.items():
            if not isinstance(b, list):
                raise Fail(f'The {l} copy of the page is missing.')
        for l in LANGS:
            b = lists[l]
            pics = [i for i, blk in enumerate(b) if blk.get('type') == 'image']
            if op == 'cover':
                if pics:
                    b[pics[0]] = {'type': 'image', 'image': images[0]}
                else:
                    b.insert(0, {'type': 'image', 'image': images[0]})
            elif op == 'add':
                at = pics[0] + 1 if pics else 0
                for k, img in enumerate(images):
                    b.insert(at + k, {'type': 'image', 'image': img})
            else:
                try:
                    i = int(x.get('index'))
                except (TypeError, ValueError):
                    raise Fail('Picture number is not valid.')
                if i not in pics:
                    raise Fail('That picture is not there (someone changed it?). Reload and try again.')
                if i == pics[0]:
                    raise Fail('The round photo can be changed but not removed.')
                b.pop(i)
        for l, name in story_files().items():
            write_json(path(name), pages[l])
        return f'{page}: photos {op} ({len(images) or 1})'

    desc, _ = save_with_retry(apply, lambda d: d, [folder()])
    publish()
    finish_ok(f'Saved: {desc}')


# ---------- seed and check ----------

def seed(src):
    """One time: copies the app's built-in content (assets folder) into content/ and test/content/,
    giving every song and Nudimuttu its permanent ID (= its number today)."""
    for dest in ('content/', 'test/content/'):
        for name in FILES:
            s = os.path.join(src, name)
            if not os.path.exists(s):
                continue
            data = json.load(open(s, encoding='utf-8'))
            if name in BOOKS:
                for x in data:
                    x.setdefault('id', re.sub(r'\D', '', x.get('songNo', '')))
            if name == 'content.json':
                nudi_items(data)
            write_json(dest + name, data)
        os.makedirs(dest + 'media', exist_ok=True)
        open(dest + 'media/.keep', 'w').close()


def check():
    """Every file loads and the rules hold (also run by the tests)."""
    for name in FILES:
        data = read_json(path(name), None)
        if data is None:
            raise Fail(f'{name} missing')
        if name in BOOKS:
            ids = [str(s.get('id', '')) for s in data]
            if len(set(ids)) != len(ids) or not all(ids):
                raise Fail(f'{name}: IDs missing or repeated')
        if name in SMALL:
            check_file(name, data)
    say('Content is valid.')


OPS = {'song-add': op_song, 'song-edit': op_song, 'song-move': op_song, 'song-archive': op_song,
       'song-restore': op_song, 'nudi-add': op_nudi, 'nudi-edit': op_nudi, 'nudi-move': op_nudi,
       'nudi-archive': op_nudi, 'nudi-restore': op_nudi, 'page-set': op_page, 'story-section': op_story, 'page-images': op_page_images, 'file-set': op_file}


def main():
    op = sys.argv[1] if len(sys.argv) > 1 else env('ACTION').strip()
    # The dashboard sends one JSON "payload" ({"file": .., "id": .., "title": .., …}); each key becomes FILE, ID, ….
    payload = env('PAYLOAD').strip()
    if payload:
        try:
            for k, v in json.loads(payload).items():
                if re.fullmatch(r'[a-z_]+', k):
                    os.environ[k.upper()] = v if isinstance(v, str) else json.dumps(v, ensure_ascii=False)
        except ValueError:
            raise Fail('The form data is not valid.')
    os.environ['OP'] = op
    if op == 'seed':
        seed(sys.argv[2])
    elif op == 'check':
        check()
    elif op == 'publish':
        publish()
        finish_ok(f'Published ({target()})')
    elif op == 'publish-quiet':
        # After photos or announcement pictures change: refresh the published copy, never fail the caller.
        if not env('PUBLISH_TOKEN').strip() or not os.path.isdir(folder()):
            print('Not published (no PUBLISH_TOKEN or no content yet).')
            return
        try:
            publish()
        except Fail as e:
            print('Not published:', e)
    elif op == 'aarti-today':
        op_aarti_today()
    elif op in OPS:
        OPS[op]()
    else:
        raise Fail(__doc__)


if __name__ == '__main__':
    run(main)
