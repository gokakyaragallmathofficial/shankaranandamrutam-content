"""v9.24: tells ONE phone about its own private request (prayer reply, seva payment, annadana booking).

The private requests live only in Firestore (prayers/, seva_payments/, annadana/), never in this public
repository. The dashboard saves the admin's answer straight into Firestore, then starts one of the
forms prayer-reply.yml / seva-told.yml / annadana-told.yml with ONLY the document id. This tool reads
that document with the Firebase key, sends one notification to that document's own phone token (never
to a topic), and marks the document told=true. No private text is written to the run's log or summary.

Usage: python tools/private.py prayer|seva|annadana   (ID from the environment)
       python tools/private.py annadana-daily          (the day-before reminders and the "today" notice)
"""
import datetime
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import Fail, finish_ok, firebase, now, read_json, run, say, value

LANGS = ('kn', 'mr', 'hi', 'en')
OPEN = 'com.gokakyaragallmathofficial.OPEN_NOTIFICATION'
COLLECTION = {'prayer': 'prayers', 'seva': 'seva_payments', 'annadana': 'annadana'}

T = {
    'prayer.title': {'kn': '🙏 ಮಠದಿಂದ ಉತ್ತರ', 'mr': '🙏 मठाकडून उत्तर', 'hi': '🙏 मठ से उत्तर', 'en': '🙏 Reply from the Math'},
    'prayer.pooja': {'kn': 'ನಿಮ್ಮ ಪ್ರಾರ್ಥನೆಯನ್ನು ಇಂದಿನ ಪೂಜೆಯಲ್ಲಿ ಸೇರಿಸಲಾಗಿದೆ 🙏',
                     'mr': 'तुमची प्रार्थना आजच्या पूजेत समाविष्ट केली आहे 🙏',
                     'hi': 'आपकी प्रार्थना आज की पूजा में शामिल की गई है 🙏',
                     'en': "Your prayer was included in today's pooja 🙏"},
    'seva.received': {'kn': '🧾 ಸೇವೆ ಸ್ವೀಕರಿಸಲಾಗಿದೆ', 'mr': '🧾 सेवा प्राप्त झाली', 'hi': '🧾 सेवा प्राप्त हुई', 'en': '🧾 Seva received'},
    'seva.receivedBody': {'kn': 'ರಸೀದಿ {receipt} · ₹{amount}. ನೋಡಲು ಒತ್ತಿ.', 'mr': 'पावती {receipt} · ₹{amount}. पाहण्यासाठी टॅप करा.',
                          'hi': 'रसीद {receipt} · ₹{amount}. देखने के लिए टैप करें।', 'en': 'Receipt {receipt} · ₹{amount}. Tap to see it.'},
    'seva.notfound': {'kn': '⚠ ಪಾವತಿ ಸಿಗಲಿಲ್ಲ', 'mr': '⚠ पेमेंट सापडले नाही', 'hi': '⚠ भुगतान नहीं मिला', 'en': '⚠ Payment not found'},
    'seva.notfoundBody': {'kn': 'UPI ಸಂಖ್ಯೆಯನ್ನು ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಕಳುಹಿಸಿ.', 'mr': 'UPI क्रमांक तपासून पुन्हा पाठवा.',
                          'hi': 'UPI संख्या जाँचकर फिर से भेजें।', 'en': 'Please check the UPI reference and send it again.'},
    'anna.approved': {'kn': '🍚 ಅನ್ನದಾನ ದಿನ ದೃಢಪಟ್ಟಿದೆ', 'mr': '🍚 अन्नदान दिवस निश्चित झाला', 'hi': '🍚 अन्नदान दिन पक्का हुआ', 'en': '🍚 Annadana day confirmed'},
    'anna.approvedBody': {'kn': '{date} ನಿಮ್ಮ ಸೇವೆಗೆ ಕಾಯ್ದಿರಿಸಲಾಗಿದೆ. ಪಾವತಿ ವಿವರಕ್ಕೆ ಒತ್ತಿ.',
                          'mr': '{date} तुमच्या सेवेसाठी राखून ठेवला आहे. पेमेंट तपशीलासाठी टॅप करा.',
                          'hi': '{date} आपकी सेवा के लिए आरक्षित है। भुगतान विवरण के लिए टैप करें।',
                          'en': '{date} is reserved for your seva. Tap for the payment details.'},
    'anna.declined': {'kn': '🍚 ಅನ್ನದಾನ ವಿನಂತಿ', 'mr': '🍚 अन्नदान विनंती', 'hi': '🍚 अन्नदान अनुरोध', 'en': '🍚 Annadana request'},
    'anna.declinedBody': {'kn': 'ಕ್ಷಮಿಸಿ, {date} ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಬೇರೆ ದಿನ ಆರಿಸಿ.',
                          'mr': 'क्षमस्व, {date} उपलब्ध नाही. कृपया दुसरा दिवस निवडा.',
                          'hi': 'क्षमा करें, {date} उपलब्ध नहीं है। कृपया दूसरा दिन चुनें।',
                          'en': 'Sorry, {date} is not available. Please choose another day.'},
    'anna.tomorrow': {'kn': '🍚 ನಾಳೆ ನಿಮ್ಮ ಅನ್ನದಾನ ಸೇವೆ', 'mr': '🍚 उद्या तुमची अन्नदान सेवा', 'hi': '🍚 कल आपकी अन्नदान सेवा', 'en': '🍚 Your annadana seva is tomorrow'},
    'anna.tomorrowBody': {'kn': 'ಗುರುಗಳ ಆಶೀರ್ವಾದ ಸದಾ ಇರಲಿ.', 'mr': 'गुरूंचा आशीर्वाद सदैव असो.', 'hi': 'गुरु का आशीर्वाद सदा रहे।', 'en': 'May Guru bless you always.'},
    'anna.today': {'kn': '🍚 ಇಂದಿನ ಅನ್ನದಾನ', 'mr': '🍚 आजचे अन्नदान', 'hi': '🍚 आज का अन्नदान', 'en': "🍚 Today's annadana"},
}


