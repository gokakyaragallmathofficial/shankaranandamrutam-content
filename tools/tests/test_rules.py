"""Checks of the form rules: python -m unittest discover -s tools/tests"""
import datetime
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import announcements as A  # noqa: E402
import nudimuttu as N  # noqa: E402
import youtube as Y  # noqa: E402
from common import IST, Fail  # noqa: E402


class AnnouncementRules(unittest.TestCase):
    def test_title(self):
        self.assertEqual(A.check_title('  Aradhana  '), 'Aradhana')
        for bad in ('', '   ', 'x' * 121, 'two\nlines'):
            with self.assertRaises(Fail):
                A.check_title(bad)

    def test_message_paragraphs_keep_links(self):
        self.assertEqual(A.check_message('a // b//c'), 'a\nb\nc')
        self.assertEqual(A.check_message('see https://x.org/p // ok'), 'see https://x.org/p\nok')
        with self.assertRaises(Fail):
            A.check_message('')
        with self.assertRaises(Fail):
            A.check_message('ಕ' * 5001)

    def test_long_kannada_message(self):
        msg = ('ಶ್ರೀ ಸದ್ಗುರು ಶಂಕರಾನಂದ ಸ್ವಾಮಿಗಳ ಆರಾಧನಾ ಮಹೋತ್ಸವ // ' * 60).strip(' /')
        out = A.check_message(msg)
        self.assertIn('\n', out)
        self.assertLessEqual(len(A.short(out).encode('utf-8')), 1503)

    def test_date(self):
        today = datetime.date(2026, 12, 9)
        self.assertEqual(A.check_date('', today), '')
        self.assertEqual(A.check_date('2026-12-09', today), '2026-12-09')
        for bad in ('2026-02-30', '18-02-2027', '2026-12-08', '2031-01-01', 'soon'):
            with self.assertRaises(Fail):
                A.check_date(bad, today)

    def test_days(self):
        self.assertEqual(A.check_days(''), 0)
        self.assertEqual(A.check_days('1'), 1)
        self.assertEqual(A.check_days('365'), 365)
        for bad in ('0', '366', '-1', '2.5', 'ten'):
            with self.assertRaises(Fail):
                A.check_days(bad)

    def test_photo(self):
        with tempfile.TemporaryDirectory() as d:
            open(os.path.join(d, 'Invite.jpeg'), 'w').close()
            self.assertEqual(A.check_photo('', d), '')           # no photo: fine
            self.assertEqual(A.check_photo('Invite.jpeg', d), 'Invite.jpeg')
            for bad in ('invite.jpeg', 'Missing.jpg', '../x.jpg', 'a/b.jpg', 'notes.txt'):
                with self.assertRaises(Fail):
                    A.check_photo(bad, d)

    def test_id(self):
        self.assertEqual(A.check_id(' 20261209-133000 '), '20261209-133000')
        for bad in ('', '2026-12-09', 'Test'):
            with self.assertRaises(Fail):
                A.check_id(bad)

    def test_until(self):
        sent = datetime.datetime(2026, 12, 9, 13, 30, tzinfo=IST)
        self.assertEqual(A.until({'id': '20261209-133000', 'days': 3}), sent + datetime.timedelta(days=3))
        self.assertEqual(A.until({'id': '20261209-133000', 'date': '2027-02-18'}),
                         datetime.datetime(2027, 3, 21, tzinfo=IST))
        self.assertEqual(A.until({'id': '20261209-133000', 'sent': '2026-12-09'}),
                         datetime.datetime(2027, 1, 9, tzinfo=IST))

    def test_feed_item_has_edit_time(self):
        it = A.feed_item({'id': '20261209-133000', 'title': 't', 'message': 'm',
                          'edited': '2026-12-10T09:15:00+05:30'})
        self.assertEqual(it['edited'], int(datetime.datetime(2026, 12, 10, 9, 15, tzinfo=IST).timestamp() * 1000))
        self.assertNotIn('edited', A.feed_item({'id': '20261209-133000'}))


class AttendFlag(unittest.TestCase):
    def test_feed_has_attend_only_with_date(self):
        a = {'id': '20261209-133000', 'title': 't', 'message': 'm', 'date': '2027-01-14', 'sent': '2026-12-09', 'attend': True}
        self.assertTrue(A.feed_item(a).get('attend'))
        self.assertNotIn('attend', A.feed_item(dict(a, date='')))
        self.assertNotIn('attend', A.feed_item(dict(a, attend=False)))
        self.assertNotIn('showCount', A.feed_item(a))
        item = A.feed_item(dict(a, show_count=True))
        self.assertTrue(item['showCount'])
        self.assertEqual(item['coming'], 0)


