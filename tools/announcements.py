"""Announcements: create, list, edit and archive by ID.

Each announcement is one file, announcements/items/<ID>.json (ID = when it was sent, India time,
like 20261209-133000). Removing moves the file to announcements/archive/ – nothing is erased.
announcements/state.json holds a version number that goes up with every change.

Every change: checks → save in GitHub (commit names the action, the ID and who did it) →
rewrite the app's feed (Firestore feed/main, "announcements" part) → only then the notification,
if asked for: NOTIFY (Send: on unless "false"; Edit: off unless "true", "Notify again"). With TARGET=test everything goes to test/… and feed/test,
which only the test copy of the app reads.

Usage: python tools/announcements.py create|edit|archive|list|sync|migrate
"""
import datetime
import json
import os
import re
import shutil
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (IST, REPO, Fail, actor, finish_ok, firebase, ms, now, read_json, root, run,
                    save_with_retry, say, target, write_json, write_versioned, clean_text)

TITLE_MAX = 120
MESSAGE_MAX = 5000
PHOTO_DIR = 'announcements'          # photos are uploaded here (shared by live and test)
PHOTO_EXTS = ('.jpg', '.jpeg', '.png', '.webp')
FEED_MAX_BYTES = 900_000              # a Firestore document holds at most 1 MiB
OPEN = 'com.gokakyaragallmathofficial.OPEN_NOTIFICATION'  # tap opens the 🔔 list
ID_RE = re.compile(r'^\d{8}-\d{6}$')


def folder(kind):
    return f'{root()}announcements/{kind}'


def state_path():
    return f'{root()}announcements/state.json'


# ---------- rules (also used by the tests) ----------

def sent_at(a):
    try:
        return datetime.datetime.strptime(a.get('id', ''), '%Y%m%d-%H%M%S').replace(tzinfo=IST)
    except ValueError:
        return None


def day_start(ymd):
    try:
        return datetime.datetime.strptime(ymd or '', '%Y-%m-%d').replace(tzinfo=IST)
    except ValueError:
        return None


KEEP_AFTER_DEFAULT = 1      # an event stays this many days after its last day
NOTICE_DAYS_DEFAULT = 14    # a notice with no "Show until" date
KINDS = ('event', 'notice')


def publish_time(a):
    try:
        return datetime.datetime.fromisoformat(a['publish_at']) if a.get('publish_at') else None
    except ValueError:
        return None


def waiting(a, at=None):
    """Scheduled for later and not shown yet."""
    t = publish_time(a)
    return bool(t and t > (at or now()))


def kind(a):
    """📅 event or 📢 notice. Old posts (no "type"): an event date makes it an event."""
    t = a.get('type')
    if t in KINDS:
        return t
    return 'event' if day_start(a.get('date')) else 'notice'


def day_end(ymd):
    d = day_start(ymd)
    return d + datetime.timedelta(days=1) - datetime.timedelta(seconds=1) if d else None


def keep_after(a):
    k = a.get('keep_after')
    return k if isinstance(k, int) and 0 <= k <= 7 else KEEP_AFTER_DEFAULT


def until(a):
    """When it leaves the app (one rule; the app, the website and the notifications all follow it).
    End now → that moment. Event → end of its last day + "keep after" days (default 1); never before
    its day. Notice → end of its "Show until" day; else "Show for (days)" after sending (old posts);
    else 2 weeks after sending (old posts without a type: one month, as before)."""
    if a.get('ended'):
        try:
            return datetime.datetime.fromisoformat(a['ended'])
        except ValueError:
            pass
    days = a.get('days')
    sent = publish_time(a) or sent_at(a) or day_start(a.get('sent')) or now()  # a scheduled post counts from when it appears
    legacy = sent + datetime.timedelta(days=days) if isinstance(days, int) and days > 0 else None
    if kind(a) == 'event' and day_start(a.get('date')):
        last = a.get('end_date') if (a.get('end_date') or '') > a['date'] and day_start(a.get('end_date')) else a['date']
        end = day_end(last) + datetime.timedelta(days=keep_after(a))
        return max(end, legacy) if legacy else end
    if day_end(a.get('show_until')):
        return day_end(a['show_until'])
    if legacy:
        return legacy
    if a.get('type') == 'notice':
        return sent + datetime.timedelta(days=NOTICE_DAYS_DEFAULT)
    return (day_start(a.get('sent')) or sent) + datetime.timedelta(days=31)


