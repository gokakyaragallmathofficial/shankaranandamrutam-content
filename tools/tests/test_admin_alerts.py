"""admin_alerts.py: each waiting request is pushed once, to the topic of its channel; the first run only remembers."""
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import admin_alerts  # noqa: E402


class AdminAlerts(unittest.TestCase):
    def run_check(self, markers, ch='test'):
        pushed = []
        docs = {'seva_payments': [('seva_payments/p1', {'name': 'Ramesh', 'amount': 1001, 'upiRef': '4127', 'ch': ch})],
                'prayers': [], 'annadana': [('annadana/a1', {'name': 'Sita', 'date': '2026-12-20'})]}
        with mock.patch.dict(os.environ, {'TARGET': ch}), \
                mock.patch.object(admin_alerts, 'query', lambda col, f: docs[col] if f == {'ch': ch, 'status': dict(
                    (c, s) for c, s, _ in admin_alerts.WATCH)[col]} else []), \
                mock.patch.object(admin_alerts, 'create_marker', lambda p: (p not in markers, markers.add(p))[0]), \
                mock.patch.object(admin_alerts, 'push', lambda t, d: (pushed.append((t, d)), True)[1]), \
                mock.patch.object(admin_alerts, 'finish_ok', lambda *a, **k: None):
            admin_alerts.check()
        return pushed

    def test_first_run_remembers_then_new_ones_are_pushed_once(self):
        markers = set()
        self.assertEqual(self.run_check(markers), [])                       # first run: no flood
        markers.discard('adminAlerts/seva_payments_p1')                     # pretend p1 is new
        pushed = self.run_check(markers)
        self.assertEqual(len(pushed), 1)
        topic, data = pushed[0]
        self.assertEqual(topic, 'admin_test')
        self.assertEqual((data['kind'], data['id'], data['ch'], data['amount']), ('seva_payments', 'p1', 'test', 1001))
        self.assertEqual(self.run_check(markers), [])                       # never twice


if __name__ == '__main__':
    unittest.main()
