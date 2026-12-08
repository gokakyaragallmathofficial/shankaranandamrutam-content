"""Sends one "New photos" notification to the app, in each app language."""
import json
import os
import sys

import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request

key = os.environ.get('FIREBASE_SERVICE_ACCOUNT', '').strip()
if not key:
    print('No Firebase key set (secret FIREBASE_SERVICE_ACCOUNT): no notification sent.')
    sys.exit(0)

NAMES = {
    'aradhana': {'kn': 'ಶ್ರೀ ಸದ್ಗುರು ಶಂಕರಾನಂದ ಸ್ವಾಮಿಗಳ ಆರಾಧನಾ ಮಹೋತ್ಸವ', 'mr': 'श्री सद्गुरु शंकरानंद स्वामींचा आराधना महोत्सव',
                 'hi': 'श्री सद्गुरु शंकरानंद स्वामीजी का आराधना महोत्सव', 'en': 'Sri Sadguru Shankarananda Swamiji Aradhana Mahotsava'},
    'guru-purnima': {'kn': 'ಶ್ರೀ ಗುರು ಪೂರ್ಣಿಮೆ', 'mr': 'श्री गुरुपौर्णिमा', 'hi': 'श्री गुरु पूर्णिमा', 'en': 'Sri Guru Purnima'},
    'shravana-saptaha': {'kn': 'ಶ್ರಾವಣ ಸಪ್ತಾಹ', 'mr': 'श्रावण सप्ताह', 'hi': 'श्रावण सप्ताह', 'en': 'Shravana Saptaha'},
    'raghu-maharaja': {'kn': 'ಶ್ರೀ ರಘು ಮಹಾರಾಜರ ಪುಣ್ಯತಿಥಿ', 'mr': 'श्री रघु महाराजांची पुण्यतिथी', 'hi': 'श्री रघु महाराज की पुण्यतिथि', 'en': 'Sri Raghu Maharaj Punyatithi'},
}
TITLE = {'kn': '📸 ಹೊಸ ಫೋಟೋಗಳು', 'mr': '📸 नवीन फोटो', 'hi': '📸 नई फ़ोटो', 'en': '📸 New photos'}
WORD = {'kn': 'ಹೊಸ ಫೋಟೋಗಳು', 'mr': 'नवीन फोटो', 'hi': 'नई फ़ोटो', 'en': 'new photos'}

new = [p.split(':') for p in os.environ.get('NEW_PHOTOS', '').split(',') if ':' in p]
if not new:
    sys.exit(0)

info = json.loads(key)
creds = service_account.Credentials.from_service_account_info(
    info, scopes=['https://www.googleapis.com/auth/firebase.messaging'])
creds.refresh(Request())
url = f"https://fcm.googleapis.com/v1/projects/{info['project_id']}/messages:send"
headers = {'Authorization': f'Bearer {creds.token}', 'Content-Type': 'application/json'}

single = new[0][0] if len(new) == 1 else ''
for lang in ('kn', 'mr', 'hi', 'en'):
    body = '\n'.join(f"{NAMES.get(f, {}).get(lang, f)} – {n} {WORD[lang]}" for f, n in new)
    msg = {'message': {
        'topic': f'lang_{lang}',
        'notification': {'title': TITLE[lang], 'body': body},
        'data': {'type': 'photos', 'festival': single},
        'android': {'priority': 'high',
                    'notification': {'channel_id': 'announcements', 'tag': 'new-photos',
                                     'click_action': 'com.gokakyaragallmathofficial.OPEN_NOTIFICATION'}},
    }}
    r = requests.post(url, headers=headers, json=msg, timeout=30)
    print(lang, r.status_code, r.text[:200])
