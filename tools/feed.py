"""Writes the app's feed: ONE Firestore document (feed/main) holding everything the 🔔 list shows —
field "announcements" (written by the announcement actions) and field "photos" (written by the
photo action). The app listens to this one document, so it updates
within seconds and each phone costs one read per change. Run after announcements.json or
index.json changes."""
import datetime
import json
import os
import sys

IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
DAY = 86400 * 1000
PHOTO_DAYS = 30  # a new-photos note stays this long


def ms(d):
    return int(d.timestamp() * 1000)


def day_start(ymd):
    try:
        return datetime.datetime.strptime(ymd, '%Y-%m-%d').replace(tzinfo=IST)
    except (ValueError, TypeError):
        return None


def announcement_items(now):
    try:
        data = json.load(open('announcements.json', encoding='utf-8'))
    except Exception:
        return []
    out = []
    for a in data.get('announcements', []):
        aid = a.get('id', '')
        try:
            sent = datetime.datetime.strptime(aid, '%Y%m%d-%H%M%S').replace(tzinfo=IST)
        except ValueError:
            sent = (day_start(a.get('sent')) or now) + datetime.timedelta(hours=12)
        days = a.get('days') if isinstance(a.get('days'), int) else 0
        if days > 0:
            until = sent + datetime.timedelta(days=days)
        else:
            base = day_start(a.get('date')) or day_start(a.get('sent')) or sent
            until = base + datetime.timedelta(days=31)
        if until < now:
            continue
        item = {'kind': 'announcement', 'id': aid, 'title': a.get('title', ''),
                'message': a.get('message', ''), 'date': a.get('date', ''),
                'image': a.get('image', ''), 'time': ms(sent), 'until': ms(until)}
        if days > 0:
            item['days'] = days
        out.append(item)
    return out


def photo_items(now):
    try:
        index = json.load(open('index.json', encoding='utf-8'))
    except Exception:
        return []
    groups = {}
    for fest, photos in index.get('festivals', {}).items():
        for p in photos:
            day = day_start(p.get('added'))
            if day is None or day < now - datetime.timedelta(days=PHOTO_DAYS):
                continue
            at = p.get('at')
            g = groups.setdefault((fest, p['added']), {'count': 0, 'at': 0, 'noon': ms(day + datetime.timedelta(hours=12))})
            g['count'] += 1
            if isinstance(at, (int, float)) and at > 0:
                g['at'] = max(g['at'], int(at * 1000))
    # The real upload time when known; otherwise noon of that day.
    return [{'kind': 'photos', 'id': f'{fest}:{d}', 'festival': fest, 'day': d, 'count': g['count'],
             'time': g['at'] or g['noon'], 'until': ms(day_start(d) + datetime.timedelta(days=PHOTO_DAYS + 1))}
            for (fest, d), g in groups.items()]


def build(now=None):
    """Both parts, newest first (for --print and tests)."""
    now = now or datetime.datetime.now(IST)
    items = announcement_items(now) + photo_items(now)
    items.sort(key=lambda i: i['time'], reverse=True)
    return items


PARTS = {'announcements': announcement_items, 'photos': photo_items}


def value(v):
    if isinstance(v, bool):
        return {'booleanValue': v}
    if isinstance(v, int):
        return {'integerValue': str(v)}
    if isinstance(v, dict):
        return {'mapValue': {'fields': {k: value(x) for k, x in v.items()}}}
    if isinstance(v, list):
        return {'arrayValue': {'values': [value(x) for x in v]}}
    return {'stringValue': '' if v is None else str(v)}


def publish(session=None, part='announcements'):
    """Writes ONE part of feed/main ('announcements' or 'photos'), leaving the other part as it is,
    so the photo and announcement actions can never overwrite each other's items even when they
    run at the same time. Never raises: a failure is printed and the caller carries on."""
    try:
        now = datetime.datetime.now(IST)
        items = PARTS[part](now)
        items.sort(key=lambda i: i['time'], reverse=True)
        if session is None:
            key = os.environ.get('FIREBASE_SERVICE_ACCOUNT', '').strip()
            if not key:
                print('No Firebase key set: feed not updated.')
                return False
            import requests
            from google.oauth2 import service_account
            from google.auth.transport.requests import Request
            info = json.loads(key)
            creds = service_account.Credentials.from_service_account_info(
                info, scopes=['https://www.googleapis.com/auth/datastore'])
            creds.refresh(Request())
            s = requests.Session()
            s.headers.update({'Authorization': f'Bearer {creds.token}', 'Content-Type': 'application/json'})
            session = (info['project_id'], s)
        pid, s = session
        url = f'https://firestore.googleapis.com/v1/projects/{pid}/databases/(default)/documents/feed/main'
        body = {'fields': {part: value(items), 'updated': value(ms(now))}}
        # updateMask: only this part (and "updated") change; "items" from the first version goes.
        params = [('updateMask.fieldPaths', part), ('updateMask.fieldPaths', 'updated'),
                  ('updateMask.fieldPaths', 'items')]
        r = s.patch(url, params=params, json=body, timeout=30)
        r.raise_for_status()
        print(f'Feed updated: {len(items)} {part}.')
        return True
    except Exception as e:
        print('Feed could not be updated:', e)
        return False


if __name__ == '__main__':
    if '--print' in sys.argv:
        print(json.dumps(build(), ensure_ascii=False, indent=1))
    else:
        publish(part='photos' if '--photos' in sys.argv else 'announcements')
