"""Adds (or removes) an announcement in announcements.json and sends the notification."""
import datetime
import json
import os
import re
import sys

IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
now = datetime.datetime.now(IST)
FILE = 'announcements.json'

data = {'announcements': []}
if os.path.exists(FILE):
    try:
        data = json.load(open(FILE, encoding='utf-8'))
    except Exception:
        pass
items = data.get('announcements', [])


def sent_at(a):
    try:
        return datetime.datetime.strptime(a.get('id', ''), '%Y%m%d-%H%M%S').replace(tzinfo=IST)
    except ValueError:
        return None


def until(a):
    days = a.get('days')
    if isinstance(days, int) and days > 0 and sent_at(a):
        return sent_at(a) + datetime.timedelta(days=days)
    base = a.get('date') or a.get('sent') or now.strftime('%Y-%m-%d')
    try:
        d = datetime.datetime.strptime(base, '%Y-%m-%d').replace(tzinfo=IST)
    except ValueError:
        d = now
    return d + datetime.timedelta(days=31)


# Drop the ones whose month is over.
items = [a for a in items if until(a) >= now]

title = os.environ.get('TITLE', '').strip()
action = os.environ.get('ACTION', 'add')

if action == 'remove':
    before = len(items)
    items = [a for a in items if a.get('title', '').strip() != title]
    print(f'Removed {before - len(items)} announcement(s) titled: {title}')
    data['announcements'] = items
    json.dump(data, open(FILE, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    sys.exit(0)

message = os.environ.get('MESSAGE', '').replace(' // ', '\n').replace('//', '\n').strip()
date = os.environ.get('EVENT_DATE', '').strip()
photo = os.environ.get('PHOTO', '').strip()
if date and not re.fullmatch(r'\d{4}-\d{2}-\d{2}', date):
    print(f'Event date "{date}" is not like 2027-02-18; saving without a date.')
    date = ''
if photo and not os.path.exists(os.path.join('announcements', photo)):
    print(f'Photo "{photo}" is not in the announcements folder; saving without a photo.')
    photo = ''
if not title:
    sys.exit('A title is needed.')
days_text = os.environ.get('SHOW_DAYS', '').strip()
days = 0
if days_text:
    if re.fullmatch(r'\d{1,3}', days_text) and 1 <= int(days_text) <= 365:
        days = int(days_text)
    else:
        print(f'Show for "{days_text}" is not a number from 1 to 365; using the usual 1 month.')

aid = now.strftime('%Y%m%d-%H%M%S')
items.append({'id': aid, 'title': title, 'message': message, 'date': date,
              'sent': now.strftime('%Y-%m-%d'), 'image': photo})
if days:
    items[-1]['days'] = days
data['announcements'] = items
json.dump(data, open(FILE, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('Saved announcement', aid)

key = os.environ.get('FIREBASE_SERVICE_ACCOUNT', '').strip()
if not key:
    print('No Firebase key set: saved, but no notification sent.')
    sys.exit(0)

import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request

info = json.loads(key)
creds = service_account.Credentials.from_service_account_info(
    info, scopes=['https://www.googleapis.com/auth/firebase.messaging'])
creds.refresh(Request())
repo = os.environ.get('GITHUB_REPOSITORY', 'gokakyaragallmathofficial/shankaranandamrutam-content')
notification = {'title': title, 'body': message}
android_notif = {'channel_id': 'announcements', 'tag': aid,
                 'click_action': 'com.gokakyaragallmathofficial.OPEN_NOTIFICATION'}  # tap opens the 🔔 list
if photo:
    url = f'https://raw.githubusercontent.com/{repo}/main/announcements/{requests.utils.quote(photo)}'
    notification['image'] = url
msg = {'message': {
    'topic': 'all',
    'notification': notification,
    'data': {'type': 'announcement', 'announcement': aid, 'date': date, 'image': photo,
             'title': title, 'body': message,  # so the app can list it the moment it is tapped
             'days': str(days) if days else ''},
    'android': {'priority': 'high', 'notification': android_notif,
                # Phones that were off the whole time don't get it after it has ended (FCM keeps it 28 days at most).
                'ttl': f'{min(days * 86400, 2419200) if days else 2419200}s'},
}}
r = requests.post(f"https://fcm.googleapis.com/v1/projects/{info['project_id']}/messages:send",
                  headers={'Authorization': f'Bearer {creds.token}', 'Content-Type': 'application/json'},
                  json=msg, timeout=30)
print('Notification:', r.status_code, r.text[:300])
if r.status_code != 200:
    sys.exit('The notification could not be sent.')