def tr(key, lang, **kw):
    s = T[key].get(lang) or T[key]['en']
    for k, v in kw.items():
        s = s.replace('{' + k + '}', str(v))
    return s


def lang_of(doc):
    l = str(doc.get('lang', 'kn'))
    return l if l in LANGS else 'kn'


def day_text(ymd):
    try:
        return datetime.date.fromisoformat(ymd).strftime('%d-%m-%Y')
    except ValueError:
        return ymd


# ---------- Firestore REST ----------

def _base():
    pid, s = firebase()
    return f'https://firestore.googleapis.com/v1/projects/{pid}/databases/(default)/documents', s


def plain(v):
    """Firestore REST value → Python."""
    if 'stringValue' in v: return v['stringValue']
    if 'integerValue' in v: return int(v['integerValue'])
    if 'doubleValue' in v: return v['doubleValue']
    if 'booleanValue' in v: return v['booleanValue']
    if 'timestampValue' in v: return v['timestampValue']
    if 'mapValue' in v: return {k: plain(x) for k, x in v['mapValue'].get('fields', {}).items()}
    if 'arrayValue' in v: return [plain(x) for x in v['arrayValue'].get('values', [])]
    return None


def get_doc(path):
    base, s = _base()
    r = s.get(f'{base}/{path}', timeout=30)
    if r.status_code == 404:
        raise Fail('That request is not in Firebase (wrong id, or it was deleted).')
    if not r.ok:
        raise Fail(f'Could not read the request from Firebase (HTTP {r.status_code}).')
    return {k: plain(v) for k, v in r.json().get('fields', {}).items()}


