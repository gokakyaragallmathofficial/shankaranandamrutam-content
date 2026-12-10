"""tools/private.py: only the doc's own phone is told, with the right words, and nothing private is logged."""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import private  # noqa: E402
from common import Fail  # noqa: E402


class Told(unittest.TestCase):
    def setUp(self):
        self.sent, self.updated, self.done = [], [], []
        self.doc = {}
        private.get_doc = lambda path: dict(self.doc)
        private.send_token = lambda token, title, body, data, tag: self.sent.append((token, title, body, data)) or True
        private.update_doc = lambda path, f: self.updated.append((path, f))
        private.finish_ok = lambda h, **p: self.done.append(h)
        os.environ['ID'] = 'AbC123xyz'
        self.on = True
        private.feature_on = lambda key, ch: self.on

    def test_prayer_reply_goes_to_that_token_in_its_language(self):
        self.doc = {'token': 'tok1', 'lang': 'mr', 'status': 'replied', 'reply': 'आशीर्वाद'}
        private.told('prayer')
        self.assertEqual(self.sent[0][0], 'tok1')
        self.assertEqual(self.sent[0][1], '🙏 मठाकडून उत्तर')
        self.assertEqual(self.sent[0][2], 'आशीर्वाद')
        self.assertEqual(self.sent[0][3], {'type': 'prayer', 'id': 'AbC123xyz', 'status': 'replied'})
        self.assertEqual(self.updated[0][0], 'prayers/AbC123xyz')
        self.assertTrue(self.updated[0][1]['told'])

    def test_pooja_uses_the_standard_message(self):
        self.doc = {'token': 't', 'lang': 'en', 'status': 'pooja'}
        private.told('prayer')
        self.assertIn("today's pooja", self.sent[0][2])

    def test_no_answer_yet_sends_nothing(self):
        self.doc = {'token': 't', 'status': 'new'}
        with self.assertRaises(Fail):
            private.told('prayer')
        self.assertEqual(self.sent, [])

    def test_seva_receipt_and_annadana(self):
        self.doc = {'token': 't', 'lang': 'kn', 'status': 'received', 'receipt': 'R-2026-0001', 'amount': 501}
        private.told('seva')
        self.assertIn('R-2026-0001', self.sent[-1][2])
        self.doc = {'token': 't', 'lang': 'hi', 'status': 'approved', 'date': '2027-01-13'}
        private.told('annadana')
        self.assertIn('13-01-2027', self.sent[-1][2])

    def test_feature_off_sends_nothing(self):
        self.on = False
        self.doc = {'token': 't', 'lang': 'en', 'status': 'pooja'}
        private.told('prayer')
        self.assertEqual(self.sent, [])
        self.assertEqual(self.updated, [])

    def test_bad_id(self):
        os.environ['ID'] = '../feed/main'
        with self.assertRaises(Fail):
            private.told('seva')


if __name__ == '__main__':
    unittest.main()