def check_title(title):
    title = (title or '').strip()
    if not title:
        raise Fail('A title is needed.')
    if '\n' in title:
        raise Fail('The title must be one line.')
    if len(title) > TITLE_MAX:
        raise Fail(f'The title is {len(title)} letters long; at most {TITLE_MAX} are allowed.')
    return title


def check_message(message, required=True):
    # "//" starts a new paragraph (but not the // inside a link like https://…)
    message = clean_text(re.sub(r'(?<![:/])[ \t]*//(?!/)[ \t]*', '\n', message or ''))
    if required and not message:
        raise Fail('A message is needed.')
    if len(message) > MESSAGE_MAX:
        raise Fail(f'The message is {len(message)} letters long; at most {MESSAGE_MAX} are allowed.')
    return message


def check_date(text, today=None):
    text = (text or '').strip()
    if not text:
        return ''
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', text):
        raise Fail(f'Event date "{text}" is not like 2027-02-18 (year-month-day).')
    try:
        d = datetime.date.fromisoformat(text)
    except ValueError:
        raise Fail(f'Event date "{text}" is not a real date.')
    today = today or now().date()
    if d < today:
        raise Fail(f'Event date {text} has already passed.')
    if d > today + datetime.timedelta(days=3 * 366):
        raise Fail(f'Event date {text} is more than 3 years away; please check the year.')
    return text


def check_days(text):
    text = str(text or '').strip()
    if not text:
        return 0
    if not re.fullmatch(r'\d{1,3}', text) or not 1 <= int(text) <= 365:
        raise Fail(f'Show for (days) "{text}" must be a whole number from 1 to 365.')
    return int(text)


def check_photo(name, photo_dir=PHOTO_DIR):
    name = (name or '').strip()
    if not name:
        return ''
    if '/' in name or '\\' in name or name.startswith('.'):
        raise Fail(f'Photo "{name}": type only the file name, like Invitation.jpeg.')
    if not name.lower().endswith(PHOTO_EXTS):
        raise Fail(f'Photo "{name}" must be a .jpg, .jpeg, .png or .webp file.')
    if not os.path.isfile(os.path.join(photo_dir, name)):
        have = sorted(f for f in os.listdir(photo_dir) if f.lower().endswith(PHOTO_EXTS)) if os.path.isdir(photo_dir) else []
        hint = f' Files there: {", ".join(have)}.' if have else ''
        raise Fail(f'Photo "{name}" is not in the announcements folder (names must match exactly, '
                   f'including capitals).{hint}')
    return name


def clock12(hhmm):
    h, m = (int(x) for x in hhmm.split(':'))
    return f'{h % 12 or 12}:{m:02d} {"AM" if h < 12 else "PM"}'


def check_hhmm(text):
    text = (text or '').strip()
    if not text:
        return ''
    if not re.fullmatch(r'([01]\d|2[0-3]):[0-5]\d', text):
        raise Fail(f'Time "{text}" is not like 07:30 or 18:00.')
    return text


def check_extra(text):
    """The dashboard's extra details, one JSON box: type, end_date, keep_after, event_time, place,
    show_until, end_now, extend_days. Blank = nothing extra."""
    text = (text or '').strip()
    if not text:
        return {}
    try:
        x = json.loads(text)
    except ValueError:
        raise Fail('The extra details are not readable (JSON).')
    if not isinstance(x, dict):
        raise Fail('The extra details are not readable (JSON).')
    out = {}
    if 'type' in x:
        if x['type'] not in KINDS:
            raise Fail('Kind must be event or notice.')
        out['type'] = x['type']
    for k in ('end_date', 'show_until'):
        if k in x:
            v = (x[k] or '').strip()
            if v:
                label = 'Last day' if k == 'end_date' else 'Show until'
                if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', v) or not day_start(v):
                    raise Fail(f'{label} "{v}" is not like 2027-02-18 (year-month-day).')
                if v < now().strftime('%Y-%m-%d'):
                    raise Fail(f'{label} {v} has already passed.')
            out[k] = v
    if 'keep_after' in x:
        k = x['keep_after']
        if isinstance(k, str) and k.strip().isdigit():
            k = int(k)
        if not isinstance(k, int) or not 0 <= k <= 7:
            raise Fail('"Keep after the event" must be 0 to 7 days.')
        out['keep_after'] = k
    if 'event_time' in x:
        out['event_time'] = check_hhmm(x['event_time'])
    if 'place' in x:
        v = clean_text(str(x['place'] or '')).replace('\n', ' ')
        if len(v) > 120:
            raise Fail('The place is too long (at most 120 letters).')
        out['place'] = v
    if x.get('end_now'):
        out['end_now'] = True
    if x.get('renotify'):
        out['renotify'] = True
    if x.get('publish_now'):
        out['publish_now'] = True
    if 'publish_at' in x:
        v = (x['publish_at'] or '').strip()
        if v:
            try:
                t = datetime.datetime.fromisoformat(v)
            except ValueError:
                raise Fail(f'"Post at" {v} is not a date and time.')
            t = (t.replace(tzinfo=IST) if t.tzinfo is None else t.astimezone(IST)).replace(second=0, microsecond=0)
            if t <= now():
                raise Fail('"Post at" has already passed; choose a later time or post now.')
            if t > now() + datetime.timedelta(days=60):
                raise Fail('"Post at" is more than 60 days away.')
            v = t.isoformat()
        out['publish_at'] = v
    if 'extend_days' in x:
        if not isinstance(x['extend_days'], int) or not 1 <= x['extend_days'] <= 90:
            raise Fail('Extend must be 1 to 90 days.')
        out['extend_days'] = x['extend_days']
    return out


