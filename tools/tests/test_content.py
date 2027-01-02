"""End-to-end checks of tools/content.py with local git repositories (no network, no Firebase)."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
TOOLS = os.path.join(HERE, '..')
REPO_ROOT = os.path.abspath(os.path.join(TOOLS, '..'))


def sh(*a, cwd=None):
    subprocess.run(a, cwd=cwd, check=True, capture_output=True)


class ContentForms(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        origin, pub = os.path.join(cls.tmp, 'origin.git'), os.path.join(cls.tmp, 'pub.git')
        sh('git', 'init', '-q', '--bare', '-b', 'main', origin)
        sh('git', 'init', '-q', '--bare', '-b', 'main', pub)
        seed = os.path.join(cls.tmp, 'seed')
        os.makedirs(seed)
        shutil.copytree(os.path.join(REPO_ROOT, 'test', 'content'), os.path.join(seed, 'test', 'content'))
        shutil.copytree(TOOLS, os.path.join(seed, 'tools'), ignore=shutil.ignore_patterns('__pycache__'))
        for c in (('git', 'init', '-q', '-b', 'main'), ('git', 'add', '-A'),
                  ('git', '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'seed'),
                  ('git', 'push', '-q', origin, 'main')):
            sh(*c, cwd=seed)
        p2 = os.path.join(cls.tmp, 'p2')
        sh('git', 'clone', '-q', pub, p2)
        open(os.path.join(p2, 'README.md'), 'w').write('x')
        for c in (('git', 'add', '-A'), ('git', '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'r'),
                  ('git', 'push', '-q', 'origin', 'HEAD:main')):
            sh(*c, cwd=p2)
        cls.work = os.path.join(cls.tmp, 'work')
        sh('git', 'clone', '-q', origin, cls.work)
        cls.pub = pub

    def run_op(self, op, **env):
        e = {**os.environ, 'TARGET': 'test', 'PUBLISH_TOKEN': 'x', 'PUBLISHED_URL': self.pub,
             'FIREBASE_SERVICE_ACCOUNT': '', 'GITHUB_ACTOR': 'tester', 'GITHUB_OUTPUT': '', 'GITHUB_STEP_SUMMARY': ''}
        e.update({k: str(v) for k, v in env.items()})
        r = subprocess.run([sys.executable, 'tools/content.py', op], cwd=self.work, env=e,
                           capture_output=True, text=True)
        return r

    def book(self, name='Stuti.json'):
        sh('git', 'fetch', '-q', 'origin', 'main', cwd=self.work)
        sh('git', 'reset', '-q', '--hard', 'origin/main', cwd=self.work)
        return json.load(open(os.path.join(self.work, 'test/content', name), encoding='utf-8'))

    def published(self):
        d = os.path.join(self.tmp, 'pubcheck')
        shutil.rmtree(d, ignore_errors=True)
        sh('git', 'clone', '-q', self.pub, d)
        m = json.load(open(os.path.join(d, 'test', 'manifest.json'), encoding='utf-8'))
        return d, m

    def test_charitre_needs_4_languages_and_keeps_translations_in_step(self):
        G = 'GuruCharitamruta.json'
        tr = {l: {'songTitle': f'T-{l}', 'songLyrics': f'L-{l}'} for l in ('mr', 'hi', 'en')}
        r = self.run_op('song-add', FILE=G, TITLE='ಹೊಸ ಅಧ್ಯಾಯ', LYRICS='ಪಠ್ಯ', POSITION='1', NOTIFY='false')
        self.assertNotEqual(r.returncode, 0)                         # translations missing
        bad = dict(tr, hi={'songTitle': 'x', 'songLyrics': ''})
        r = self.run_op('song-add', FILE=G, TITLE='ಹೊಸ ಅಧ್ಯಾಯ', LYRICS='ಪಠ್ಯ', POSITION='1', NOTIFY='false', TR=json.dumps(bad))
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('Hindi text is empty', r.stdout + r.stderr)
        r = self.run_op('song-add', FILE=G, TITLE='ಹೊಸ ಅಧ್ಯಾಯ', LYRICS='ಪಠ್ಯ', POSITION='1', NOTIFY='false', TR=json.dumps(tr))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        kn = self.book(G)
        self.assertEqual((kn[0]['songTitle'], kn[0]['id'], kn[0]['songNo']), ('ಹೊಸ ಅಧ್ಯಾಯ', '52', '1.'))
        for l in ('mr', 'hi', 'en'):
            t = self.book(f'i18n/{l}/{G}')
            self.assertEqual(len(t), len(kn))
            self.assertEqual([x['songNo'] for x in t], [x['songNo'] for x in kn])   # the app matches by number
            self.assertEqual(t[0]['songTitle'], f'T-{l}')
        r = self.run_op('song-archive', FILE=G, ID='52', NOTIFY='false')
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        d, m = self.published()
        for name in (G, f'i18n/mr/{G}', f'i18n/hi/{G}', f'i18n/en/{G}'):
            self.assertIn(name, m['files'])
            pub = json.load(open(os.path.join(d, 'test', m['rev'], name), encoding='utf-8'))
            self.assertEqual(len(pub), 51)                           # removed chapter left out in all 4
            self.assertEqual(pub[0]['songNo'], '1.')

    def test_siddha_charitre_section_in_4_languages(self):
        import base64, gzip
        pack = lambda x: base64.b64encode(gzip.compress(json.dumps(x, ensure_ascii=False).encode())).decode()
        texts = {'kn': 'ಹೊಸ ಭಾಗ', 'mr': 'नवीन भाग', 'hi': 'नया भाग', 'en': 'New part'}
        r = self.run_op('story-section', SECTION=pack({'op': 'add', 'index': 1, 'texts': dict(texts, hi='')}))
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('Hindi text is empty', r.stdout + r.stderr)
        r = self.run_op('story-section', SECTION=pack({'op': 'add', 'index': 1, 'texts': texts}))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        files = {'kn': 'content.json', 'mr': 'i18n/mr/content.json', 'hi': 'i18n/hi/content.json', 'en': 'i18n/en/content.json'}
        for l, f in files.items():
            b = self.book(f)['pages']['story']['blocks']
            self.assertEqual(len(b), 4)
            self.assertEqual(b[1], {'type': 'text', 'text': texts[l]})
        r = self.run_op('story-section', SECTION=pack({'op': 'move', 'index': 1, 'to': 0}))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual(self.book(files['en'])['pages']['story']['blocks'][0]['text'], 'New part')
        r = self.run_op('story-section', SECTION=pack({'op': 'remove', 'index': 3}))   # the signature
        self.assertNotEqual(r.returncode, 0)
        r = self.run_op('story-section', SECTION=pack({'op': 'remove', 'index': 0}))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        for l, f in files.items():
            self.assertEqual(len(self.book(f)['pages']['story']['blocks']), 3)

    def test_add_edit_move_archive_restore(self):
        r = self.run_op('song-add', FILE='Stuti.json', TITLE='ಹೊಸ ಸ್ತುತಿ', LYRICS='ಸಾಲು ಒಂದು\nಸಾಲು ಎರಡು', POSITION='1',
                        NOTIFY='false')
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        b = self.book()
        self.assertEqual(b[0]['songTitle'], 'ಹೊಸ ಸ್ತುತಿ')
        self.assertEqual(b[0]['id'], '3')                       # never reuses 1 or 2
        self.assertEqual([s['songNo'] for s in b], ['1.', '2.', '3.'])
        self.assertEqual(b[1]['id'], '1')                       # old songs keep their IDs

        d, m = self.published()
        self.assertIn('Stuti.json', m['files'])
        pubbook = json.load(open(os.path.join(d, 'test', m['rev'], 'Stuti.json'), encoding='utf-8'))
        self.assertEqual(len(pubbook), 3)
        self.assertTrue(all(b'{rev}' in x.encode() for x in m['bases']))

        r = self.run_op('song-edit', FILE='Stuti.json', ID='3', LYRICS='ತಿದ್ದಿದ ಸಾಲು', NOTIFY='false',
                        FIX=json.dumps({'en': {'songTitle': 'Hosa Stuti', 'songLyrics': ''}}))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        b = self.book()
        self.assertEqual(b[0]['songLyrics'], 'ತಿದ್ದಿದ ಸಾಲು')
        self.assertEqual(b[0]['songTitle'], 'ಹೊಸ ಸ್ತುತಿ')        # blank title keeps the old one
        self.assertEqual(b[0]['fix']['en']['songTitle'], 'Hosa Stuti')

        self.assertEqual(self.run_op('song-move', FILE='Stuti.json', ID='3', POSITION='3').returncode, 0)
        self.assertEqual([s['id'] for s in self.book()], ['1', '2', '3'])

        self.assertEqual(self.run_op('song-archive', FILE='Stuti.json', ID='1').returncode, 0)
        b = self.book()
        self.assertEqual(len(b), 3)                              # nothing erased
        self.assertTrue(b[0].get('archived'))
        self.assertEqual([s['songNo'] for s in b if not s.get('archived')], ['1.', '2.'])
        d, m = self.published()
        pubbook = json.load(open(os.path.join(d, 'test', m['rev'], 'Stuti.json'), encoding='utf-8'))
        self.assertEqual([s['id'] for s in pubbook], ['2', '3'])  # archived left out for the app

        self.assertEqual(self.run_op('song-restore', FILE='Stuti.json', ID='1', POSITION='1').returncode, 0)
        self.assertEqual([s['id'] for s in self.book() if not s.get('archived')], ['1', '2', '3'])

    def test_bad_inputs_change_nothing(self):
        before = self.book()
        for env in ({'FILE': 'Stuti.json', 'TITLE': '', 'LYRICS': 'x'},
                    {'FILE': 'GuruCharitamruta.json', 'TITLE': 'x', 'LYRICS': 'x'},
                    {'FILE': 'Stuti.json', 'TITLE': 'x', 'LYRICS': 'x', 'POSITION': '99'}):
            self.assertNotEqual(self.run_op('song-add', **env).returncode, 0)
        self.assertEqual(self.book(), before)

    def test_nudimuttu(self):
        r = self.run_op('nudi-add', TEXT='ಹೊಸ ನುಡಿಮುತ್ತು', NOTIFY='false')
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        items = self.book('content.json')['nudimuttugalu']
        self.assertEqual(items[-1], {'id': 104, 'text': 'ಹೊಸ ನುಡಿಮುತ್ತು'})
        self.assertEqual(self.run_op('nudi-archive', ID='5').returncode, 0)
        d, m = self.published()
        c = json.load(open(os.path.join(d, 'test', m['rev'], 'content.json'), encoding='utf-8'))
        self.assertNotIn(5, [x['id'] for x in c['nudimuttugalu']])

    def test_seva_days_when_80g(self):
        seva = self.book('seva.json')
        def run(mut):
            d = json.loads(json.dumps(seva)); mut(d)
            return self.run_op('file-set', FILE='seva.json', DATA=json.dumps(d)).returncode
        self.assertNotEqual(run(lambda d: d['sevas'][0].update(days=['funday'])), 0)
        self.assertNotEqual(run(lambda d: d['sevas'][0].update(when={'kn': 'ಬೆಳಿಗ್ಗೆ 7', 'en': '7 am'})), 0)
        self.assertNotEqual(run(lambda d: d.update(receipt80g='yes')), 0)
        self.assertEqual(run(lambda d: (d['sevas'][0].update(days=['mon', 'Thursday'],
                                                             when={'kn': 'ಬೆಳಿಗ್ಗೆ 7', 'mr': 'सकाळी ७', 'hi': 'सुबह 7', 'en': '7 am'}),
                                         d.update(receipt80g=True))), 0)
        self.assertNotEqual(run(lambda d: [x.update(featured=True) for x in d['sevas'][:2]]), 0)
        self.assertNotEqual(run(lambda d: d['sevas'][0].update(group={'kn': 'ಅಭಿಷೇಕ'})), 0)
        saved = self.book('seva.json')
        self.assertEqual(saved['sevas'][0]['days'], ['mon', 'Thursday'])
        self.assertTrue(saved['receipt80g'])

    def test_seva_rules(self):
        seva = self.book('seva.json')
        bad = json.loads(json.dumps(seva))
        bad['sevas'][0]['name']['hi'] = ''
        self.assertNotEqual(self.run_op('file-set', FILE='seva.json', DATA=json.dumps(bad)).returncode, 0)
        good = json.loads(json.dumps(seva))
        good['bank']['ifsc'] = 'UBIN0537498'
        r = self.run_op('file-set', FILE='seva.json', DATA=json.dumps(good))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertTrue(self.book('seva.json')['changed'])      # bank change → app shows a note

    def test_sankalpa_rules(self):
        plan = self.book('sankalpa.json')
        bad = json.loads(json.dumps(plan))
        bad['days'][2]['from'] = 18                          # leaves out chapter 17
        r = self.run_op('file-set', FILE='sankalpa.json', DATA=json.dumps(bad))
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('leaves out chapter 17', r.stdout + r.stderr)
        bad = json.loads(json.dumps(plan))
        bad['days'][0]['note'] = {'kn': 'ಓದಿ', 'mr': '', 'hi': '', 'en': ''}   # one language only
        self.assertNotEqual(self.run_op('file-set', FILE='sankalpa.json', DATA=json.dumps(bad)).returncode, 0)
        bad = json.loads(json.dumps(plan))
        bad['days'][6]['to'] = 50
        self.assertNotEqual(self.run_op('file-set', FILE='sankalpa.json', DATA=json.dumps(bad)).returncode, 0)
        good = json.loads(json.dumps(plan))
        good['days'][0]['to'], good['days'][1]['from'] = 9, 10
        good['days'][0]['note'] = {'kn': 'ಕ', 'mr': 'म', 'hi': 'ह', 'en': 'e'}
        r = self.run_op('file-set', FILE='sankalpa.json', DATA=json.dumps(good))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        d, m = self.published()
        self.assertIn('sankalpa.json', m['files'])
        pub = json.load(open(os.path.join(d, 'test', m['rev'], 'sankalpa.json'), encoding='utf-8'))
        self.assertEqual(pub['days'][1]['from'], 10)

    def test_patrike_rules(self):
        four = {'kn': 'ಕ', 'mr': 'म', 'hi': 'ह', 'en': 'e'}
        issue = {'id': '2026-12', 'cover': '', 'message': dict(four), 'events': [{'day': '18', 'text': dict(four)}],
                 'nudi': 3, 'published': False}
        bad = {'version': 1, 'issues': [dict(issue, message={'kn': 'ಕ', 'mr': '', 'hi': '', 'en': ''})]}
        r = self.run_op('file-set', FILE='patrike.json', DATA=json.dumps(bad))
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('all 4 languages', r.stdout + r.stderr)
        bad = {'version': 1, 'issues': [dict(issue, id='2026-13')]}
        self.assertNotEqual(self.run_op('file-set', FILE='patrike.json', DATA=json.dumps(bad)).returncode, 0)
        good = {'version': 1, 'issues': [dict(issue), dict(issue, id='2026-11', published=True)]}
        r = self.run_op('file-set', FILE='patrike.json', DATA=json.dumps(good))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        d, m = self.published()
        pub = json.load(open(os.path.join(d, 'test', m['rev'], 'patrike.json'), encoding='utf-8'))
        self.assertEqual([x['id'] for x in pub['issues']], ['2026-11'])   # the draft stays on the dashboard

    def test_festival_theme(self):
        u = self.book('utsava.json')
        bad = json.loads(json.dumps(u))
        bad['festivals'][0]['theme'] = 'pink'
        self.assertNotEqual(self.run_op('file-set', FILE='utsava.json', DATA=json.dumps(bad)).returncode, 0)
        good = json.loads(json.dumps(u))
        good['festivals'][0]['theme'] = 'blue'
        good['festivals'][0]['toran'] = True
        r = self.run_op('file-set', FILE='utsava.json', DATA=json.dumps(good))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_features_switches(self):
        f = self.book('features.json')
        # The Math switches these in the dashboard, so only their kind is fixed (they started Off).
        self.assertTrue(all(isinstance(v, bool) for k, v in f.items() if k not in ('version', 'menu', 'home')))
        bad = dict(f, prayers='yes')
        self.assertNotEqual(self.run_op('file-set', FILE='features.json', DATA=json.dumps(bad)).returncode, 0)
        bad = dict(f, volunteers=True)
        self.assertNotEqual(self.run_op('file-set', FILE='features.json', DATA=json.dumps(bad)).returncode, 0)
        good = dict(f, family=True, sharePicture=True)
        r = self.run_op('file-set', FILE='features.json', DATA=json.dumps(good))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        d, m = self.published()
        pub = json.load(open(os.path.join(d, 'test', m['rev'], 'features.json'), encoding='utf-8'))
        self.assertTrue(pub['family'] and pub['sharePicture'] and pub['prayers'] == f['prayers'])

    def test_features_menu_and_home(self):
        """v1.0.2: side menu lines and Home parts on/off; a missing key means On, so partial objects are fine."""
        f = self.book('features.json')
        f = {k: v for k, v in f.items() if k not in ('menu', 'home')}
        for bad in (dict(f, menu=True), dict(f, menu={'japa': 'off'}), dict(f, menu={'settings': False}),
                    dict(f, home={'kavyaLahari': 1}), dict(f, home={'darshan': False}), dict(f, home=[])):
            self.assertNotEqual(self.run_op('file-set', FILE='features.json', DATA=json.dumps(bad)).returncode, 0, bad)
        good = dict(f, menu={'japa': False}, home={'slides': False, 'audio': True})
        r = self.run_op('file-set', FILE='features.json', DATA=json.dumps(good))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        d, m = self.published()
        pub = json.load(open(os.path.join(d, 'test', m['rev'], 'features.json'), encoding='utf-8'))
        self.assertEqual(pub['menu'], {'japa': False})
        self.assertEqual(pub['home'], {'slides': False, 'audio': True})

    def test_blessings_rules(self):
        b = self.book('blessings.json')
        bad = json.loads(json.dumps(b))
        bad['punya']['title']['en'] = 'Remembering'                 # no {name}
        r = self.run_op('file-set', FILE='blessings.json', DATA=json.dumps(bad))
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('{name}', r.stdout + r.stderr)
        bad = json.loads(json.dumps(b))
        bad['other']['line']['mr'] = ''
        self.assertNotEqual(self.run_op('file-set', FILE='blessings.json', DATA=json.dumps(bad)).returncode, 0)
        good = json.loads(json.dumps(b))
        good['time'] = '06:30'
        self.assertEqual(self.run_op('file-set', FILE='blessings.json', DATA=json.dumps(good)).returncode, 0)

    def test_annadana_public_calendar(self):
        a = self.book('annadana.json')
        bad = dict(a, booked=[{'date': '2027-01-13', 'show': False, 'notify': False, 'title': 'x', 'by': ''}])
        self.assertNotEqual(self.run_op('file-set', FILE='annadana.json', DATA=json.dumps(bad)).returncode, 0)
        bad = dict(a, booked=[{'date': '2027-01-13', 'show': True, 'notify': False, 'title': 'x', 'by': '9876543210'}])
        self.assertNotEqual(self.run_op('file-set', FILE='annadana.json', DATA=json.dumps(bad)).returncode, 0)
        bad = dict(a, blocked=[{'date': '2027-01-13'}], booked=[{'date': '2027-01-13', 'show': False, 'notify': False}])
        self.assertNotEqual(self.run_op('file-set', FILE='annadana.json', DATA=json.dumps(bad)).returncode, 0)
        good = dict(a, blocked=[{'date': '2027-01-15', 'note': 'Guru Purnima'}],
                    booked=[{'date': '2027-01-13', 'show': True, 'notify': False, 'title': 'ದಿ. ಶ್ರೀ ಗಂಗಾಧರ', 'by': 'ಸುರೇಶ್'}])
        r = self.run_op('file-set', FILE='annadana.json', DATA=json.dumps(good))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_darshan_timings(self):
        x = self.book('darshan.json')
        name = {'kn': 'ಬೆಳಿಗ್ಗೆ ದರ್ಶನ', 'mr': 'सकाळचे दर्शन', 'hi': 'सुबह का दर्शन', 'en': 'Morning darshan'}
        def bad(change, why):
            d = json.loads(json.dumps(x)); change(d)
            r = self.run_op('file-set', FILE='darshan.json', DATA=json.dumps(d))
            self.assertNotEqual(r.returncode, 0, why)
        bad(lambda d: d['weekly']['mon'][0].update(open='5:30'), 'time format')
        bad(lambda d: d['weekly']['tue'][0].update(close='05:00'), 'closes before it opens')
        bad(lambda d: d['weekly']['wed'].append({'name': name, 'open': '12:00', 'close': '13:00'}), 'overlap')
        bad(lambda d: d['weekly']['thu'][0]['name'].update(hi=''), 'name in 4 languages')
        bad(lambda d: d['aarti'].append({'name': name, 'time': '25:00'}), 'aarti time')
        bad(lambda d: d.update(special=[{'date': '2027-1-14', 'name': name, 'closed': True}]), 'date format')
        bad(lambda d: d.update(special=[{'date': '2027-01-14', 'name': name, 'closed': False, 'sessions': []}]), 'no sessions')
        bad(lambda d: d.update(closedToday={'date': '2027-01-14', 'message': dict(name, en='')}), 'closed message 4 languages')
        bad(lambda d: d.update(phone='12ab'), 'phone')
        bad(lambda d: d.update(mapUrl='http://evil.example/'), 'map link')
        good = json.loads(json.dumps(x))
        good['weekly']['sun'] = []
        good['special'] = [{'date': '2027-01-14', 'name': name, 'closed': False,
                            'sessions': [{'name': name, 'open': '05:00', 'close': '21:00'}]},
                           {'date': '2027-03-03', 'name': name, 'closed': True}]
        good['closedToday'] = {'date': '2027-01-20', 'message': name}
        good['phone'] = '+91 99806 13267'
        good['mapUrl'] = 'https://maps.app.goo.gl/abc123'
        r = self.run_op('file-set', FILE='darshan.json', DATA=json.dumps(good))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        d, m = self.published()
        pub = json.load(open(os.path.join(d, 'test', m['rev'], 'darshan.json'), encoding='utf-8'))
        self.assertEqual(pub['special'][1]['closed'], True)
        f = self.book('features.json')
        self.assertIn('darshan', f)
        self.assertNotEqual(self.run_op('file-set', FILE='features.json',
                                        DATA=json.dumps({k: v for k, v in f.items() if k != 'darshan'})).returncode, 0)

    def test_aarti_times_same_and_by_day(self):
        import datetime
        sys.path.insert(0, TOOLS)
        import content as C
        x = self.book('darshan.json')
        def bad(t, why):
            d = json.loads(json.dumps(x)); d['aartiTimes'] = t
            r = self.run_op('file-set', FILE='darshan.json', DATA=json.dumps(d))
            self.assertNotEqual(r.returncode, 0, why)
        bad({'mode': 'weekly', 'same': {}}, 'mode')
        bad({'mode': 'same', 'same': {'m': '7:00', 'e': ''}}, 'time format')
        bad({'mode': 'same', 'same': {'m': '19:00', 'e': '07:00'}}, 'evening before morning')
        bad({'mode': 'byday', 'same': {}, 'week': {'mon': {'m': '06:30', 'e': '25:00'}}}, 'by-day time')
        # same every day: today's list is both times, with the fixed names
        d = json.loads(json.dumps(x))
        d['aartiTimes'] = {'mode': 'same', 'same': {'m': '07:00', 'e': '19:30'}, 'week': {}}
        d['aarti'] = []
        r = self.run_op('file-set', FILE='darshan.json', DATA=json.dumps(d))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        saved = self.book('darshan.json')
        self.assertEqual([a['time'] for a in saved['aarti']], ['07:00', '19:30'])
        self.assertEqual(saved['aarti'][1]['name']['en'], 'Evening aarti')
        # by day: the list follows the weekday; a blank time means no aarti then
        week = {k: {'m': '07:00', 'e': '19:30'} for k in C.WEEKDAYS}
        week['mon'] = {'m': '06:30', 'e': '20:30'}
        week['sun'] = {'m': '', 'e': '19:00'}
        plan = {'aartiTimes': {'mode': 'byday', 'same': {}, 'week': week}}
        mon, sun = datetime.date(2027, 2, 1), datetime.date(2027, 2, 7)
        self.assertEqual([a['time'] for a in C.aarti_for(plan, mon)], ['06:30', '20:30'])
        self.assertEqual([a['time'] for a in C.aarti_for(plan, sun)], ['19:00'])
        self.assertIsNone(C.aarti_for({}, mon))
        # the nightly job: saves only when today's list differs
        d = self.book('darshan.json'); d['aartiTimes'] = plan['aartiTimes']
        self.assertEqual(self.run_op('file-set', FILE='darshan.json', DATA=json.dumps(d)).returncode, 0)
        v = self.book('darshan.json')['version']
        r = self.run_op('aarti-today')
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual(self.book('darshan.json')['version'], v)          # already today's list: nothing saved

    def test_aarti_only_today(self):
        import datetime
        x = self.book('darshan.json')
        ist = (datetime.datetime.utcnow() + datetime.timedelta(hours=5, minutes=30)).strftime('%Y-%m-%d')
        usual = {'mode': 'same', 'same': {'m': '07:00', 'e': '19:30'}, 'week': {}}
        # bad date / bad times are refused
        for one in ({'date': 'today', 'm': '07:00', 'e': '20:00'}, {'date': ist, 'm': '21:00', 'e': '20:00'}):
            d = json.loads(json.dumps(x)); d['aartiTimes'] = dict(usual, today=one)
            self.assertNotEqual(self.run_op('file-set', FILE='darshan.json', DATA=json.dumps(d)).returncode, 0, one)
        # "Only today": today's list uses the one-day times, the usual times stay saved
        d = json.loads(json.dumps(x)); d['aartiTimes'] = dict(usual, today={'date': ist, 'm': '07:00', 'e': '20:00'})
        r = self.run_op('file-set', FILE='darshan.json', DATA=json.dumps(d))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        saved = self.book('darshan.json')
        self.assertEqual([a['time'] for a in saved['aarti']], ['07:00', '20:00'])
        self.assertEqual(saved['aartiTimes']['same'], {'m': '07:00', 'e': '19:30'})
        # the nightly job leaves today's change alone on the same day
        v = saved['version']
        self.assertEqual(self.run_op('aarti-today').returncode, 0)
        self.assertEqual(self.book('darshan.json')['version'], v)
        # a past "Only today" (yesterday's): the nightly job brings the usual times back and removes it
        d = self.book('darshan.json'); d['aartiTimes']['today'] = {'date': '2026-12-31', 'm': '06:00', 'e': '21:00'}
        self.assertEqual(self.run_op('file-set', FILE='darshan.json', DATA=json.dumps(d)).returncode, 0)
        self.assertEqual(self.run_op('aarti-today').returncode, 0)
        after = self.book('darshan.json')
        self.assertNotIn('today', after['aartiTimes'])
        self.assertEqual([a['time'] for a in after['aarti']], ['07:00', '19:30'])

    def test_contact_website_link(self):
        c = self.book('contact.json')
        title = {'kn': 'ಮಠದ ವೆಬ್‌ಸೈಟ್', 'mr': 'मठाची वेबसाइट', 'hi': 'मठ की वेबसाइट', 'en': 'Math website'}
        for bad in ({'on': True, 'url': 'http://yaragallmath.org', 'title': title},
                    {'on': True, 'url': 'https://yaragallmath.org', 'title': dict(title, hi='')},
                    {'on': 'yes', 'url': 'https://yaragallmath.org', 'title': title}):
            r = self.run_op('file-set', FILE='contact.json', DATA=json.dumps(dict(c, website=bad)))
            self.assertNotEqual(r.returncode, 0, bad)
        r = self.run_op('file-set', FILE='contact.json', DATA=json.dumps(dict(c, website={'on': False, 'url': '', 'title': {}})))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        r = self.run_op('file-set', FILE='contact.json', DATA=json.dumps(dict(c, website={'on': True, 'url': 'https://yaragallmath.org', 'title': title})))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual(self.book('contact.json')['website']['url'], 'https://yaragallmath.org')

    def test_new_tile_names(self):
        sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
        import content
        self.assertEqual(content.BOOKS['Stuti.json']['kn'], 'ಶ್ರೀ ಶಂಕರಾನಂದ ಸ್ವಾಮಿ ಸ್ತುತಿ')
        self.assertEqual(content.BOOKS['Stuti.json']['en'], 'Sri Shankaranand Swami Stuti')
        self.assertEqual(content.STORY_NAME['kn'], 'ಶ್ರೀ ಸಿದ್ಧ ಶಂಕರ ಸ್ವಾಮಿ ಚರಿತ್ರೆ')
        for names in (content.BOOKS['Stuti.json'], content.STORY_NAME):
            self.assertEqual(set(names), {'kn', 'mr', 'hi', 'en'})
            self.assertTrue(all(v.strip() for v in names.values()))

    def test_about_me_photos(self):
        bl = lambda l='': [b for b in self.book(f'i18n/{l}/content.json' if l else 'content.json')['pages']['nanna_bagge']['blocks']]
        pics = lambda l='': [b['image'] for b in bl(l) if b['type'] == 'image']
        run = lambda **x: self.run_op('page-images', IMAGES=json.dumps({'page': 'nanna_bagge', **x}))
        self.assertNotEqual(run(op='add', images=['media/not-there.jpg']).returncode, 0)
        self.assertNotEqual(run(op='add', images=['../secret.jpg']).returncode, 0)
        self.assertNotEqual(self.run_op('page-images', IMAGES=json.dumps({'page': 'parichaya', 'op': 'add', 'images': ['media/Screenshot_2025-01-21-15-57-31-48_965bbf4d18d205f782c6b8409c5773a4.jpg']})).returncode, 0)
        r = run(op='cover', images=['media/Screenshot_2025-01-21-15-57-31-48_965bbf4d18d205f782c6b8409c5773a4.jpg'])
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        r = run(op='add', images=['media/Screenshot_2025-01-22-10-55-27-54_965bbf4d18d205f782c6b8409c5773a4.jpg', 'media/Screenshot_2025-01-21-15-57-31-48_965bbf4d18d205f782c6b8409c5773a4.jpg'])
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        for l in ('', 'mr', 'hi', 'en'):
            self.assertEqual(pics(l), ['media/Screenshot_2025-01-21-15-57-31-48_965bbf4d18d205f782c6b8409c5773a4.jpg', 'media/Screenshot_2025-01-22-10-55-27-54_965bbf4d18d205f782c6b8409c5773a4.jpg', 'media/Screenshot_2025-01-21-15-57-31-48_965bbf4d18d205f782c6b8409c5773a4.jpg'], l)
        texts = [b for b in bl() if b['type'] == 'text']
        self.assertTrue(texts)                              # the words stay
        self.assertNotEqual(run(op='remove', index=0).returncode, 0)   # the round photo can't be removed
        r = run(op='remove', index=1)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        for l in ('', 'mr', 'hi', 'en'):
            self.assertEqual(pics(l), ['media/Screenshot_2025-01-21-15-57-31-48_965bbf4d18d205f782c6b8409c5773a4.jpg', 'media/Screenshot_2025-01-21-15-57-31-48_965bbf4d18d205f782c6b8409c5773a4.jpg'], l)


if __name__ == '__main__':
    unittest.main()
