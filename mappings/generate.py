"""Build the read-only Vega index from AniBridge v3. No runtime dependencies."""
import gzip
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import tempfile
import urllib.request

ROOT = Path(__file__).resolve().parent
URL = 'https://github.com/anibridge/anibridge-mappings/releases/download/v3/mappings.min.json'
SOURCE = re.compile(r'(?:(tmdb|tvdb|imdb)_show:(tt\d+|\d+):s(\d+)|(tmdb|imdb)_movie:(tt\d+|\d+))')
TARGET = re.compile(r'(anilist|mal):(\d+)')


def rows(data):
    for key, targets in sorted(data.items()):
        source = SOURCE.fullmatch(key)
        if not source:
            continue
        db, show, season, movies, movie = source.groups()
        for dest, ranges in sorted(targets.items()):
            target = TARGET.fullmatch(dest)
            if not target:
                continue
            for start, end in sorted(ranges.items()):
                if not re.fullmatch(r'\d+(?:-\d*)?', start) or not re.fullmatch(
                    r'\d+(?:-\d*)?(?:,\d+(?:-\d*)?)*(?:\|-?\d+)?', end
                ):
                    raise ValueError((key, dest, start, end))
                yield (db or movies, show or movie, int(season) if show else -1,
                       target[1], int(target[2]), start, end)


def build(data):
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / 'anime.sqlite'
        conn = sqlite3.connect(path)
        try:
            conn.execute('PRAGMA user_version=1')
            conn.execute('''CREATE TABLE mappings(
                db TEXT, source TEXT, season INTEGER, service TEXT, target INTEGER,
                input TEXT, output TEXT,
                PRIMARY KEY(db,source,season,service,target,input)
            ) WITHOUT ROWID''')
            conn.executemany('INSERT INTO mappings VALUES (?,?,?,?,?,?,?)', rows(data))
            conn.commit()
            conn.execute('VACUUM')
            count = conn.execute('SELECT count(*) FROM mappings').fetchone()[0]
            if count < 30000 or conn.execute('PRAGMA integrity_check').fetchone() != ('ok',):
                raise ValueError('Incomplete or invalid mappings')
            for service in ('mal', 'anilist'):
                if not conn.execute("SELECT 1 FROM mappings WHERE db='tmdb' AND season>0 AND service=?", (service,)).fetchone():
                    raise ValueError('Missing TMDB mappings for ' + service)
        finally:
            conn.close()
        raw = path.read_bytes()
    # Use stable gzip metadata across operating systems.
    compressed = gzip.compress(raw, compresslevel=9, mtime=0)
    manifest = dict(schema=1, rows=count, bytes=len(compressed), unpacked=len(raw),
                    sha256=hashlib.sha256(compressed).hexdigest())
    if len(compressed) > 2000000 or len(raw) > 8000000:
        raise ValueError('Exceeds mobile size limit')
    (ROOT / 'anime.sqlite.gz').write_bytes(compressed)
    (ROOT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf8')
    print(manifest)


if __name__ == '__main__':
    with urllib.request.urlopen(URL, timeout=90) as response:
        build(json.loads(response.read(40000000)))