def apply_kind(a):
    """Keeps each kind's own fields only, and checks them."""
    if kind(a) == 'event':
        if not a.get('date'):
            raise Fail('An event needs its event date.')
        if a.get('end_date') and a['end_date'] < a['date']:
            raise Fail('The last day is before the event date.')
        a.pop('show_until', None)
    else:
        for k in ('date', 'end_date', 'keep_after', 'event_time', 'place', 'attend', 'show_count'):
            a.pop(k, None)
        a['date'] = ''
    for k in ('end_date', 'event_time', 'place', 'show_until'):
        if k in a and not a[k]:
            a.pop(k)
    return a


def check_id(text):
    text = (text or '').strip()
    if not ID_RE.fullmatch(text):
        raise Fail(f'ID "{text}" is not like 20261209-133000.')
    return text


def feed_item(a):
    sent = publish_time(a) or sent_at(a) or (day_start(a.get('sent')) or now()) + datetime.timedelta(hours=12)
    item = {'kind': 'announcement', 'id': a['id'], 'title': a.get('title', ''),
            'message': a.get('message', ''), 'date': a.get('date', ''),
            'image': a.get('image', ''), 'time': ms(sent), 'until': ms(until(a))}
    if isinstance(a.get('days'), int) and a['days'] > 0:
        item['days'] = a['days']
    item['type'] = kind(a)
    if item['type'] == 'event':
        if a.get('end_date') and a.get('end_date') > a.get('date', ''):
            item['endDate'] = a['end_date']
        item['keepAfter'] = keep_after(a)
        if a.get('event_time'):
            item['eventTime'] = clock12(a['event_time'])  # text like "6:00 PM"; "time" stays the sent time (ms)
        if a.get('place'):
            item['place'] = a['place']
    if a.get('attend') and a.get('date'):
        item['attend'] = True  # v9.23: the app shows "Will you come?" until the event date
        if a.get('show_count'):
            # The admin chose to show the total in the app: people who said "coming" (from the last count).
            c = (read_json(f'{root()}announcements/attend.json', {}) or {}).get('counts', {}).get(a['id'], {})
            item['showCount'] = True
            item['coming'] = int(c.get('people', 0) or 0)
    edited = a.get('edited')
    if edited:
        try:
            item['edited'] = ms(datetime.datetime.fromisoformat(edited))
        except ValueError:
            pass
    return item


# ---------- files ----------

def load(kind):
    out = []
    d = folder(kind)
    if not os.path.isdir(d):
        return out
    for f in sorted(os.listdir(d)):
        if f.endswith('.json'):
            a = read_json(os.path.join(d, f), None)
            if isinstance(a, dict) and a.get('id'):
                out.append(a)
    return out


def path_of(kind, aid):
    return f'{folder(kind)}/{aid}.json'


def bump():
    st = read_json(state_path(), {'seq': 0})
    st['seq'] = int(st.get('seq', 0)) + 1
    write_json(state_path(), st)
    return st['seq']


def seq():
    return int(read_json(state_path(), {'seq': 0}).get('seq', 0))


