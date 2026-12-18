"""Nightly housekeeping (app 1.0), once a day for TARGET live and test.

1. Old private data is not kept forever (12 months, as promised in the privacy policy):
   prayers      answered or hidden, 12 months after the answer        → deleted
   annadana     12 months after the annadana date (any status)        → deleted
   seva_payments  'notfound', 12 months after it was sent              → deleted
                  'received', 12 months after it was received          → name, UPI number and phone ids removed;
                                                                         receipt number, seva and amount stay
                                                                         for the Math's accounts
   Anything still waiting for the Math ('new', 'pending', 'approved' days ahead) is never touched.
2. The app's one public record (feed/main or feed/test) may hold at most 1 MB. Past 700 KB the
   Admin App gets one alert a day, long before anything can stop working.

    python tools/housekeeping.py run       (TARGET = live or test)
"""
import datetime
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import Fail, finish_ok, firebase, now, run, say, target, value  # noqa: E402
from private import _base, create_marker, plain  # noqa: E402

KEEP_DAYS = 365
FEED_WARN = 700 * 1024
STRIP = ('name', 'upiRef', 'install', 'token')


def _day(v):
    """A Firestore time / ISO text / YYYY-MM-DD → date (or None)."""
    s = str(v or '')[:10]
    try:
        return datetime.date.fromisoformat(s)
    except ValueError:
        return None


def decide(col, d, today):
    """What to do with one private document: 'delete', 'strip' or None (keep as it is)."""
    cutoff = today - datetime.timedelta(days=KEEP_DAYS)
    status = d.get('status')
    if col == 'prayers':
        if status not in ('pooja', 'replied', 'hidden'):
            return None
        when = _day(d.get('repliedAt')) or _day(d.get('t'))
        return 'delete' if when and when < cutoff else None
    if col == 'annadana':
        when = _day(d.get('date')) or _day(d.get('t'))
        return 'delete' if when and when < cutoff else None
    if col == 'seva_payments':
        if status == 'notfound':
            when = _day(d.get('checkedAt')) or _day(d.get('t'))
            return 'delete' if when and when < cutoff else None
        if status == 'received':
            if all(not d.get(k) for k in STRIP):
                return None                                   # already done
            when = _day(d.get('receivedAt')) or _day(d.get('t'))
            return 'strip' if when and when < cutoff else None
    return None


def feed_size(fields):
    """Bytes of a feed document, about as Firestore counts them (JSON of its fields)."""
    return len(json.dumps(fields, ensure_ascii=False).encode('utf-8'))


# ---------- Firestore ----------

def _all(col, ch):
    base, s = _base()
    where = {'fieldFilter': {'field': {'fieldPath': 'ch'}, 'op': 'EQUAL', 'value': value(ch)}}
    out, start = [], None
    while True:
        q = {'from': [{'collectionId': col}], 'where': where, 'orderBy': [{'field': {'fieldPath': '__name__'}}],
             'limit': 300}
        if start:
            q['startAt'] = {'values': [{'referenceValue': start}], 'before': False}
        r = s.post(f'{base}:runQuery', json={'structuredQuery': q}, timeout=60)
        if not r.ok:
            raise Fail(f'Could not read {col} from Firebase (HTTP {r.status_code}).')
        rows = [row['document'] for row in r.json() if row.get('document')]
        out += [(d['name'].split('/documents/')[1], {k: plain(v) for k, v in d.get('fields', {}).items()}) for d in rows]
        if len(rows) < 300:
            return out
        start = rows[-1]['name']


def _delete(path):
    base, s = _base()
    r = s.delete(f'{base}/{path}', timeout=30)
    if not r.ok:
        raise Fail(f'Could not delete {path} (HTTP {r.status_code}).')


def _strip(path):
    base, s = _base()
    fields = {k: '' for k in STRIP}
    fields['removedAt'] = now().isoformat(timespec='seconds')
    params = [('updateMask.fieldPaths', k) for k in fields] + [('currentDocument.exists', 'true')]
    r = s.patch(f'{base}/{path}', params=params, json={'fields': {k: value(v) for k, v in fields.items()}}, timeout=30)
    if not r.ok:
        raise Fail(f'Could not clean {path} (HTTP {r.status_code}).')


def cleanup(ch, today):
    done = {'delete': 0, 'strip': 0}
    for col in ('prayers', 'annadana', 'seva_payments'):
        for path, d in _all(col, ch):
            what = decide(col, d, today)
            if what == 'delete':
                _delete(path)
            elif what == 'strip':
                _strip(path)
            if what:
                done[what] += 1
    return done


def check_feed(ch, today):
    base, s = _base()
    doc = 'feed/test' if ch == 'test' else 'feed/main'
    r = s.get(f'{base}/{doc}', timeout=30)
    if r.status_code == 404:
        return 0
    if not r.ok:
        raise Fail(f'Could not read {doc} (HTTP {r.status_code}).')
    size = feed_size(r.json().get('fields', {}))
    if size > FEED_WARN and create_marker(f'adminAlerts/feedsize_{ch}_{today.isoformat()}'):
        from admin_alerts import push
        push(f'admin_{ch}', {'kind': 'feedsize', 'id': today.isoformat(), 'ch': ch,
                             'size': f'{size // 1024} KB', 'pct': str(round(100 * size / (1024 * 1024)))})
    return size


def main():
    if (sys.argv[1] if len(sys.argv) > 1 else '') != 'run':
        raise Fail(__doc__)
    firebase()
    ch = 'test' if target() == 'test' else 'live'
    today = now().date()
    done = cleanup(ch, today)
    size = check_feed(ch, today)
    say(f'{ch}: {done["delete"]} old private item(s) deleted, {done["strip"]} old receipt(s) made nameless; '
        f'app record {size // 1024} KB of 1024 KB.')
    finish_ok(f'Housekeeping {ch}: {done["delete"]} deleted, {done["strip"]} made nameless')


if __name__ == '__main__':
    run(main)
