"""Local, single-user replay server. Run with python app.py."""
import argparse
from contextlib import closing
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import sqlite3
from urllib.parse import urlsplit

from twin import CASES, DATA, energy_history, load_csv

ROOT = Path(__file__).resolve().parent
STATIC = {'/': ('index.html', 'text/html'),
          '/main.js': ('main.js', 'text/javascript'),
          '/report.js': ('report.js', 'text/javascript'),
          '/scene.js': ('scene.js', 'text/javascript'),
          '/style.css': ('style.css', 'text/css')}
ACTIONS = {
    'inspect': 'Schedule a compressor performance review',
    'bearing': 'Request a vibration analysis',
    'quality': 'Check measurement consistency',
    'ok': 'No review required',
}

# The original labels are part of the v1 replay fingerprint. Keep them
# stable across translations so existing decisions still block duplicates.
V1_ACTION_IDS = {
    'inspect': 'Planifier un examen du rendement',
    'bearing': 'Demander une analyse vibratoire',
    'quality': 'Faire vérifier la cohérence des mesures',
    'ok': 'Aucune revue requise',
}


def log_entry(row):
    entry = dict(row)
    code = entry['code']
    # Preserve the original action in the audit record and API response.
    entry['display_action'] = (ACTIONS[code] if entry['action'] == V1_ACTION_IDS.get(code)
                               else entry['action'])
    return entry


class Server(ThreadingHTTPServer):
    def __init__(self, port, database, custom=None):
        self.db = database
        paths = {key: DATA / f'{key}.csv' for key in CASES}
        if custom:
            paths['custom'] = custom
        self.series = {}
        for key, path in paths.items():
            rows = load_csv(path)
            digest = hashlib.sha256(json.dumps([rows, V1_ACTION_IDS], sort_keys=True).encode())
            self.series[key] = dict(label=CASES.get(key, 'Local CSV'),
                                    version=digest.hexdigest(), rows=rows,
                                    energy=list(energy_history(rows)))
        with closing(sqlite3.connect(database)) as db:
            db.execute("""CREATE TABLE IF NOT EXISTS decisions (
                id INTEGER PRIMARY KEY, scenario TEXT, version TEXT,
                start INTEGER, hour INTEGER, code TEXT, action TEXT,
                operator TEXT, choice TEXT, evidence TEXT,
                utc TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(scenario,version,start))""")
        super().__init__(('127.0.0.1', port), Handler)


class Handler(BaseHTTPRequestHandler):
    def send(self, status, body, mime='application/json'):
        if not isinstance(body, bytes):
            body = json.dumps(body, allow_nan=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', mime + '; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Frame-Options', 'DENY')
        self.end_headers()
        self.wfile.write(body)

    def local(self):
        host = self.headers.get('Host')
        port = self.server.server_port
        return (host in (f'localhost:{port}', f'127.0.0.1:{port}')
                and self.headers.get('Origin', 'http://' + host) == 'http://' + host)

    def do_GET(self):
        if not self.local():
            return self.send(403, 'Host or origin not allowed.')
        path = urlsplit(self.path).path
        if path in STATIC:
            name, mime = STATIC[path]
            return self.send(200, (ROOT / 'web' / name).read_bytes(), mime)
        if path == '/api/replay':
            return self.send(200, dict(series=self.server.series, actions=ACTIONS))
        if path == '/api/log':
            with closing(sqlite3.connect(self.server.db)) as db:
                db.row_factory = sqlite3.Row
                rows = db.execute('SELECT * FROM decisions ORDER BY id DESC')
                self.send(200, [log_entry(r) for r in rows])
            return
        self.send(404, 'Resource not found.')

    def do_POST(self):
        if not self.local():
            return self.send(403, 'Host or origin not allowed.')
        if self.path != '/api/log':
            return self.send(404, 'Resource not found.')
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 2048 or self.headers.get_content_type() != 'application/json':
                raise ValueError()
            body = json.loads(self.rfile.read(length))
            key, h = body['scenario'], body['hour']
            series = self.server.series[key]
            if body['version'] != series['version']:
                return self.send(409, 'Replay data changed. Reload the page.')
            if type(h) is not int or not 0 <= h < len(series['rows']):
                raise ValueError()
            row = series['rows'][h]
            choice, name = body['choice'], body['operator']
            if (row['code'] == 'ok' or choice not in ('approve', 'reject')
                    or not isinstance(name, str) or not name.isprintable()
                    or not 1 <= len(name.strip()) <= 48):
                raise ValueError()
        except (ValueError, KeyError, TypeError, RecursionError):
            return self.send(400, 'Invalid review decision.')
        try:
            with closing(sqlite3.connect(self.server.db)) as db, db:
                db.execute("""INSERT INTO decisions
                    (scenario,version,start,hour,code,action,operator,choice,evidence)
                    VALUES (?,?,?,?,?,?,?,?,?)""",
                           (key, series['version'], row['start'], h, row['code'],
                            ACTIONS[row['code']], name.strip(), choice, json.dumps(row)))
        except sqlite3.IntegrityError:
            return self.send(409, 'This event already has a decision.')
        self.send(201, 'Decision recorded.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8080)
    parser.add_argument('--csv', type=Path)
    parser.add_argument('--db', type=Path, default=ROOT / 'journal.sqlite')
    args = parser.parse_args()
    with Server(args.port, args.db, args.csv) as server:
        print(f'AirTwin  |  http://127.0.0.1:{server.server_port}', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