def live_feed(at=None):
    at = at or now()
    items = [feed_item(a) for a in load('items') if until(a) >= at and not waiting(a, at)]
    items.sort(key=lambda i: i['time'], reverse=True)
    return items


def refresh_published():
    """v9.21: the app loads pictures from the published repository; copy them there first
    (only when that repository is set up; never stops the announcement)."""
    if not os.environ.get('PUBLISH_TOKEN', '').strip() or not os.path.isdir(f'{root()}content'):
        return
    try:
        import content
        content.publish()
    except Exception as e:
        print('Published copy not refreshed:', e)


def publish_feed():
    """Rewrites the app's feed from the newest saved announcements."""
    refresh_published()
    items = live_feed()
    size = len(json.dumps(items, ensure_ascii=False).encode('utf-8'))
    if size > FEED_MAX_BYTES:
        raise Fail(f'Saved, but the live announcements are too long together ({size // 1000} kB) for '
                   'the app; please shorten or remove some.')
    doc = 'feed/test' if target() == 'test' else 'feed/main'
    write_versioned(doc, {'announcements': items}, 'announcementsSeq', seq())
    return items


# ---------- notifications ----------

def short(text, limit=1500):
    b = text.encode('utf-8')
    if len(b) <= limit:
        return text
    return b[:limit].decode('utf-8', 'ignore').rstrip() + '…'


def topic():
    return 'test' if target() == 'test' else 'all'


def send(msg):
    pid, s = firebase()
    r = s.post(f'https://fcm.googleapis.com/v1/projects/{pid}/messages:send', json={'message': msg}, timeout=30)
    print('Notification:', r.status_code, r.text[:300])
    return r.status_code == 200


EDITED_PREFIX = '✏️ ಪರಿಷ್ಕರಿಸಲಾಗಿದೆ: '
NEW_EVENT_PREFIX = '📅 ಹೊಸ ಕಾರ್ಯಕ್ರಮ: '
NOTICE_PREFIX = '📢 '


# Data-only pushes let the app obey its switches (Events / Notices) even when it is closed (9.32+).
# Older apps only show pushes that carry a "notification" block, so live keeps that until 9.32 is out.
DATA_ONLY_TARGETS = ('test',)


def photo_url(name):
    import urllib.parse
    return f'https://raw.githubusercontent.com/{REPO}/main/{PHOTO_DIR}/{urllib.parse.quote(name)}' if name else ''


def build_push(a, edited=False, at=None):
    left = int((until(a) - (at or now())).total_seconds())
    prefix = EDITED_PREFIX if edited else (NEW_EVENT_PREFIX if kind(a) == 'event' else NOTICE_PREFIX)
    title, body = short(prefix + a['title'], 300), short(a['message'])
    data = {'type': 'announcement', 'announcement': a['id'], 'date': a.get('date', ''),
            'image': a.get('image', ''), 'kind': kind(a), 'until': str(ms(until(a))),
            'days': str(a['days']) if isinstance(a.get('days'), int) and a['days'] > 0 else ''}
    android = {'priority': 'high', 'ttl': f'{max(60, min(left, 2419200))}s'}
    msg = {'topic': topic(), 'data': data, 'android': android}
    if target() in DATA_ONLY_TARGETS:
        data.update({'title': title, 'body': body, 'image': photo_url(a.get('image', '')),
                     'edited': 'true' if edited else ''})
    else:
        notification = {'title': title, 'body': body}
        if a.get('image'):
            notification['image'] = photo_url(a['image'])
        msg['notification'] = notification
        # 9.31+ has an "events" channel; older apps fall back to their default channel.
        android['notification'] = {'channel_id': 'events' if kind(a) == 'event' else 'announcements',
                                   'tag': a['id'], 'click_action': OPEN}
    return msg


def notify_new(a, edited=False):
    if not send(build_push(a, edited)):
        raise Fail('Saved and shown in the app, but the notification could not be sent.')


def notify_choice(default):
    """The form's notify checkbox; blank means the form's default."""
    v = env('NOTIFY').strip().lower()
    if not v:
        return default
    return v in ('true', 'yes', '1', 'on')


def nudge(kind, aid):
    """A silent message: phones fetch the feed now (re-plan reminders, clear a removed one). Nothing is shown."""
    try:
        send({'topic': topic(), 'data': {'type': kind, 'announcement': aid},
              'android': {'priority': 'high', 'ttl': '86400s'}})
    except Exception as e:  # the 8 am check catches up anyway
        print('Silent update not sent:', e)


