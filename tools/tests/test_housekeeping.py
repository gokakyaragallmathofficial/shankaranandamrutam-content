"""housekeeping.py: old private data goes after 12 months; nothing waiting is ever touched."""
import datetime
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import housekeeping as hk  # noqa: E402

TODAY = datetime.date(2027, 12, 18)
OLD = '2026-12-01T10:00:00Z'      # more than 12 months before TODAY
NEW = '2027-06-01T10:00:00Z'


class Decide(unittest.TestCase):
    def test_prayers(self):
        self.assertEqual(hk.decide('prayers', {'status': 'replied', 'repliedAt': OLD}, TODAY), 'delete')
        self.assertEqual(hk.decide('prayers', {'status': 'hidden', 't': OLD}, TODAY), 'delete')
        self.assertIsNone(hk.decide('prayers', {'status': 'pooja', 'repliedAt': NEW, 't': OLD}, TODAY))
        self.assertIsNone(hk.decide('prayers', {'status': 'new', 't': OLD}, TODAY))      # still waiting: never

    def test_annadana_by_its_date(self):
        self.assertEqual(hk.decide('annadana', {'status': 'approved', 'date': '2026-11-30'}, TODAY), 'delete')
        self.assertIsNone(hk.decide('annadana', {'status': 'approved', 'date': '2027-01-15', 't': OLD}, TODAY))
        self.assertIsNone(hk.decide('annadana', {'status': 'new', 'date': 'bad'}, TODAY))

    def test_payments_keep_receipt(self):
        rec = {'status': 'received', 'receivedAt': OLD, 'name': 'X', 'upiRef': '412788901123', 'receipt': 'R-2026-0001'}
        self.assertEqual(hk.decide('seva_payments', rec, TODAY), 'strip')
        done = dict(rec, name='', upiRef='', install='', token='')
        self.assertIsNone(hk.decide('seva_payments', done, TODAY))                     # once only
        self.assertEqual(hk.decide('seva_payments', {'status': 'notfound', 't': OLD}, TODAY), 'delete')
        self.assertIsNone(hk.decide('seva_payments', {'status': 'pending', 't': OLD, 'name': 'X'}, TODAY))
        self.assertIsNone(hk.decide('seva_payments', dict(rec, receivedAt=NEW), TODAY))

    def test_unknown_or_odd_documents_are_kept(self):
        self.assertIsNone(hk.decide('prayers', {}, TODAY))
        self.assertIsNone(hk.decide('other', {'status': 'replied', 't': OLD}, TODAY))

    def test_strip_fields_are_the_personal_ones(self):
        self.assertEqual(set(hk.STRIP), {'name', 'upiRef', 'install', 'token'})

    def test_feed_size(self):
        self.assertLess(hk.feed_size({'a': {'stringValue': 'x'}}), 100)
        self.assertGreater(hk.feed_size({'a': {'stringValue': 'ಕ' * 300000}}), hk.FEED_WARN)


if __name__ == '__main__':
    unittest.main()