class YouTubeLinks(unittest.TestCase):
    def test_every_form(self):
        v = 'dQw4w9WgXcQ'
        for link in (f'https://youtu.be/{v}', f'youtu.be/{v}?si=abc', f'https://www.youtube.com/watch?v={v}&t=10',
                     f'https://m.youtube.com/watch?v={v}', f'https://youtube.com/embed/{v}',
                     f'https://www.youtube-nocookie.com/embed/{v}', f'https://www.youtube.com/live/{v}?feature=share',
                     f'https://music.youtube.com/watch?v={v}', f'<https://youtu.be/{v}>'):
            self.assertEqual(Y.parse(link), (v, False), link)
        self.assertEqual(Y.parse(f'https://youtube.com/shorts/{v}'), (v, True))

    def test_refused(self):
        for bad in ('', 'https://vimeo.com/123', 'https://example.com/watch?v=dQw4w9WgXcQ',
                    'https://www.youtube.com/@channel', 'https://youtu.be/short', 'dQw4w9WgXcQ',
                    'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ'):
            with self.assertRaises(Fail, msg=bad):
                Y.parse(bad)


class BulkPaste(unittest.TestCase):
    def test_good(self):
        rows = N.parse_bulk('29, https://youtu.be/dQw4w9WgXcQ\n\n30 https://youtu.be/9bZkp7q19f0; 1:https://youtu.be/9bZkp7q19f0')
        self.assertEqual([(r[2], r[3]) for r in rows], [('29', 'https://youtu.be/dQw4w9WgXcQ'),
                                                         ('30', 'https://youtu.be/9bZkp7q19f0'),
                                                         ('1', 'https://youtu.be/9bZkp7q19f0')])

    def test_bad_line_is_named(self):
        for text, line in (('29, https://youtu.be/dQw4w9WgXcQ\n30, https://vimeo.com/1', 'Line 2'),
                           ('999, https://youtu.be/dQw4w9WgXcQ', 'Line 1'),
                           ('29 https://youtu.be/dQw4w9WgXcQ\nhello', 'Line 2')):
            with self.assertRaises(Fail) as e:
                N.parse_bulk(text)
            self.assertIn(line, str(e.exception))
            self.assertIn('nothing was saved', str(e.exception))

    def test_which(self):
        links = [{'id': 'dQw4w9WgXcQ'}, {'id': '9bZkp7q19f0'}]
        self.assertEqual(N.which(links, '2'), 1)
        self.assertEqual(N.which(links, 'https://youtu.be/9bZkp7q19f0'), 1)
        for bad in ('3', '0', 'https://youtu.be/aaaaaaaaaaa'):
            with self.assertRaises(Fail):
                N.which(links, bad)


if __name__ == '__main__':
    unittest.main()


def test_notify_choice(monkeypatch):
    import announcements as A
    monkeypatch.delenv('NOTIFY', raising=False)
    assert A.notify_choice(True) is True and A.notify_choice(False) is False
    for v, want in [('true', True), ('false', False), ('', None)]:
        monkeypatch.setenv('NOTIFY', v)
        assert A.notify_choice(True) is (True if want is None else want)
        assert A.notify_choice(False) is (False if want is None else want)


def test_video_feed_parse(monkeypatch):
    import videos, requests
    xml = b'''<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom">
 <entry><id>yt:video:AAAAAAAAAAA</id><yt:videoId>AAAAAAAAAAA</yt:videoId><title>\xe0\xb2\xad\xe0\xb2\x9c\xe0\xb2\xa8\xe0\xb3\x86 1</title><published>2026-12-09T10:00:00+00:00</published></entry>
 <entry><yt:videoId>BBBBBBBBBBB</yt:videoId><title>Two</title><published>2026-12-08T10:00:00+00:00</published></entry>
</feed>'''
    class R: status_code = 200; content = xml
    monkeypatch.setattr(requests, 'get', lambda *a, **k: R())
    got = videos.feed('channel_id=x')
    assert [g[0] for g in got] == ['AAAAAAAAAAA', 'BBBBBBBBBBB']
    assert got[0][1] == 'ಭಜನೆ 1'
