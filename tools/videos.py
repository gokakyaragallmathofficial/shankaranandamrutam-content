"""New YouTube videos → a notification that opens the video in the app.

Reads the channel's public feed (newest uploads) and each playlist's feed. Videos already seen
are kept in videos/seen.json (test/videos/seen.json for test). The first run only records what
is there. After that every new video is recorded first (saved with retries, so two runs can
never both send it) and only then announced: one notification per app language (live) or to
the test app (test). At most 3 per run; more become one "N new videos" message.

Usage: python tools/videos.py check
"""
import datetime
import os
import sys
import xml.etree.ElementTree as ET

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (Fail, finish_ok, firebase, now, read_json, root, run, save_with_retry, say,
                    target, write_json)

CHANNEL_ID = 'UCfCRlEZaEv0pAsnbvkXlmhw'
# The channel's playlists, as in the app (assets/videos.json). New ones can be added here.
PLAYLISTS = {
    'PLpUPhBWwwalqUPtMIuUPT0cGxxC8uALi6': 'Sadguru Songs',
    'PLpUPhBWwwaloOgM-C_Vs2jZZk7yas2e-j': 'Nudimuttu (Golden Words)',
}
MAX_EACH = 3
KEEP = 600  # remember this many videos
OPEN = 'com.gokakyaragallmathofficial.OPEN_NOTIFICATION'
TITLE = {'kn': '🎬 ಹೊಸ ವೀಡಿಯೊ', 'mr': '🎬 नवीन व्हिडिओ', 'hi': '🎬 नया वीडियो', 'en': '🎬 New video'}
MANY = {'kn': '🎬 {n} ಹೊಸ ವೀಡಿಯೊಗಳು', 'mr': '🎬 {n} नवीन व्हिडिओ', 'hi': '🎬 {n} नए वीडियो', 'en': '🎬 {n} new videos'}
UA = {'User-Agent': 'Mozilla/5.0 (compatible; content-bot)', 'Accept-Language': 'en',
      'Cookie': 'CONSENT=YES+1; SOCS=CAI'}
NS = {'a': 'http://www.w3.org/2005/Atom', 'yt': 'http://www.youtube.com/xml/schemas/2015'}


class Offline(Exception):
    """YouTube could not be reached: try again next run."""


def seen_path():
    return f'{root()}videos/seen.json'


def feed(query):
    """[(id, title, published)] newest first."""
    import requests
    try:
        r = requests.get(f'https://www.youtube.com/feeds/videos.xml?{query}', headers=UA, timeout=20)
    except requests.RequestException as e:
        raise Offline(str(e))
    if r.status_code == 404:
        return []
    if r.status_code != 200:
        raise Offline(f'HTTP {r.status_code}')
    try:
        doc = ET.fromstring(r.content)
    except ET.ParseError as e:
        raise Offline(f'bad feed: {e}')
    out = []
    for e in doc.findall('a:entry', NS):
        vid = (e.findtext('yt:videoId', '', NS) or '').strip()
        title = (e.findtext('a:title', '', NS) or '').strip()
        if vid:
            out.append((vid, title, (e.findtext('a:published', '', NS) or '').strip()))
    return out


def is_short(vid):
    """A Short's /shorts/ address answers directly; a normal video's redirects to /watch."""
    import requests
    try:
        r = requests.head(f'https://www.youtube.com/shorts/{vid}', headers=UA, allow_redirects=False, timeout=15)
        return r.status_code == 200
    except requests.RequestException:
        return False


def not_ready(vid):
    """True for a premiere or live stream that has not been published yet (or is live right now).
    If the page can't be read, the video counts as ready."""
    import requests
    try:
        r = requests.get(f'https://www.youtube.com/watch?v={vid}', headers=UA, timeout=20)
    except requests.RequestException:
        return False
    t = r.text
    return '"isUpcoming":true' in t or '"isLiveNow":true' in t


def load():
    d = read_json(seen_path(), None)
    if not isinstance(d, dict) or not isinstance(d.get('videos'), dict):
        return None
    return d