# ---------- actions ----------

def env(name):
    return os.environ.get(name, '')


def truthy(name):
    return env(name).strip().lower() in ('true', 'yes', '1', 'on')


def create():
    title = check_title(env('TITLE'))
    message = check_message(env('MESSAGE'))
    date = check_date(env('EVENT_DATE'))
    days = check_days(env('SHOW_DAYS'))
    photo = check_photo(env('PHOTO'))
    extra = check_extra(env('EXTRA'))
    for k in ('end_now', 'extend_days', 'renotify', 'publish_now'):
        extra.pop(k, None)
    later = extra.get('publish_at')
    if extra.get('type') == 'event' and not date:
        raise Fail('An event needs its event date.')
    attend = truthy('ATTEND')
    if attend and not date:
        raise Fail('The "🙋 I\'ll attend" button needs an event date (it closes after that day).')
    show_count = truthy('SHOW_COUNT') and attend
    notify = notify_choice(True)
    firebase()  # the key must work before anything is saved
    t = now()
    created = {}

    def apply():
        aid = now().strftime('%Y%m%d-%H%M%S')
        while os.path.exists(path_of('items', aid)) or os.path.exists(path_of('archive', aid)):
            t2 = datetime.datetime.strptime(aid, '%Y%m%d-%H%M%S') + datetime.timedelta(seconds=1)
            aid = t2.strftime('%Y%m%d-%H%M%S')
        a = {'id': aid, 'title': title, 'message': message, 'date': date, 'image': photo,
             'sent': aid[:4] + '-' + aid[4:6] + '-' + aid[6:8], 'sent_by': actor()}
        if days:
            a['days'] = days
        if attend:
            a['attend'] = True
        if show_count:
            a['show_count'] = True
        a.update({k: v for k, v in extra.items() if v != ''})
        if later:
            a['notify_later'] = notify  # the notification goes out when it appears
        if extra.get('type'):
            a.pop('days', None)  # the new forms end by dates, not by "Show for (days)"
        apply_kind(a)
        write_json(path_of('items', aid), a)
        bump()
        created.clear()
        created.update(a)
        return aid

    aid, sha = save_with_retry(apply, lambda aid: f'Announcement create: {aid}' + ('' if notify else ' (no notification)'),
                               [f'{root()}announcements'])
    publish_feed()
    if notify and not later:
        notify_new(created)
    say(f'**ID:** `{aid}`')
    say(f'**Title:** {title}')
    if later:
        say(f'**Scheduled:** appears {publish_time(created).strftime("%d %b %Y, %I:%M %p")}'
            + (' with its notification' if notify else ' (no notification)'))
    say(f'**Kind:** {"📅 Event" if kind(created) == "event" else "📢 Notice"}')
    say(f'**Shown until:** {until(created).strftime("%d %b %Y, %I:%M %p")}')
    if date:
        say(f'**Event date:** {date} (reminders a week and a day before, 8 am)')
    say(f'**Target:** {target()}')
    if not later:
        say('**Notification:** ' + ('sent' if notify else 'not sent (saved silently; it is in the app)'))
    finish_ok(f'Announcement scheduled: {aid}' if later else f'Announcement sent: {aid}' if notify
              else f'Announcement saved without notification: {aid}', id=aid)


