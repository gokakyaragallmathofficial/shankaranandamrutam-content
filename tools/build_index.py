"""Keeps the photo folders tidy and writes index.json, which the app reads.

photos/<festival>/  - the photos (resized to at most 1600 px, never cropped)
thumbs/<festival>/  - small copies (at most 480 px) for the app's gallery
index.json          - every photo, its size and the day it was added
"""
import datetime
import json
import os
import re

from PIL import Image, ImageOps

try:
    import pillow_heif  # iPhone photos (.heic)
    pillow_heif.register_heif_opener()
except Exception:  # pragma: no cover
    pass

FULL = 1600
THUMB = 480
EXTS = {'.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif'}
IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
today = datetime.datetime.now(IST).strftime('%Y-%m-%d')


def safe(name):
    base = os.path.splitext(name)[0].lower()
    base = re.sub(r'[^a-z0-9._-]+', '-', base).strip('-._') or 'photo'
    return base + '.jpg'


def save_jpg(im, path, size, quality):
    im = ImageOps.exif_transpose(im).convert('RGB')
    im.thumbnail((size, size), Image.LANCZOS)  # keeps the shape, nothing cut
    im.save(path, 'JPEG', quality=quality, optimize=True, progressive=True)
    return im.size


old = {}
if os.path.exists('index.json'):
    try:
        old = json.load(open('index.json', encoding='utf-8')).get('festivals', {})
    except Exception:
        old = {}

festivals = {}
new_counts = {}
os.makedirs('photos', exist_ok=True)
for fest in sorted(os.listdir('photos')):
    src_dir = os.path.join('photos', fest)
    if not os.path.isdir(src_dir) or fest.startswith('.'):
        continue
    thumb_dir = os.path.join('thumbs', fest)
    os.makedirs(thumb_dir, exist_ok=True)
    added_before = {p['name']: p.get('added', today) for p in old.get(fest, [])}
    at_before = {p['name']: p.get('at') for p in old.get(fest, [])}
    entries = []
    for name in sorted(os.listdir(src_dir)):
        path = os.path.join(src_dir, name)
        if not os.path.isfile(path) or os.path.splitext(name)[1].lower() not in EXTS:
            continue
        target = safe(name)
        tpath = os.path.join(src_dir, target)
        try:
            with Image.open(path) as im:
                im.load()
                needs = (target != name or im.format != 'JPEG' or max(im.size) > FULL
                         or im.getexif().get(0x0112, 1) != 1)
                if needs:
                    if os.path.exists(tpath) and tpath != path:
                        stem = target[:-4]
                        k = 2
                        while os.path.exists(os.path.join(src_dir, f'{stem}-{k}.jpg')):
                            k += 1
                        target = f'{stem}-{k}.jpg'
                        tpath = os.path.join(src_dir, target)
                    w, h = save_jpg(im, tpath, FULL, 85)
                else:
                    w, h = im.size
        except Exception as e:
            print('Skipping', path, e)
            continue
        if tpath != path and os.path.exists(path):
            os.remove(path)
        thumb = os.path.join(thumb_dir, target)
        if not os.path.exists(thumb) or os.path.getmtime(thumb) < os.path.getmtime(tpath):
            with Image.open(tpath) as im:
                save_jpg(im, thumb, THUMB, 78)
        added = added_before.get(target)
        at = at_before.get(target)
        if added is None:
            added = today
            at = int(datetime.datetime.now(IST).timestamp())
            new_counts[fest] = new_counts.get(fest, 0) + 1
        entry = {'name': target, 'added': added, 'w': w, 'h': h}
        if at:
            entry['at'] = at  # when it was uploaded (seconds), for the app's 🔔 timeline
        entries.append(entry)
    # Remove small copies of photos that were deleted.
    keep = {e['name'] for e in entries}
    for t in os.listdir(thumb_dir):
        if t not in keep:
            os.remove(os.path.join(thumb_dir, t))
    festivals[fest] = entries

index = {'version': 1, 'updated': datetime.datetime.now(IST).isoformat(timespec='seconds'),
         'festivals': festivals}
with open('index.json', 'w', encoding='utf-8') as f:
    json.dump(index, f, ensure_ascii=False, indent=1)

new = ','.join(f'{k}:{v}' for k, v in new_counts.items())
print('New photos:', new or 'none')
out = os.environ.get('GITHUB_OUTPUT')
if out:
    with open(out, 'a') as f:
        f.write(f'new={new}\n')