def send_all(new):
    """new: [{id, title, short, playlist}] newest first."""
    pid, s = firebase()
    test = target() == 'test'
    langs = ['kn'] if test else ['kn', 'mr', 'hi', 'en']
    sent = 0
    for lang in langs:
        batch = [new] if len(new) > MAX_EACH else [[v] for v in new]
        for group in batch:
            v = group[0]
            if len(group) == 1:
                title, body = TITLE[lang], v['title']
            else:
                title = MANY[lang].format(n=len(group))
                body = '\n'.join('• ' + x['title'] for x in group[:5])
            msg = {'message': {
                'topic': 'test' if test else f'lang_{lang}',
                'notification': {'title': title, 'body': body,
                                 'image': f'https://i.ytimg.com/vi/{v["id"]}/hqdefault.jpg'},
                'data': {'type': 'video', 'video': v['id'], 'playlist': v.get('playlist') or '',
                         'short': 'true' if v.get('short') else 'false', 'title': v['title']},
                'android': {'priority': 'high', 'ttl': '259200s',
                            'notification': {'channel_id': 'announcements', 'tag': 'v:' + v['id'],
                                             'click_action': OPEN}},
            }}
            r = s.post(f'https://fcm.googleapis.com/v1/projects/{pid}/messages:send', json=msg, timeout=30)
            print('Notification', lang, v['id'], r.status_code, r.text[:200])
            sent += r.status_code == 200
    return sent


def check():
    try:
        uploads = feed(f'channel_id={CHANNEL_ID}')
    except Offline as e:
        say(f'YouTube could not be reached ({e}). Nothing changed; the next run tries again.')
        finish_ok('Videos: YouTube not reachable, will try again')
        return
    playlist_of = {}
    for pl in PLAYLISTS:
        try:
            for vid, _, _ in feed(f'playlist_id={pl}'):
                playlist_of.setdefault(vid, pl)
        except Offline:
            pass  # the video just opens on "All"
    if not uploads:
        finish_ok('Videos: the channel feed was empty, nothing to do')
        return

    firebase()  # the key must work before anything is recorded
    stamp = now().isoformat(timespec='seconds')
    fresh = []
    seeded = {}
    waiting = []

    def apply():
        fresh.clear(); waiting.clear(); seeded.clear()
        d = load()
        if d is None:
            # First run: remember what is there, announce nothing.
            d = {'videos': {}}
            for vid, title, pub in uploads:
                d['videos'][vid] = {'title': title, 'published': pub, 'seen': stamp, 'notified': False}
            for vid in playlist_of:
                d['videos'].setdefault(vid, {'title': '', 'published': '', 'seen': stamp, 'notified': False})
            seeded['n'] = len(d['videos'])
        else:
            for vid, title, pub in uploads:
                if vid in d['videos']:
                    continue
                if not_ready(vid):
                    waiting.append(title)
                    continue
                v = {'id': vid, 'title': title, 'playlist': playlist_of.get(vid, ''), 'short': is_short(vid)}
                fresh.append(v)
                d['videos'][vid] = {'title': title, 'published': pub, 'seen': stamp, 'notified': True,
                                    'short': v['short'], 'playlist': v['playlist']}
        if len(d['videos']) > KEEP:
            keep = sorted(d['videos'].items(), key=lambda kv: kv[1].get('seen', ''))[-KEEP:]
            d['videos'] = dict(keep)
        d['checked'] = stamp
        write_json(seen_path(), d)
        return len(fresh)

    # 'checked' changes every run; only save when something real changed.
    before = load()
    if before is not None:
        new_ids = [vid for vid, _, _ in uploads if vid not in before['videos']]
        if not new_ids:
            say(f'No new videos (newest: {uploads[0][1]}).')
            finish_ok('Videos: no new videos')
            return

    n, _ = save_with_retry(apply, lambda n: f'Videos: {"recorded the channel" if seeded else f"{n} new"}',
                           [f'{root()}videos'])
    if seeded:
        say(f'First run: recorded {seeded["n"]} existing videos. No notification was sent.')
        finish_ok(f'Videos: recorded {seeded["n"]} existing videos')
        return
    for t in waiting:
        say(f'- Waiting until published: {t}')
    if not fresh:
        finish_ok('Videos: nothing new to announce yet')
        return
    sent = send_all(fresh)
    for v in fresh:
        where = PLAYLISTS.get(v['playlist'], 'Shorts' if v['short'] else 'All')
        say(f'- [{v["title"]}](https://youtu.be/{v["id"]}) → opens in: {where}')
    say(f'**Notifications sent:** {sent}' + (' (test app)' if target() == 'test' else ''))
    finish_ok(f'Videos: {len(fresh)} new, notification sent', count=len(fresh))


if __name__ == '__main__':
    if len(sys.argv) < 2 or sys.argv[1] != 'check':
        print(__doc__)
        sys.exit(2)
    run(check)