def edit():
    aid = check_id(env('ID'))
    title = check_title(env('TITLE')) if env('TITLE').strip() else None
    message = check_message(env('MESSAGE')) if env('MESSAGE').strip() else None
    date = check_date(env('EVENT_DATE')) if env('EVENT_DATE').strip() else None
    days = check_days(env('SHOW_DAYS')) if env('SHOW_DAYS').strip() else None
    photo = check_photo(env('PHOTO')) if env('PHOTO').strip() else None
    clear_date, clear_photo = truthy('CLEAR_EVENT_DATE'), truthy('CLEAR_PHOTO')
    extra = check_extra(env('EXTRA'))
    attend = env('ATTEND').strip().lower()  # '' / keep = keep, on, off
    if attend not in ('', 'keep', 'on', 'off'):
        raise Fail('"I\'ll attend" must be keep, on or off.')
    show_count = env('SHOW_COUNT').strip().lower()
    if show_count not in ('', 'keep', 'on', 'off'):
        raise Fail('"Show number of people" must be keep, on or off.')
    if clear_date and date:
        raise Fail('Choose either a new event date or "Clear event date", not both.')
    if clear_photo and photo:
        raise Fail('Choose either a new photo or "Clear photo", not both.')
    notify = notify_choice(False)
    firebase()
    changes = []
    old_date = {}
    due_now = {}

    def apply():
        p = path_of('items', aid)
        if not os.path.exists(p):
            if os.path.exists(path_of('archive', aid)):
                raise Fail(f'Announcement {aid} was removed (archived); it cannot be edited.')
            raise Fail(f'No announcement has the ID {aid}. Use "List announcements" to see the IDs.')
        a = read_json(p, None)
        old_date['date'] = a.get('date', '')
        if extra.get('end_now') and notify:
            raise Fail('"End now" and "Notify again" together make no sense; untick one.')
        changes.clear()
        if title is not None and title != a.get('title'):
            a['title'] = title; changes.append('title')
        if message is not None and message != a.get('message'):
            a['message'] = message; changes.append('message')
        if date is not None and date != a.get('date'):
            a['date'] = date; changes.append(f'event date → {date}')
        if clear_date and a.get('date'):
            a['date'] = ''; changes.append('event date cleared')
        if days is not None and days != a.get('days'):
            a['days'] = days; changes.append(f'show for {days} days')
        if photo is not None and photo != a.get('image'):
            a['image'] = photo; changes.append(f'photo → {photo}')
        if clear_photo and a.get('image'):
            a['image'] = ''; changes.append('photo cleared')
        if attend == 'on' and not a.get('attend'):
            a['attend'] = True; changes.append('🙋 I\'ll attend button on')
        if attend == 'off' and a.get('attend'):
            a.pop('attend'); changes.append('🙋 I\'ll attend button off')
        if show_count == 'on' and not a.get('show_count'):
            a['show_count'] = True; changes.append('number of people shown in the app')
        if show_count == 'off' and a.get('show_count'):
            a.pop('show_count'); changes.append('number of people hidden in the app')
        if extra.get('type') and extra['type'] != kind(a):
            a['type'] = extra['type']; changes.append('kind → ' + ('📅 event' if extra['type'] == 'event' else '📢 notice'))
            a.pop('days', None)
        elif extra.get('type') and not a.get('type'):
            a['type'] = extra['type']
        names = {'end_date': 'last day', 'keep_after': 'keep after the event', 'event_time': 'time',
                 'place': 'place', 'show_until': 'show until'}
        for k, label in names.items():
            if k in extra and extra[k] != a.get(k, '' if k != 'keep_after' else None):
                if extra[k] in ('', None):
                    a.pop(k, None)
                else:
                    a[k] = extra[k]
                changes.append(f'{label} → {extra[k]}' if extra[k] not in ('', None) else f'{label} cleared')
                if k in ('end_date', 'keep_after', 'show_until'):
                    a.pop('ended', None)
        if extra.get('extend_days'):
            if kind(a) != 'notice':
                raise Fail('"Extend" is for notices; for an event change its dates or "keep after".')
            base = max(until(a), now())
            a.pop('ended', None); a.pop('days', None)
            a['show_until'] = (base + datetime.timedelta(days=extra['extend_days'])).strftime('%Y-%m-%d')
            changes.append(f'extended to {a["show_until"]}')
        if date is not None or clear_date:
            a.pop('ended', None)
        if extra.get('end_now'):
            a['ended'] = now().isoformat(timespec='seconds')
            changes.append('ended now')
        if 'publish_at' in extra and waiting(a):
            if extra['publish_at']:
                a['publish_at'] = extra['publish_at']; changes.append(f'post at → {extra["publish_at"][:16]}')
        if extra.get('publish_now') and waiting(a):
            a['publish_at'] = now().isoformat(timespec='seconds'); changes.append('posted now')
            due_now['notify'] = a.get('notify_later', False)
            a['announced'] = True
        if kind(a) == 'event' and not a.get('date'):
            raise Fail('An event needs its event date. Set one, or change the kind to 📢 Notice.')
        apply_kind(a)
        if not a.get('attend'):
            a.pop('show_count', None)
        if a.get('attend') and not a.get('date'):
            raise Fail('The "🙋 I\'ll attend" button needs an event date. Set a date or turn the button off.')
        if not changes and not (notify and extra.get('renotify')):
            raise Fail('Nothing to change: every field was blank or the same as now.')
        if notify and waiting(a):
            raise Fail('This post is scheduled; it is notified when it appears. Untick "Notify again".')
        if not changes:
            changes.append('notified again')
        if notify and until(a) < now():
            raise Fail('This announcement has already ended, so "Notify again" cannot send it. '
                       'Extend it or change its dates to bring it back, or untick "Notify again".')
        a['edited'] = now().isoformat(timespec='seconds')
        a['edited_by'] = actor()
        write_json(p, a)
        bump()
        return a

    a, sha = save_with_retry(apply, f'Announcement edit: {aid}' + (' (notified again)' if notify else ''),
                             [f'{root()}announcements'])
    publish_feed()
    if old_date.get('date', '') != a.get('date', '') or extra.get('end_now'):
        nudge('removed' if extra.get('end_now') else 'changed', aid)  # phones re-plan the event reminders now
    if notify:
        notify_new(a, edited=not extra.get('renotify') or len(changes) > 1)
    if due_now.get('notify'):
        notify_new(a)
    say(f'**ID:** `{aid}`')
    say('**Changed:** ' + ', '.join(changes))
    end = until(a)
    say(f'**Shown until:** {end.strftime("%d %b %Y, %I:%M %p")}' + (' (already ended)' if end < now() else ''))
    say('**Notification:** ' + ('sent again with the changes' if notify else 'none (saved silently)'))
    finish_ok(f'Announcement edited: {aid}', id=aid)


