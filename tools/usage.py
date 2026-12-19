"""Usage counts and crash notes from the devotee app (1.0).

Phones (only when "ಆ್ಯಪ್ ಸುಧಾರಣೆಗೆ ಸಹಾಯ" is on) ADD small documents; they can never read or change anything:
  usage_daily/<auto>  {ch, day, lang, ver, android, pages{key: n}, songs{"Book.json#id": n}, notifOpen}
  crash_notes/<auto>  {ch, at, ver, android, model, page, error, sig}
No names, phone numbers, device IDs or typed text.

This job adds them up for the Admin 📊 Usage page and then deletes the raw documents:
  stats/<ch>_<YYYY-MM-DD>   {ch, day, phones, opens, pages{}, songs{}, langs{}, vers{}, notifOpen, crashes}
  crash_sigs/<ch>_<sig>     {ch, sig, count, first, last, page, error, ver, android, models[], fixed}
A crash kind never seen before (or seen again after "Mark fixed") is pushed once to the Admin App.

    python tools/usage.py rollup      (TARGET = live or test)
"""
import datetime
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import IST, Fail, finish_ok, firebase, now, run, say, target, value  # noqa: E402
from private import _base, plain  # noqa: E402

KEY_RE = re.compile(r'^[a-z][a-z0-9_]{0,30}$')
SONG_RE = re.compile(r'^[A-Za-z]{1,30}\.json#[0-9A-Za-z_-]{1,12}$')
SIG_RE = re.compile(r'^[0-9a-f]{8,40}$')
DAY_RE = re.compile(r'^\d{4}-\d{2}-\d{2}$')
LANGS = ('kn', 'mr', 'hi', 'en')
MAX_PAGES, MAX_SONGS, MAX_COUNT = 60, 200, 5000
MAX_ALERTS = 3                 # crash alerts a run; past that, one "and N more" alert (no flood)


def _n(x):
    try:
        x = int(x)
    except (TypeError, ValueError):
        return 0
    return x if 0 < x <= MAX_COUNT else 0


def _short(s, n):
    return re.sub(r'\s+', ' ', str(s or '')).strip()[:n]


# ---------- pure logic (tested) ----------

def add_usage(totals, d, today):
    """Adds one usage_daily document into totals {day: stats}. Bad or future documents are skipped.
    Returns True if it was counted."""
    day = str(d.get('day', ''))
    if not DAY_RE.match(day) or day >= today:
        return False
    t = totals.setdefault(day, {'phones': 0, 'opens': 0, 'pages': {}, 'songs': {}, 'langs': {}, 'vers': {},
                                'notifOpen': 0, 'crashes': 0})
    pages = d.get('pages') if isinstance(d.get('pages'), dict) else {}
    songs = d.get('songs') if isinstance(d.get('songs'), dict) else {}
    t['phones'] += 1
    for k, v in list(pages.items())[:MAX_PAGES]:
        if KEY_RE.match(str(k)) and _n(v):
            t['pages'][k] = t['pages'].get(k, 0) + _n(v)
            t['opens'] += _n(v)
    for k, v in list(songs.items())[:MAX_SONGS]:
        if SONG_RE.match(str(k)) and _n(v):
            k = k.replace('.', '_')            # Firestore map keys: no dots
            t['songs'][k] = t['songs'].get(k, 0) + _n(v)
    lang = d.get('lang') if d.get('lang') in LANGS else 'other'
    t['langs'][lang] = t['langs'].get(lang, 0) + 1
    ver = _short(d.get('ver'), 12) or '?'
    ver = re.sub(r'[^0-9A-Za-z_-]', '_', ver)
    t['vers'][ver] = t['vers'].get(ver, 0) + 1
    t['notifOpen'] += _n(d.get('notifOpen'))
    return True


def merge_stats(old, new):
    """old + new, both stats dicts (old may be None)."""
    if not old:
        return new
    out = dict(old)
    for k in ('phones', 'opens', 'notifOpen', 'crashes'):
        out[k] = int(old.get(k, 0) or 0) + int(new.get(k, 0) or 0)
    for k in ('pages', 'songs', 'langs', 'vers'):
        m = dict(old.get(k) or {})
        for kk, v in (new.get(k) or {}).items():
            m[kk] = int(m.get(kk, 0) or 0) + v
        out[k] = m
    return out


def add_crash(sigs, d):
    """Adds one crash note into sigs {sig: info}. Returns the day it happened (IST) or None if skipped."""
    sig = str(d.get('sig', ''))
    if not SIG_RE.match(sig):
        return None
    at = str(d.get('at') or '')
    try:
        at = re.sub(r'(\.\d{6})\d+', r'\1', at)              # Firestore may give nanoseconds
        when = datetime.datetime.fromisoformat(at.replace('Z', '+00:00')).astimezone(IST)
    except ValueError:
        when = now()
    s = sigs.setdefault(sig, {'count': 0, 'first': when.isoformat(timespec='seconds'), 'models': []})
    s['count'] += 1
    s['last'] = max(s.get('last', ''), when.isoformat(timespec='seconds'))
    s['first'] = min(s['first'], when.isoformat(timespec='seconds'))
    s['page'] = _short(d.get('page'), 30)
    s['error'] = _short(d.get('error'), 300)
    s['ver'] = _short(d.get('ver'), 12)
    s['android'] = _n(d.get('android')) or 0
    m = _short(d.get('model'), 40)
    if m and m not in s['models'] and len(s['models']) < 5:
        s['models'].append(m)
    return when.strftime('%Y-%m-%d')


