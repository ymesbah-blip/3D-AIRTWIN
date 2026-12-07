from http.client import HTTPConnection
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import unittest

from app import Server
from twin import DATA, load_csv


class ApiTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.db = self.folder / 'test.sqlite'
        self.boot()
        self.addCleanup(self.stop)
        self.body = dict(scenario='drift', hour=122, choice='approve',
                         operator='Demo', version=self.server.series['drift']['version'])

    def boot(self):
        self.server = Server(0, self.db, DATA / 'bias.csv')
        self.thread = Thread(target=self.server.serve_forever, args=(.05,))
        self.thread.start()

    def stop(self):
        self.server.shutdown()
        self.thread.join()
        self.server.server_close()

    def request(self, path='/api/log', body=None, **headers):
        c = HTTPConnection('127.0.0.1', self.server.server_port, timeout=4)
        headers['Content-Type'] = 'application/json'
        c.request('GET' if body is None else 'POST', path,
                  None if body is None else json.dumps(body), headers)
        r = c.getresponse()
        result = r.status, r.read()
        c.close()
        return result

    def test_assets_and_custom(self):
        for path in ('/', '/main.js', '/scene.js', '/style.css'):
            self.assertEqual(self.request(path)[0], 200)
        rows = json.loads(self.request('/api/replay')[1])['series']['custom']['rows']
        self.assertEqual(rows[71]['code'], 'quality')
        self.assertNotIn('loss_pp', rows[71])

    def test_restart_and_duplicate(self):
        self.assertEqual(self.request(body=self.body)[0], 201)
        self.stop()
        self.boot()
        self.assertEqual(self.request(body=dict(self.body, hour=130, choice='reject'))[0], 409)
        log = json.loads(self.request()[1])
        self.assertEqual(len(log), 1)
        self.assertEqual(log[0]['start'], 108)
        self.assertEqual(json.loads(log[0]['evidence'])['hour'], 122)

    def test_reject(self):
        self.assertEqual(self.request(body=dict(self.body, choice='reject'))[0], 201)
        self.assertEqual(json.loads(self.request()[1])[0]['choice'], 'reject')

    def test_invalid_decisions(self):
        for change in [dict(hour=-1), dict(hour=True), dict(hour=2),
                       dict(operator=' '), dict(choice='execute'), dict(scenario='none')]:
            self.assertEqual(self.request(body=dict(self.body, **change))[0], 400)
        self.assertEqual(self.request(body=dict(self.body, version='old'))[0], 409)
        self.assertEqual(json.loads(self.request()[1]), [])

    def test_local_boundary(self):
        self.assertEqual(self.request(body=self.body, Origin='https://example.org')[0], 403)
        self.assertEqual(self.request(Host='example.org')[0], 403)
        self.assertEqual(self.request('/../journal.sqlite')[0], 404)

    def test_bad_csv(self):
        path = self.folder / 'input.csv'
        for text in ('hour,pressure\n0,1', (DATA/'normal.csv').read_text().splitlines()[0]):
            path.write_text(text)
            with self.assertRaises(ValueError):
                load_csv(path)

    def test_legacy_decision(self):
        from contextlib import closing
        import sqlite3
        from app import V1_ACTION_IDS, ACTIONS

        # Pin the original label set, allowing platform-specific float rounding.
        import hashlib
        labels = json.dumps(V1_ACTION_IDS, sort_keys=True).encode()
        self.assertEqual(hashlib.sha256(labels).hexdigest(),
                         '4a8d862023f852c476d45b38be7651c7f2415e6d8133b68fd84a2093ca54391c')
        rows = self.server.series['drift']['rows']
        encoded = json.dumps([rows, V1_ACTION_IDS], sort_keys=True).encode()
        original = hashlib.sha256(encoded).hexdigest()
        self.assertEqual(self.body['version'], original)
        self.assertEqual(self.request(body=self.body)[0], 201)
        with closing(sqlite3.connect(self.db)) as db, db:
            db.execute("UPDATE decisions SET action=?", (V1_ACTION_IDS['inspect'],))
        entry = json.loads(self.request()[1])[0]
        self.assertEqual(entry['action'], V1_ACTION_IDS['inspect'])
        self.assertEqual(entry['display_action'], ACTIONS['inspect'])
        self.assertEqual(self.request(body=self.body)[0], 409)