def update_doc(path, fields):
    base, s = _base()
    params = [('updateMask.fieldPaths', k) for k in fields] + [('currentDocument.exists', 'true')]
    r = s.patch(f'{base}/{path}', params=params, json={'fields': {k: value(v) for k, v in fields.items()}}, timeout=30)
    if not r.ok:
        raise Fail(f'Sent, but could not mark it as told (HTTP {r.status_code}).')


def create_marker(path):
    """True if this marker is new (so a notice is sent only once), False if it already exists."""
    base, s = _base()
    r = s.patch(f'{base}/{path}', params=[('currentDocument.exists', 'false')],
                json={'fields': {'at': value(now().isoformat(timespec='seconds'))}}, timeout=30)
    return r.ok


def query(collection, filters):
    base, s = _base()
    where = {'compositeFilter': {'op': 'AND', 'filters': [
        {'fieldFilter': {'field': {'fieldPath': k}, 'op': 'EQUAL', 'value': value(v)}} for k, v in filters.items()]}}
    r = s.post(f'{base}:runQuery', json={'structuredQuery': {'from': [{'collectionId': collection}], 'where': where,
                                                            'limit': 200}}, timeout=30)
    if not r.ok:
        raise Fail(f'Could not read {collection} from Firebase (HTTP {r.status_code}).')
    out = []
    for row in r.json():
        d = row.get('document')
        if d:
            out.append((d['name'].split('/documents/')[1], {k: plain(v) for k, v in d.get('fields', {}).items()}))
    return out


# ---------- Messaging ----------

def send_token(token, title, body, data, tag):
    """One notification to one phone. Returns True when Google accepted it."""
    if not token:
        return False
    pid, s = firebase()
    msg = {
        'token': token,
        'notification': {'title': title, 'body': body[:300]},
        'data': {k: str(v) for k, v in data.items()},
        'android': {'priority': 'high',
                    'notification': {'channel_id': 'announcements', 'tag': tag, 'click_action': OPEN}},
    }
    r = s.post(f'https://fcm.googleapis.com/v1/projects/{pid}/messages:send', json={'message': msg}, timeout=30)
    print('Notification', r.status_code)          # never the text: it is private
    return r.ok


def send_topic(channel, texts, data, tag):
    pid, s = firebase()
    for lang in LANGS:
        title, body = texts[lang]
        msg = {
            'condition': f"'{channel}' in topics && 'lang_{lang}' in topics",
            'notification': {'title': title, 'body': body[:300]},
            'data': {k: str(v) for k, v in data.items()},
            'android': {'priority': 'high',
                        'notification': {'channel_id': 'announcements', 'tag': tag, 'click_action': OPEN}},
        }
        r = s.post(f'https://fcm.googleapis.com/v1/projects/{pid}/messages:send', json={'message': msg}, timeout=30)
        print('Notification', lang, r.status_code)


# ---------- the three "told" forms ----------

def feature_on(key, ch):
    """The ⚙ Features switch for this phone's copy of the app (live or test). Off = send nothing, because a
    closed app can not hide a notification by itself."""
    f = read_json(('test/content/' if ch == 'test' else 'content/') + 'features.json', {})
    return f.get(key) is True


def doc_id():
    i = os.environ.get('ID', '').strip()
    if not re.fullmatch(r'[A-Za-z0-9_-]{6,40}', i):
        raise Fail('The request id is not valid.')
    return i


