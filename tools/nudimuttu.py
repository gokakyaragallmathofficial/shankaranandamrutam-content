"""YouTube links for the Nudimuttugalu, by each one's number (1–103), at most 10 each.

nudimuttu/videos.json  {"seq": N, "items": {"29": [{"id", "title", "short"?, "added", "by"}]},
                        "unavailable": [...]}  (test copy: test/nudimuttu/videos.json)
Every change is copied to Firestore media/nudimuttu (test: media/nudimuttu_test), which the app
reads live.

Usage: python tools/nudimuttu.py add|edit|move|remove|bulk|check|sync
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import youtube
from common import (Fail, actor, finish_ok, firebase, now, read_json, root, run, save_with_retry,
                    say, target, write_json, write_versioned)

MAX_LINKS = 10
LIST = 'nudimuttu/list.json'


def path():
    return f'{root()}nudimuttu/videos.json'


def count():
    """Highest Nudimuttu ID: the permanent IDs of content.json (v9.21), else the old list."""
    items = read_json(f'{root()}content/content.json', {}).get('nudimuttugalu') or []
    ids = [int(x['id']) for x in items if isinstance(x, dict) and str(x.get('id', '')).isdigit()]
    return max(ids + [len(read_json(LIST, {'items': []}).get('items', [])) or 103])


def env(name):
    return os.environ.get(name, '').strip()


def check_number(text):
    text = str(text or '').strip()
    if not re.fullmatch(r'\d{1,3}', text) or not 1 <= int(text) <= count():
        raise Fail(f'Nudimuttu number "{text}" must be from 1 to {count()}.')
    return str(int(text))


def load():
    data = read_json(path(), {'seq': 0, 'items': {}})
    data.setdefault('items', {})
    return data


def save(data):
    data['seq'] = int(data.get('seq', 0)) + 1
    data['items'] = {k: v for k, v in sorted(data['items'].items(), key=lambda kv: int(kv[0])) if v}
    write_json(path(), data)


def link_entry(link, check=True):
    vid, short = youtube.parse(link)
    entry = {'id': vid}
    if short:
        entry['short'] = True
    if check:
        title, embeddable = youtube.check(vid)
        entry['title'] = title
        if not embeddable:
            say(f'Note: {vid} cannot play inside other apps; the app will open it in YouTube.')
    entry['added'] = now().strftime('%Y-%m-%d')
    entry['by'] = actor()
    return entry


def which(links, text):
    """Index of a link given by its position (1, 2…) or by the link itself."""
    text = (text or '').strip()
    if not text:
        raise Fail('Say which link: its position (1, 2, …) or the link.')
    if re.fullmatch(r'\d{1,2}', text):
        i = int(text) - 1
        if not 0 <= i < len(links):
            raise Fail(f'There is no link number {text} (this Nudimuttu has {len(links)}).')
        return i
    vid, _ = youtube.parse(text)
    for i, l in enumerate(links):
        if l['id'] == vid:
            return i
    raise Fail(f'Video {vid} is not linked to this Nudimuttu.')


def publish():
    data = load()
    items = {k: [{kk: vv for kk, vv in l.items() if kk in ('id', 'title', 'short')} for l in v]
             for k, v in data['items'].items()}
    doc = 'media/nudimuttu_test' if target() == 'test' else 'media/nudimuttu'
    write_versioned(doc, {'items': items}, 'nudimuttuSeq', int(data.get('seq', 0)))


NAME = {'kn': 'ನುಡಿಮುತ್ತು', 'en': 'Amulya Vachan', 'hi': 'अमूल्य वचन', 'mr': 'अमूल्य वचन'}
TITLE = {'kn': '🎬 ಹೊಸ ನುಡಿಮುತ್ತು ವೀಡಿಯೊ', 'en': '🎬 New Nudimuttu video',
         'hi': '🎬 नया अमूल्य वचन वीडियो', 'mr': '🎬 नवीन अमूल्य वचन व्हिडिओ'}
TITLE_MANY = {'kn': '🎬 ಹೊಸ ನುಡಿಮುತ್ತು ವೀಡಿಯೊಗಳು', 'en': '🎬 New Nudimuttu videos',
              'hi': '🎬 नए अमूल्य वचन वीडियो', 'mr': '🎬 नवीन अमूल्य वचन व्हिडिओ'}


def notify(added):
    """One notification for newly added links: [(number, entry)]. Tapping it opens that Nudimuttu.
    Live: one per app language (topics lang_kn …); test: only the test app (topic test)."""
    if not added or os.environ.get('NOTIFY', 'true').strip().lower() in ('false', 'no', '0', 'off'):
        return
    pid, s = firebase()
    nums = sorted({int(n) for n, _ in added})
    first = str(nums[0])
    langs = ['kn', 'en'] if target() == 'test' else ['kn', 'mr', 'hi', 'en']
    for lang in langs:
        if len(added) == 1:
            n, e = added[0]
            title, body = TITLE[lang], f'{NAME[lang]} {n}: {e.get("title") or ""}'.strip()
        else:
            title = TITLE_MANY[lang]
            body = f'{len(added)} × {NAME[lang]} ' + ', '.join(str(x) for x in nums)
        msg = {'message': {
            'topic': 'test' if target() == 'test' else f'lang_{lang}',
            'notification': {'title': title, 'body': body},
            'data': {'type': 'nudimuttu', 'number': first},
            'android': {'priority': 'high', 'ttl': '604800s',
                        'notification': {'channel_id': 'announcements', 'tag': 'nudimuttu-' + first,
                                         'click_action': 'com.gokakyaragallmathofficial.OPEN_NOTIFICATION'}},
        }}
        if len(added) == 1:
            msg['message']['notification']['image'] = f'https://i.ytimg.com/vi/{added[0][1]["id"]}/hqdefault.jpg'
        r = s.post(f'https://fcm.googleapis.com/v1/projects/{pid}/messages:send', json=msg, timeout=30)
        print('Notification', lang, r.status_code, r.text[:200])
    say('A notification was sent' + (' to the test app.' if target() == 'test' else ' to everyone.'))


def done(headline, n):
    links = load()['items'].get(n, [])
    say(f'**Nudimuttu {n}** now has {len(links)} link(s):')
    for i, l in enumerate(links, 1):
        say(f'- {i}. [{l.get("title") or l["id"]}](https://youtu.be/{l["id"]})')
    finish_ok(headline, number=int(n), links=len(links))


# ---------- actions ----------

def add():
    n = check_number(env('NUMBER'))
    entry = link_entry(env('LINK'))
    pos = env('POSITION')
    firebase()

    def apply():
        data = load()
        links = data['items'].setdefault(n, [])
        if any(l['id'] == entry['id'] for l in links):
            raise Fail(f'Video {entry["id"]} is already linked to Nudimuttu {n}.')
        if len(links) >= MAX_LINKS:
            raise Fail(f'Nudimuttu {n} already has {MAX_LINKS} links (the most allowed).')
        at = len(links)
        if pos:
            if not re.fullmatch(r'\d{1,2}', pos) or not 1 <= int(pos) <= len(links) + 1:
                raise Fail(f'Position "{pos}" must be from 1 to {len(links) + 1}.')
            at = int(pos) - 1
        links.insert(at, entry)
        save(data)
        return n

    save_with_retry(apply, f'Nudimuttu add: {n} {entry["id"]}', [f'{root()}nudimuttu'])
    publish()
    notify([(n, entry)])
    done(f'Link added to Nudimuttu {n}', n)


def edit():
    n = check_number(env('NUMBER'))
    entry = link_entry(env('LINK'))
    firebase()

    def apply():
        data = load()
        links = data['items'].get(n, [])
        i = which(links, env('WHICH'))
        if any(l['id'] == entry['id'] for j, l in enumerate(links) if j != i):
            raise Fail(f'Video {entry["id"]} is already linked to Nudimuttu {n}.')
        links[i] = entry
        save(data)
        return n

    save_with_retry(apply, f'Nudimuttu edit: {n} → {entry["id"]}', [f'{root()}nudimuttu'])
    publish()
    done(f'Link changed on Nudimuttu {n}', n)


def move():
    """Reorder: ORDER = the new order of positions, like 3,1,2 (or move one: WHICH + POSITION)."""
    n = check_number(env('NUMBER'))
    firebase()

    def apply():
        data = load()
        links = data['items'].get(n, [])
        if len(links) < 2:
            raise Fail(f'Nudimuttu {n} has {len(links)} link(s); nothing to reorder.')
        order = env('ORDER')
        if order:
            nums = [x for x in re.split(r'[\s,]+', order) if x]
            if sorted(nums, key=lambda x: int(x) if x.isdigit() else 0) != [str(i) for i in range(1, len(links) + 1)]:
                raise Fail(f'Order "{order}" must list each position 1 to {len(links)} once, like '
                           + ','.join(str(i) for i in range(len(links), 0, -1)) + '.')
            data['items'][n] = [links[int(x) - 1] for x in nums]
        else:
            i = which(links, env('WHICH'))
            pos = env('POSITION')
            if not re.fullmatch(r'\d{1,2}', pos) or not 1 <= int(pos) <= len(links):
                raise Fail(f'New position "{pos}" must be from 1 to {len(links)}.')
            links.insert(int(pos) - 1, links.pop(i))
        save(data)
        return n

    save_with_retry(apply, f'Nudimuttu reorder: {n}', [f'{root()}nudimuttu'])
    publish()
    done(f'Links reordered on Nudimuttu {n}', n)


def remove():
    n = check_number(env('NUMBER'))
    everything = env('ALL').lower() in ('true', 'yes', '1', 'on')
    firebase()
    removed = []

    def apply():
        data = load()
        links = data['items'].get(n, [])
        if not links:
            raise Fail(f'Nudimuttu {n} has no links.')
        removed.clear()
        if everything:
            removed.extend(links)
            data['items'][n] = []
        else:
            removed.append(links.pop(which(links, env('WHICH'))))
        save(data)
        return n

    save_with_retry(apply, lambda _: f'Nudimuttu remove: {n} ' + ('all' if everything else removed[0]['id']),
                    [f'{root()}nudimuttu'])
    publish()
    done(f'{len(removed)} link(s) removed from Nudimuttu {n}', n)


def parse_bulk(text):
    """[(line number, text, nudimuttu, link)] or Fail naming the first bad line."""
    lines = [l.strip() for l in re.split(r'[\n;]+', text or '')]
    out = []
    for i, line in enumerate(lines, 1):
        if not line:
            continue
        m = re.fullmatch(r'(\d{1,3})\s*[,:\t ]\s*(\S+)', line)
        if not m:
            raise Fail(f'Line {i} "{line}" is not like: 29, https://youtu.be/…  – nothing was saved.')
        try:
            n = check_number(m.group(1))
            youtube.parse(m.group(2))
        except Fail as e:
            raise Fail(f'Line {i} "{line}": {e} – nothing was saved.')
        out.append((i, line, n, m.group(2)))
    if not out:
        raise Fail('No lines to add.')
    return out


def bulk():
    rows = parse_bulk(os.environ.get('LINES', ''))
    entries = []
    seen = set()
    skipped = []
    for i, line, n, link in rows:
        vid, _ = youtube.parse(link)
        if (n, vid) in seen:
            skipped.append(f'line {i} (repeated)')
            continue
        seen.add((n, vid))
        try:
            entries.append((i, line, n, link_entry(link)))
        except Fail as e:
            raise Fail(f'Line {i} "{line}": {e} – nothing was saved.')
    firebase()
    added = []

    def apply():
        data = load()
        added.clear()
        for i, line, n, e in entries:
            links = data['items'].setdefault(n, [])
            if any(l['id'] == e['id'] for l in links):
                continue  # already there: duplicates are dropped
            if len(links) >= MAX_LINKS:
                raise Fail(f'Line {i} "{line}": Nudimuttu {n} would have more than {MAX_LINKS} links – nothing was saved.')
            links.append(e)
            added.append((n, e))
        if not added:
            raise Fail('Every link is already there; nothing to add.')
        save(data)
        return len(added)

    save_with_retry(apply, lambda k: f'Nudimuttu bulk: {k} links', [f'{root()}nudimuttu'])
    publish()
    notify(added)
    say(f'**{len(added)} link(s) added**' + (f'; skipped {", ".join(skipped)}' if skipped else ''))
    for n, e in added:
        say(f'- Nudimuttu {n}: [{e.get("title") or e["id"]}](https://youtu.be/{e["id"]})')
    finish_ok(f'{len(added)} links added', added=len(added))


def check_all():
    """Weekly: titles refreshed; videos that became private or were removed are taken out
    (kept under "unavailable", not erased) so the app never shows a broken link."""
    results = {}
    data = load()
    for n, links in data['items'].items():
        for l in links:
            try:
                results[l['id']] = youtube.check(l['id'])[0]
            except Fail as e:
                if 'could not be reached' in str(e):
                    continue
                results[l['id']] = None
    gone = []

    def apply():
        data = load()
        gone.clear()
        changed = False
        for n, links in data['items'].items():
            keep = []
            for l in links:
                t = results.get(l['id'], l.get('title'))
                if t is None:
                    gone.append((n, l))
                    data.setdefault('unavailable', []).append({**l, 'number': int(n), 'removed': now().strftime('%Y-%m-%d')})
                else:
                    if t and t != l.get('title'):
                        l['title'] = t
                        changed = True
                    keep.append(l)
            data['items'][n] = keep
        if gone or changed:
            save(data)
        return len(gone)

    save_with_retry(apply, lambda k: f'Nudimuttu check: {k} unavailable', [f'{root()}nudimuttu'])
    firebase()
    publish()
    for n, l in gone:
        say(f'- Nudimuttu {n}: {l.get("title") or l["id"]} is no longer public – taken out')
    finish_ok(f'Checked {len(results)} videos; {len(gone)} no longer public')


def sync():
    firebase()
    publish()
    finish_ok('App copy rewritten')


if __name__ == '__main__':
    actions = {'add': add, 'edit': edit, 'move': move, 'remove': remove, 'bulk': bulk,
               'check': check_all, 'sync': sync}
    if len(sys.argv) < 2 or sys.argv[1] not in actions:
        sys.exit('Usage: nudimuttu.py ' + '|'.join(actions))
    run(actions[sys.argv[1]])
