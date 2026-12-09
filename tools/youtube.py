"""YouTube links: every usual form → the video's 11-letter ID; public check with its title."""
import re
from urllib.parse import parse_qs, urlparse

from common import Fail

ID = re.compile(r'^[A-Za-z0-9_-]{11}$')
HOSTS = {'youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com',
         'youtube-nocookie.com', 'www.youtube-nocookie.com', 'youtu.be', 'www.youtu.be'}
PATHS = ('shorts', 'embed', 'live', 'v', 'e')


def parse(link):
    """(video id, is_short) for any YouTube video link; Fail for anything else."""
    text = (link or '').strip().strip('<>').strip()
    if not text:
        raise Fail('A YouTube link is needed.')
    if not re.match(r'^[a-z]+://', text, re.I):
        text = 'https://' + text
    u = urlparse(text)
    host = (u.hostname or '').lower()
    if host not in HOSTS:
        raise Fail(f'"{link}" is not a YouTube link.')
    parts = [p for p in u.path.split('/') if p]
    vid = None
    short = False
    if host.endswith('youtu.be'):
        vid = parts[0] if parts else None
    elif parts and parts[0] == 'watch':
        vid = (parse_qs(u.query).get('v') or [None])[0]
    elif len(parts) >= 2 and parts[0] in PATHS:
        vid = parts[1]
        short = parts[0] == 'shorts'
    elif parts and parts[0] == 'attribution_link':
        inner = (parse_qs(u.query).get('u') or [''])[0]
        return parse('https://www.youtube.com' + inner)
    if not vid or not ID.match(vid):
        raise Fail(f'"{link}" is not a link to one YouTube video.')
    return vid, short


def check(vid, session=None):
    """Title of a video anyone can watch; Fail if it is private, removed or unknown."""
    import requests
    s = session or requests
    url = 'https://www.youtube.com/oembed'
    try:
        r = s.get(url, params={'url': f'https://www.youtube.com/watch?v={vid}', 'format': 'json'}, timeout=20)
    except Exception as e:
        raise Fail(f'YouTube could not be reached to check video {vid} ({type(e).__name__}); please try again.')
    if r.status_code == 200:
        return r.json().get('title', '').strip(), True
    if r.status_code == 401:
        # Public, but its owner does not allow playing it inside other apps: the app opens YouTube.
        page = s.get(f'https://www.youtube.com/watch?v={vid}', timeout=20,
                     headers={'Accept-Language': 'en'})
        m = re.search(r'<meta name="title" content="([^"]*)"', page.text)
        if m:
            import html
            return html.unescape(m.group(1)).strip(), False
    if r.status_code in (400, 401, 403, 404):
        raise Fail(f'Video {vid} is private, removed or does not exist (YouTube answered {r.status_code}).')
    raise Fail(f'YouTube could not be reached to check video {vid} (HTTP {r.status_code}); please try again.')