def told(kind):
    i = doc_id()
    path = f'{COLLECTION[kind]}/{i}'
    d = get_doc(path)
    lang, status = lang_of(d), str(d.get('status', ''))
    ch = 'test' if d.get('ch') == 'test' else 'live'
    key = {'prayer': 'prayers', 'annadana': 'annadana'}.get(kind) or ('annadana' if d.get('seva') == 'annadana' else 'sevaReceipts')
    if not feature_on(key, ch):
        say(f'The "{key}" feature is Off in the app, so the phone was not notified. The answer is saved in Firebase '
            'and shows in the app when the feature is switched on.')
        finish_ok('Saved; not sent (feature Off)', id=i, told=False)
        return
    if kind == 'prayer':
        if status not in ('pooja', 'replied'):
            raise Fail('This prayer has no answer yet.')
        body = tr('prayer.pooja', lang) if status == 'pooja' else str(d.get('reply', '')).strip()
        if not body:
            raise Fail('The reply is empty.')
        ok = send_token(d.get('token'), tr('prayer.title', lang), body, {'type': 'prayer', 'id': i, 'status': status},
                        f'prayer-{i}')
    elif kind == 'seva':
        if status == 'received':
            ok = send_token(d.get('token'), tr('seva.received', lang),
                            tr('seva.receivedBody', lang, receipt=d.get('receipt', ''), amount=d.get('amount', '')),
                            {'type': 'seva', 'id': i, 'status': status, 'receipt': d.get('receipt', '')}, f'seva-{i}')
        elif status == 'notfound':
            ok = send_token(d.get('token'), tr('seva.notfound', lang), tr('seva.notfoundBody', lang),
                            {'type': 'seva', 'id': i, 'status': status}, f'seva-{i}')
        else:
            raise Fail('This payment is still pending.')
    else:
        if status not in ('approved', 'declined'):
            raise Fail('This annadana request has no answer yet.')
        date = day_text(str(d.get('date', '')))
        ok = send_token(d.get('token'), tr(f'anna.{status}', lang), tr(f'anna.{status}Body', lang, date=date),
                        {'type': 'annadana', 'id': i, 'status': status, 'date': d.get('date', '')}, f'annadana-{i}')
    update_doc(path, {'told': bool(ok), 'toldAt': now().isoformat(timespec='seconds')})
    if not ok:
        say('The phone could not be reached (the app may have been removed). The answer is saved in Firebase.')
        finish_ok('Saved; the phone could not be reached', id=i, told=False)
        return
    finish_ok('The devotee was told ✓', id=i, told=True)


# ---------- every morning: annadana reminders ----------

def annadana_daily():
    today = now().date()
    tomorrow = (today + datetime.timedelta(days=1)).isoformat()
    sent = 0
    for doc_path, d in query('annadana', {'status': 'approved', 'date': tomorrow}):
        if d.get('reminded') or not feature_on('annadana', 'test' if d.get('ch') == 'test' else 'live'):
            continue
        lang = lang_of(d)
        if send_token(d.get('token'), tr('anna.tomorrow', lang), tr('anna.tomorrowBody', lang),
                      {'type': 'annadana', 'id': doc_path.split('/')[-1], 'status': 'tomorrow'}, f'annadana-r-{tomorrow}'):
            sent += 1
        update_doc(doc_path, {'reminded': True})
    say(f'Day-before reminders sent: {sent}.')
    # "Notify everyone" on the day, only where the admin ticked it and the sponsor allowed their name.
    for ch, folder in (('live', 'content/'), ('test', 'test/content/')):
        if not feature_on('annadana', ch):
            continue
        a = read_json(folder + 'annadana.json', {})
        for b in a.get('booked') or []:
            if b.get('date') != today.isoformat() or not (b.get('show') and b.get('notify')):
                continue
            if not create_marker(f'counters/annadana-day-{ch}-{b["date"]}'):
                continue
            line = str(b.get('title') or b.get('by') or '').strip()
            texts = {l: (tr('anna.today', l), line) for l in LANGS}
            send_topic('test' if ch == 'test' else 'all', texts, {'type': 'annadana-day', 'date': b['date']},
                       f'annadana-day-{b["date"]}')
            say(f'Today\'s annadana notice sent ({ch}).')
    finish_ok('Annadana reminders done')


def main():
    op = sys.argv[1] if len(sys.argv) > 1 else ''
    if op in COLLECTION:
        told(op)
    elif op == 'annadana-daily':
        annadana_daily()
    else:
        raise Fail(__doc__)


if __name__ == '__main__':
    run(main)