def archive():
    aid = check_id(env('ID'))
    firebase()

    def apply():
        src = path_of('items', aid)
        if not os.path.exists(src):
            if os.path.exists(path_of('archive', aid)):
                raise Fail(f'Announcement {aid} was already removed.')
            raise Fail(f'No announcement has the ID {aid}. Nothing was changed.')
        a = read_json(src, None)
        a['archived'] = now().isoformat(timespec='seconds')
        a['archived_by'] = actor()
        os.makedirs(folder('archive'), exist_ok=True)
        write_json(path_of('archive', aid), a)
        os.remove(src)
        bump()
        return a

    a, sha = save_with_retry(apply, f'Announcement archive: {aid}', [f'{root()}announcements'])
    publish_feed()
    nudge('removed', aid)  # phones drop it (and its notification and reminders) now
    say(f'**ID:** `{aid}` – {a.get("title", "")}')
    say(f'Moved to `{folder("archive")}/` (kept, not erased). It leaves the app within seconds.')
    finish_ok(f'Announcement removed: {aid}', id=aid)


def table(rows, with_end=True):
    out = ['| ID | Title | Sent | Event date | Ends |', '|---|---|---|---|---|']
    for a in rows:
        title = a.get('title', '').replace('|', '\\|')
        end = a.get('archived', '')[:10] if not with_end else until(a).strftime('%Y-%m-%d %H:%M')
        out.append(f'| `{a["id"]}` | {title} | {a.get("sent", "")} | {a.get("date", "") or "–"} | {end} |')
    return out


def listing():
    t = now()
    items = load('items')
    live = sorted([a for a in items if until(a) >= t], key=lambda a: a['id'], reverse=True)
    ended = sorted([a for a in items if until(a) < t], key=lambda a: a['id'], reverse=True)
    arch = sorted(load('archive'), key=lambda a: a['id'], reverse=True)
    say(f'### 🟢 Live ({len(live)})')
    for l in table(live): say(l)
    say(f'\n### ⏹ Ended ({len(ended)}) – extend it or change its dates to bring one back')
    for l in table(ended): say(l)
    say(f'\n### 🗄 Archived ({len(arch)})')
    for l in table(arch, with_end=False): say(l)
    finish_ok(f'{len(live)} live, {len(ended)} ended, {len(arch)} archived ({target()})')