def merge_sig(old, new):
    """old crash_sigs document + this batch. Returns (document, alert?) – alert when new or back after Mark fixed."""
    if not old:
        return dict(new, fixed=False), True
    out = dict(old)
    out['count'] = int(old.get('count', 0) or 0) + new['count']
    out['last'] = max(str(old.get('last', '')), new['last'])
    out['first'] = min(str(old.get('first') or new['first']), new['first'])
    for k in ('page', 'error', 'ver', 'android'):
        out[k] = new[k] or old.get(k)
    out['models'] = (list(old.get('models') or []) + [m for m in new['models'] if m not in (old.get('models') or [])])[:5]
    back = bool(old.get('fixed'))
    out['fixed'] = False
    return out, back


def alert_plan(new_kinds, cap=MAX_ALERTS):
    """The crash kinds to alert one by one (at most cap) and how many more get a single summary alert."""
    return new_kinds[:cap], max(0, len(new_kinds) - cap)


# ---------- Firestore ----------

def _docs(collection, ch):
    base, s = _base()
    where = {'fieldFilter': {'field': {'fieldPath': 'ch'}, 'op': 'EQUAL', 'value': value(ch)}}
    r = s.post(f'{base}:runQuery', json={'structuredQuery': {'from': [{'collectionId': collection}], 'where': where,
                                                            'limit': 300}}, timeout=60)
    if not r.ok:
        raise Fail(f'Could not read {collection} from Firebase (HTTP {r.status_code}).')
    return [(row['document']['name'].split('/documents/')[1],
             {k: plain(v) for k, v in row['document'].get('fields', {}).items()})
            for row in r.json() if row.get('document')]


def _get(path):
    base, s = _base()
    r = s.get(f'{base}/{path}', timeout=30)
    if r.status_code == 404:
        return None
    if not r.ok:
        raise Fail(f'Could not read {path} (HTTP {r.status_code}).')
    return {k: plain(v) for k, v in r.json().get('fields', {}).items()}


def _put(path, fields):
    base, s = _base()
    r = s.patch(f'{base}/{path}', json={'fields': {k: value(v) for k, v in fields.items()}}, timeout=30)
    if not r.ok:
        raise Fail(f'Could not save {path} (HTTP {r.status_code}).')


def _delete(path):
    base, s = _base()
    s.delete(f'{base}/{path}', timeout=30)


def rollup():
    ch = 'test' if target() == 'test' else 'live'
    today = now().strftime('%Y-%m-%d')
    used = skipped = crashes = alerts = 0
    for _ in range(20):                                    # at most 6000 documents a run
        docs = _docs('usage_daily', ch)
        if not docs:
            break
        totals, done = {}, []
        for path, d in docs:
            if add_usage(totals, d, today):
                used += 1
                done.append(path)
            elif str(d.get('day', '')) >= today and DAY_RE.match(str(d.get('day', ''))):
                continue                                   # today's: next run
            else:
                skipped += 1
                done.append(path)
        for day, t in totals.items():
            _put(f'stats/{ch}_{day}', dict(merge_stats(_get(f'stats/{ch}_{day}'), t), ch=ch, day=day))
        for path in done:
            _delete(path)
        if len(docs) < 300 or not done:
            break
    from admin_alerts import push
    new_kinds = []
    for _ in range(20):
        docs = _docs('crash_notes', ch)
        if not docs:
            break
        sigs, per_day = {}, {}
        for path, d in docs:
            day = add_crash(sigs, d)
            if day:
                crashes += 1
                per_day[day] = per_day.get(day, 0) + 1
        for sig, info in sigs.items():
            doc, alert = merge_sig(_get(f'crash_sigs/{ch}_{sig}'), info)
            doc = dict(doc, ch=ch, sig=sig)
            _put(f'crash_sigs/{ch}_{sig}', doc)
            if alert:
                new_kinds.append((sig, doc))
        for day, n in per_day.items():
            _put(f'stats/{ch}_{day}', dict(merge_stats(_get(f'stats/{ch}_{day}'), {'crashes': n}), ch=ch, day=day))
        for path, _ in docs:
            _delete(path)
        if len(docs) < 300:
            break
    one_by_one, more = alert_plan(new_kinds)
    for sig, doc in one_by_one:
        if push(f'admin_{ch}', {'kind': 'crash', 'id': sig, 'ch': ch, 'page': doc.get('page', ''),
                                'error': doc.get('error', '')[:120], 'ver': doc.get('ver', '')}):
            alerts += 1
    if more and push(f'admin_{ch}', {'kind': 'crash', 'id': f'more-{now().strftime("%Y%m%d%H%M")}', 'ch': ch,
                                     'page': '📊 Usage', 'error': f'and {more} more new crash kinds: see 📊 Usage', 'ver': ''}):
        alerts += 1
    say(f'{ch}: {used} daily counts added, {skipped} unreadable skipped, {crashes} crash notes, {alerts} new crash alert(s).')
    finish_ok(f'Usage {ch}: {used} counts, {crashes} crashes')


def main():
    if (sys.argv[1] if len(sys.argv) > 1 else '') != 'rollup':
        raise Fail(__doc__)
    firebase()
    rollup()


if __name__ == '__main__':
    run(main)
