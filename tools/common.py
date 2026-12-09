"""Shared helpers for the announcement and Nudimuttu actions.

- Fail: a clear reason; the action stops before anything is saved or sent.
- save_with_retry: applies a change to the latest main, commits (action, ID, who) and pushes,
  starting again from the newest main if someone else saved in between.
- Firestore: writes a document only if it holds an older version ("seq") than ours, retrying
  when another run wrote at the same moment, so quick back-to-back runs are never lost.
- report: the run's summary page, plus a tiny result marker the dashboard can read.
"""
import base64
import datetime
import json
import os
import random
import re
import subprocess
import sys
import time

IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
REPO = os.environ.get('GITHUB_REPOSITORY', 'gokakyaragallmathofficial/shankaranandamrutam-content')


class Fail(Exception):
    """A reason to stop, shown to whoever ran the form."""


def now():
    return datetime.datetime.now(IST)


def ms(d):
    return int(d.timestamp() * 1000)


def actor():
    return os.environ.get('GITHUB_ACTOR', '').strip() or 'someone'


def target():
    """'live' (what devotees see) or 'test' (only the test copy of the app)."""
    t = os.environ.get('TARGET', 'live').strip().lower()
    return 'test' if t.startswith('test') else 'live'


def root():
    """Folder that holds the data for the target: '' for live, 'test/' for test."""
    return 'test/' if target() == 'test' else ''


# ---------- the run's result ----------

_lines = []


def say(text=''):
    print(text)
    _lines.append(text)


def _summary(text):
    path = os.environ.get('GITHUB_STEP_SUMMARY')
    if path:
        with open(path, 'a', encoding='utf-8') as f:
            f.write(text + '\n')


