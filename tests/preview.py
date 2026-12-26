"""Set up disposable, network-independent data for all board tests."""
from pathlib import Path
import sys

from build import build, section
from board_status import record

out = Path(sys.argv[1])
jobs = [dict(id=f'demo-{n}', company=f'Example {n}', role=f'Intern {n}',
             location='Seattle, WA', seen='2026-12-20' if n<10 else '2026-12-19',
             url=f'https://example.org/apply/{n}', tier=n%3)
        for n in range(12)]
jobs[0]['degreeStatus']='unclear'
jobs[1]['degreeStatus']='bachelors'
sync = dict(at='2026-12-20T08:00:00Z', added=12, checked=80, warnings=[])
data = build(out, dict(jobs=jobs, sync=sync))
board = out / 'Internships.html'
prefs = out / 'Ranking.json'
prefs.write_text(prefs.read_text()+'\n')
custom = prefs.read_bytes()
key = out / 'Application materials' / 'Queue-key.pem'
old_key = key.read_bytes()
record(board, '9'*32, 'review')
updated = build(out)
assert data == updated
assert section(board.read_text(), 'reports')['9'*32]['state'] == 'review'
assert prefs.read_bytes() == custom and key.read_bytes() == old_key
assert key.stat().st_mode & 0o077 == 0
print('PASS rebuild preserves feed, ID, reports, local preferences and key.')
