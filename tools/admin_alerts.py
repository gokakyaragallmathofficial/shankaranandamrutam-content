"""Admin alerts (v1.9): every few minutes, looks for requests that wait for the Math (a receipt request /
seva payment to check, a new prayer, a new annadana request) and pushes each new one once to the
Admin App, on the topic admin_live or admin_test. The message carries only data: the Admin App writes
the notification itself, in the admin's language.

    python tools/admin_alerts.py check        (TARGET = live or test)
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import Fail, finish_ok, firebase, run, say, target  # noqa: E402
from private import create_marker, query  # noqa: E402

# collection, status that needs the admin, fields the notification uses
WATCH = (
    ('seva_payments', 'pending', ('name', 'seva', 'sevaName', 'amount', 'upiRef')),
    ('prayers', 'new', ('text',)),
    ('annadana', 'new', ('name', 'date')),
    ('annadana', 'cancelled', ('date',)),          # 1.0: the devotee deleted a booked day ("Delete my entries")
)
KIND = {('annadana', 'cancelled'): 'annacancel'}


def push(topic, data):
    pid, s = firebase()
    msg = {'topic': topic, 'data': {k: str(v)[:300] for k, v in data.items()},
           'android': {'priority': 'high', 'ttl': '86400s'}}
    r = s.post(f'https://fcm.googleapis.com/v1/projects/{pid}/messages:send', json={'message': msg}, timeout=30)
    print('Push', topic, data.get('kind'), data.get('id'), r.status_code, r.text[:200])
    return r.ok


def check():
    ch = 'test' if target() == 'test' else 'live'
    # The very first run only remembers what already waits (no flood of old requests).
    first = create_marker(f'adminAlerts/_started_{ch}')
    sent = 0
    for col, status, fields in WATCH:
        for doc_path, d in query(col, {'ch': ch, 'status': status}):
            doc_id = doc_path.split('/')[-1]
            # One marker per request: it is pushed only once, however often this runs.
            mark = f'adminAlerts/{col}_{doc_id}' + ('' if status != 'cancelled' else '_cancelled')
            if not create_marker(mark):
                continue
            data = {'kind': KIND.get((col, status), col), 'id': doc_id, 'ch': ch, **{k: d[k] for k in fields if d.get(k) not in (None, '')}}
            if not first and push(f'admin_{ch}', data):
                sent += 1
    say(f'{sent} new alert(s) pushed to the Admin App ({ch}).')
    finish_ok(f'Admin alerts: {sent} new ({ch})')


def main():
    op = sys.argv[1] if len(sys.argv) > 1 else ''
    if op != 'check':
        raise Fail(__doc__)
    check()


if __name__ == '__main__':
    run(main)