def _encode(payload):
    raw = json.dumps(payload, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    return base64.urlsafe_b64encode(raw).decode().rstrip('=')


def _marker(kind, payload):
    """result/<kind>-<base64>: the dashboard reads the result artifact's name (no extra permission
    needed). Names are limited in length, so a long message is shortened to fit."""
    msg = str(payload.get('message', ''))
    code = _encode(payload)
    while len(code) > 230 and msg:
        msg = msg[:max(0, len(msg) - 10)]
        code = _encode({**payload, 'message': msg + '…'})
    os.makedirs('result', exist_ok=True)
    name = f'{kind}-{code}'
    with open('result/result.json', 'w', encoding='utf-8') as f:
        json.dump({'ok': kind == 'ok', **payload}, f, ensure_ascii=False)
    out = os.environ.get('GITHUB_OUTPUT')
    if out:
        with open(out, 'a') as f:
            f.write(f'result_name={name}\n')


def finish_ok(headline, **payload):
    _summary(f'## ✅ {headline}\n')
    for l in _lines:
        _summary(l if l.startswith(('|', '#', '-')) else l + '  ')
    _marker('ok', {'message': headline, **payload})


def finish_fail(reason):
    print(f'::error::{reason}')
    _summary(f'## ❌ Nothing was changed\n\n**Reason:** {reason}\n')
    _marker('error', {'message': reason})
    sys.exit(1)


def run(main):
    """Runs main(); any Fail (or crash) ends the run red with its reason."""
    try:
        main()
    except Fail as e:
        finish_fail(str(e))
    except SystemExit:
        raise
    except Exception as e:  # unexpected: still a clear message
        finish_fail(f'Unexpected problem: {e}')


# ---------- saving in GitHub ----------

def git(*args, check=True):
    r = subprocess.run(['git', *args], capture_output=True, text=True)
    if check and r.returncode != 0:
        raise Fail(f'git {args[0]} failed: {r.stderr.strip()[:300]}')
    return r


def save_with_retry(apply, message, paths, attempts=8):
    """apply() edits the files on the newest main and returns a short description; it may raise
    Fail (nothing is saved). Commits as the person who ran the form and pushes, retrying from
    the newest main when someone else saved first. Returns (description, commit sha)."""
    who = actor()
    for attempt in range(attempts):
        git('fetch', '--depth=1', 'origin', 'main')
        git('reset', '--hard', 'origin/main')
        desc = apply()
        git('add', '-A', *paths)
        if git('diff', '--cached', '--quiet', check=False).returncode == 0:
            return desc, git('rev-parse', 'HEAD').stdout.strip()
        msg = message(desc) if callable(message) else message
        if target() == 'test':
            msg = '[test] ' + msg
        git('-c', f'user.name={who}', '-c', f'user.email={who}@users.noreply.github.com',
            'commit', '-q', '-m', f'{msg} (by @{who})\n\nAction run by: @{who}')
        if git('push', 'origin', 'HEAD:main', check=False).returncode == 0:
            return desc, git('rev-parse', 'HEAD').stdout.strip()
        wait = 1 + attempt * 2 + random.random() * 2
        print(f'Someone else saved at the same moment; trying again in {wait:.0f} s…')
        time.sleep(wait)
    raise Fail('Could not save: the repository kept changing. Please run the form again.')


def read_json(path, default):
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write_json(path, data):
    os.makedirs(os.path.dirname(path) or '.', exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write('\n')


# ---------- Firestore / Messaging ----------

_session = None


def firebase(required=True):
    """(project id, authorised requests session), or None when no key is set."""
    global _session
    key = os.environ.get('FIREBASE_SERVICE_ACCOUNT', '').strip()
    if not key:
        if required:
            raise Fail('The Firebase key (secret FIREBASE_SERVICE_ACCOUNT) is not set.')
        return None
    if _session is None:
        import requests
        from google.oauth2 import service_account
        from google.auth.transport.requests import Request
        info = json.loads(key)
        creds = service_account.Credentials.from_service_account_info(info, scopes=[
            'https://www.googleapis.com/auth/firebase.messaging',
            'https://www.googleapis.com/auth/datastore'])
        creds.refresh(Request())
        s = requests.Session()
        s.headers.update({'Authorization': f'Bearer {creds.token}', 'Content-Type': 'application/json'})
        _session = (info['project_id'], s)
    return _session


def value(v):
    """Python → Firestore REST value."""
    if isinstance(v, bool):
        return {'booleanValue': v}
    if isinstance(v, int):
        return {'integerValue': str(v)}
    if isinstance(v, float):
        return {'doubleValue': v}
    if isinstance(v, dict):
        return {'mapValue': {'fields': {str(k): value(x) for k, x in v.items()}}}
    if isinstance(v, list):
        return {'arrayValue': {'values': [value(x) for x in v]}}
    return {'stringValue': '' if v is None else str(v)}


def write_versioned(doc_path, fields, seq_field, seq, attempts=10):
    """Writes `fields` (+ seq_field = seq) into one Firestore document, but only if the document
    holds an older version. If another run writes at the same moment, it reads again and retries.
    Fields not named are left as they are (e.g. the photo part of the feed)."""
    pid, s = firebase()
    url = f'https://firestore.googleapis.com/v1/projects/{pid}/databases/(default)/documents/{doc_path}'
    body_fields = {k: value(v) for k, v in fields.items()}
    body_fields[seq_field] = value(seq)
    body_fields['updated'] = value(ms(now()))
    mask = list(fields) + [seq_field, 'updated']
    for attempt in range(attempts):
        r = s.get(url, timeout=30)
        params = [('updateMask.fieldPaths', f) for f in mask]
        if r.status_code == 404:
            params.append(('currentDocument.exists', 'false'))
        elif r.ok:
            doc = r.json()
            stored = int(doc.get('fields', {}).get(seq_field, {}).get('integerValue', '0') or 0)
            if stored > seq:
                print(f'{doc_path} already has a newer version ({stored} > {seq}); nothing to do.')
                return
            params.append(('currentDocument.updateTime', doc['updateTime']))
        else:
            raise Fail(f'The app data ({doc_path}) could not be read: HTTP {r.status_code} {r.text[:200]}')
        w = s.patch(url, params=params, json={'fields': body_fields}, timeout=30)
        if w.ok:
            print(f'App data updated: {doc_path} (version {seq}).')
            return
        if w.status_code in (409, 412) or (w.status_code == 400 and 'FAILED_PRECONDITION' in w.text):
            time.sleep(0.5 + random.random() * attempt)
            continue
        raise Fail(f'The app data ({doc_path}) could not be saved: HTTP {w.status_code} {w.text[:200]}')
    raise Fail(f'The app data ({doc_path}) kept changing; please run the form again.')


def clean_text(s):
    return re.sub(r'[ \t]+\n', '\n', (s or '').replace('\r\n', '\n')).strip()