def attend_counts():
    """Admin only: adds up the phones' answers (Firestore attend/<target>-<ID>/phones) into
    announcements/attend.json for the dashboard. The app shows only the number of people coming,
    and only for announcements where the admin ticked "Show number of people in the app"."""
    pid, s = firebase()
    base = f'https://firestore.googleapis.com/v1/projects/{pid}/databases/(default)/documents'
    out = {}
    for a in load('items'):
        if not a.get('attend'):
            continue
        c = {'yes': 0, 'maybe': 0, 'no': 0, 'people': 0, 'maybePeople': 0}
        token = ''
        while True:
            url = f'{base}/attend/{target()}-{a["id"]}/phones?pageSize=300' + (f'&pageToken={token}' if token else '')
            r = s.get(url, timeout=30)
            if r.status_code == 404:
                break
            if r.status_code != 200:
                raise Fail(f'Could not read the answers ({r.status_code}): {r.text[:200]}')
            body = r.json()
            for d in body.get('documents', []):
                f = d.get('fields', {})
                ans = f.get('a', {}).get('stringValue', '')
                try:
                    n = max(1, min(20, int(f.get('n', {}).get('integerValue', '1'))))
                except ValueError:
                    n = 1
                if ans in c:
                    c[ans] += 1
                    if ans == 'yes': c['people'] += n
                    if ans == 'maybe': c['maybePeople'] += n
            token = body.get('nextPageToken', '')
            if not token:
                break
        # Plates: everyone who said yes, plus half of the maybes, plus 10% spare.
        c['plates'] = int(round((c['people'] + c['maybePeople'] / 2) * 1.1))
        c['title'] = a.get('title', '')
        c['date'] = a.get('date', '')
        out[a['id']] = c
    data = {'updated': now().isoformat(timespec='seconds'), 'counts': out}

    def apply():
        write_json(f'{root()}announcements/attend.json', data)
        return len(out)

    n, sha = save_with_retry(apply, f'Attend counts: {len(out)} announcements', [f'{root()}announcements'])
    if any(a.get('attend') and a.get('show_count') for a in load('items')):
        publish_feed()  # the app's number of people comes with the feed
        say('The app now shows the new number of people where that is switched on.')
    for aid, c in out.items():
        say(f'- `{aid}` {c["title"]}: 🙋 {c["people"]} coming ({c["yes"]} phones) · {c["maybePeople"]} maybe · ~{c["plates"]} plates')
    finish_ok(f'Counts updated for {n} announcements')


def due():
    """Every 15 minutes: scheduled posts whose time has come appear in the app, with their notification."""
    t = now()
    ready = [a for a in load('items') if publish_time(a) and not waiting(a, t) and not a.get('announced')]
    if not ready:
        finish_ok(f'Nothing scheduled is due ({target()})')
        return
    firebase()
    ids = {a['id'] for a in ready}

    def apply():
        n = 0
        for a in load('items'):
            if a['id'] in ids and not a.get('announced'):
                a['announced'] = True
                write_json(path_of('items', a['id']), a)
                n += 1
        if n:
            bump()
        return n

    save_with_retry(apply, f'Scheduled posts appear: {", ".join(sorted(ids))}', [f'{root()}announcements'])
    publish_feed()
    for a in ready:
        if a.get('notify_later') and until(a) >= t:
            notify_new(a)
        say(f'- `{a["id"]}` {a.get("title", "")} is now in the app' + (' (notified)' if a.get('notify_later') else ''))
    finish_ok(f'{len(ready)} scheduled posts appeared ({target()})')


def sync():
    """Rewrites the feed from the saved files (repairs a feed that failed to update)."""
    items = publish_feed()
    finish_ok(f'Feed rewritten: {len(items)} live announcements ({target()})')


def migrate():
    """One time: announcements.json → one file per announcement, same IDs."""
    def apply():
        data = read_json('announcements.json', {'announcements': []})
        n = 0
        for a in data.get('announcements', []):
            if not ID_RE.fullmatch(a.get('id', '')):
                continue
            if os.path.exists(path_of('items', a['id'])) or os.path.exists(path_of('archive', a['id'])):
                continue
            a = dict(a)
            a.setdefault('sent_by', 'migrated')
            write_json(path_of('items', a['id']), a)
            n += 1
        if os.path.exists('announcements.json'):
            os.remove('announcements.json')
        if n:
            bump()
        return n

    n, sha = save_with_retry(apply, 'Announcements migrate: one file per ID',
                             ['announcements', 'announcements.json'])
    say(f'{n} announcements moved to announcements/items/.')
    if os.environ.get('FIREBASE_SERVICE_ACCOUNT'):
        publish_feed()
    finish_ok(f'Migrated {n} announcements')


if __name__ == '__main__':
    actions = {'create': create, 'edit': edit, 'archive': archive, 'list': listing,
               'sync': sync, 'migrate': migrate, 'attend': attend_counts, 'due': due}
    if len(sys.argv) < 2 or sys.argv[1] not in actions:
        sys.exit('Usage: announcements.py ' + '|'.join(actions))
    run(actions[sys.argv[1]])
