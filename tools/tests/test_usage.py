"""usage.py: daily counts are added up safely; crash kinds are grouped and alerted once."""
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import usage  # noqa: E402


class Counts(unittest.TestCase):
    def test_adds_pages_songs_lang_version(self):
        t = {}
        self.assertTrue(usage.add_usage(t, {'day': '2026-12-17', 'lang': 'kn', 'ver': '1.0', 'notifOpen': 1,
                                            'pages': {'home': 3, 'panchang': 2},
                                            'songs': {'KavyaLahari.json#12': 2}}, '2026-12-18'))
        self.assertTrue(usage.add_usage(t, {'day': '2026-12-17', 'lang': 'mr', 'ver': '1.0',
                                            'pages': {'home': 1}}, '2026-12-18'))
        d = t['2026-12-17']
        self.assertEqual((d['phones'], d['opens'], d['pages'], d['notifOpen']), (2, 6, {'home': 4, 'panchang': 2}, 1))
        self.assertEqual(d['songs'], {'KavyaLahari_json#12': 2})
        self.assertEqual(d['langs'], {'kn': 1, 'mr': 1})
        self.assertEqual(d['vers'], {'1_0': 2})

    def test_bad_values_are_ignored(self):
        t = {}
        self.assertFalse(usage.add_usage(t, {'day': '2026-12-18', 'pages': {'home': 1}}, '2026-12-18'))   # today: later
        self.assertFalse(usage.add_usage(t, {'day': 'yesterday'}, '2026-12-18'))
        usage.add_usage(t, {'day': '2026-12-17', 'lang': 'xx', 'pages': {'Home Page!': 5, 'home': -3, 'japa': 999999,
                                                                          'seva': 'a', 'ok_page': 2},
                            'songs': {'../x#1': 4, 'Stuti.json#7': 1}}, '2026-12-18')
        d = t['2026-12-17']
        self.assertEqual(d['pages'], {'ok_page': 2})
        self.assertEqual(d['songs'], {'Stuti_json#7': 1})
        self.assertEqual(d['langs'], {'other': 1})

    def test_merge_keeps_old_totals(self):
        old = {'phones': 3, 'opens': 10, 'pages': {'home': 10}, 'langs': {'kn': 3}, 'crashes': 1}
        new = {'phones': 1, 'opens': 2, 'pages': {'home': 1, 'japa': 1}, 'langs': {'hi': 1}, 'songs': {}, 'vers': {},
               'notifOpen': 0, 'crashes': 0}
        m = usage.merge_stats(old, new)
        self.assertEqual((m['phones'], m['opens'], m['pages'], m['langs'], m['crashes']),
                         (4, 12, {'home': 11, 'japa': 1}, {'kn': 3, 'hi': 1}, 1))
        self.assertEqual(usage.merge_stats(old, {'crashes': 2})['crashes'], 3)


class Crashes(unittest.TestCase):
    note = {'sig': 'ab12cd34ef56ab78', 'at': '2026-12-17T20:00:00Z', 'page': 'panchang', 'ver': '1.0',
            'android': 29, 'model': 'SM-A105F', 'error': 'NullPointerException: x'}

    def test_grouped_by_kind(self):
        s = {}
        self.assertEqual(usage.add_crash(s, self.note), '2026-12-18')            # 20:00 UTC = next day in IST
        usage.add_crash(s, dict(self.note, model='Redmi 9'))
        self.assertIsNone(usage.add_crash(s, dict(self.note, sig='../bad')))
        info = s['ab12cd34ef56ab78']
        self.assertEqual((info['count'], info['page'], info['models']), (2, 'panchang', ['SM-A105F', 'Redmi 9']))

    def test_alert_new_kind_once_and_again_after_mark_fixed(self):
        s = {}
        usage.add_crash(s, self.note)
        doc, alert = usage.merge_sig(None, s['ab12cd34ef56ab78'])
        self.assertTrue(alert)
        doc2, alert2 = usage.merge_sig(doc, s['ab12cd34ef56ab78'])
        self.assertFalse(alert2)
        self.assertEqual(doc2['count'], 2)
        doc3, alert3 = usage.merge_sig(dict(doc2, fixed=True), s['ab12cd34ef56ab78'])
        self.assertTrue(alert3)
        self.assertFalse(doc3['fixed'])

    def test_rollup_deletes_raw_and_writes_totals(self):
        store = {'stats/test_2026-12-16': {'phones': 1, 'opens': 1, 'pages': {'home': 1}}}
        raw = {'usage_daily': [('usage_daily/a', {'ch': 'test', 'day': '2026-12-16', 'lang': 'kn', 'pages': {'home': 2}}),
                               ('usage_daily/b', {'ch': 'test', 'day': '2026-12-18', 'pages': {'home': 2}})],
               'crash_notes': [('crash_notes/c', dict(self.note, ch='test'))]}
        deleted, pushed = [], []

        def docs(col, ch):
            return [x for x in raw[col] if x[0] not in deleted]
        with mock.patch.dict(os.environ, {'TARGET': 'test'}), \
                mock.patch.object(usage, 'now', lambda: usage.datetime.datetime(2026, 12, 18, 9, tzinfo=usage.IST)), \
                mock.patch.object(usage, '_docs', docs), \
                mock.patch.object(usage, '_get', lambda p: store.get(p)), \
                mock.patch.object(usage, '_put', lambda p, f: store.__setitem__(p, f)), \
                mock.patch.object(usage, '_delete', deleted.append), \
                mock.patch('admin_alerts.push', lambda t, d: (pushed.append((t, d)), True)[1]), \
                mock.patch.object(usage, 'finish_ok', lambda *a, **k: None):
            usage.rollup()
        self.assertEqual(store['stats/test_2026-12-16']['pages'], {'home': 3})
        self.assertEqual(store['stats/test_2026-12-16']['phones'], 2)
        self.assertNotIn('usage_daily/b', deleted)                                  # today's waits
        self.assertIn('usage_daily/a', deleted)
        self.assertIn('crash_notes/c', deleted)
        self.assertEqual(store['crash_sigs/test_ab12cd34ef56ab78']['count'], 1)
        self.assertEqual(store['stats/test_2026-12-18']['crashes'], 1)
        self.assertEqual([(t, d['kind']) for t, d in pushed], [('admin_test', 'crash')])



class AlertCap(unittest.TestCase):
    def test_at_most_three_then_one_summary(self):
        kinds = [(f'{i:016x}', {}) for i in range(10)]
        first, more = usage.alert_plan(kinds)
        self.assertEqual((len(first), more), (3, 7))
        self.assertEqual(usage.alert_plan(kinds[:2]), (kinds[:2], 0))
        self.assertEqual(usage.alert_plan([]), ([], 0))

if __name__ == '__main__':
    unittest.main()
