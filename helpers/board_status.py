"""Record one application outcome and publish it to open local boards. No network access."""
import argparse
import datetime
import fcntl
import json
import os
from pathlib import Path
import re
import tempfile

STEPS = ('sign_in','personal','experience','education','documents','questions','disclosures','review')
BLOCKERS = ('sign_in','verification','missing_information','eligibility','consent','duplicate','upload','site_error')
STATES = ('preparing', 'review', 'blocked', 'confirmed')
TASK = re.compile('[a-f0-9]{32}')


def write_atomic(path, value, expected=None):
    if path.is_symlink():
        raise ValueError('Expected an ordinary board file')
    with tempfile.NamedTemporaryFile(dir=path.parent, mode='w', encoding='utf-8', delete=False) as out:
        tmp = Path(out.name)
        out.write(value)
    try:
        if expected is not None and path.read_text(encoding='utf-8') != expected:
            raise RuntimeError('Concurrent board change. Retry the status update.')
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def publish(path, original, records):
    # Only publish identifiers, status and fixed progress codes. Never free text.
    source = original.split('<script id="listings" type="application/json">', 1)[1].split('</script>', 1)[0]
    board = json.loads(source)['boardId']
    if not re.fullmatch('[a-f0-9]{24}',board):
        raise ValueError('Invalid board identifier')
    clean = {}
    for task, entry in records.items():
        if (TASK.fullmatch(task) and isinstance(entry,dict) and entry.get('state') in STATES and
                type(entry.get('sequence')) is int and re.fullmatch(r'\d{4}-\d{2}-\d{2}',entry.get('date',''))):
            clean[task] = {k:entry[k] for k in ('sequence','state','date')}
            if entry.get('step') in STEPS:
                clean[task]['step'] = entry['step']
            if entry.get('blocker') in BLOCKERS and entry['state'] == 'blocked':
                clean[task]['blocker'] = entry['blocker']
    payload = 'window.internshipProgress(' + json.dumps(board) + ',' + json.dumps(clean) + ');\n'
    write_atomic(path.with_name('Queue-status.js'),payload)


def record(path, run, state, confirmed=False):
    if path.is_symlink() or not path.is_file():
        raise ValueError('Expected the original local board beside this helper')
    fd = os.open(path.parent, os.O_RDONLY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        original = path.read_text(encoding='utf-8')
        record_locked(path, original, run, state, confirmed)
    finally:
        os.close(fd)


def record_locked(path, original, run, state, confirmed, step=None, blocker=None):
    """Caller holds the board directory lock from selection check through publish."""
    if not TASK.fullmatch(run):
        raise ValueError('Invalid task identifier')
    if state not in STATES or confirmed != (state == 'confirmed'):
        raise ValueError('Only a verified employer confirmation may use confirmed --confirmed')
    start = '<script id="reports" type="application/json">'
    if original.count(start) != 1:
        raise ValueError('Expected one status block')
    head, raw = original.split(start)
    value, tail = raw.split('</script>', 1)
    records = json.loads(value)
    previous = records.get(run, {})
    if previous.get('state') == 'confirmed':
        if state != 'confirmed':
            raise ValueError('Cannot overwrite a confirmed submission')
    else:
        records[run] = dict(sequence=previous.get('sequence', 0) + 1, state=state,
                            date=datetime.date.today().isoformat())
        if step in STEPS:
            records[run]['step'] = step
        if blocker in BLOCKERS and state == 'blocked':
            records[run]['blocker'] = blocker
        updated = head + start + json.dumps(records).replace('<', r'\u003c') + '</script>' + tail
        write_atomic(path, updated, original)
    publish(path, original, records)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('task')
    parser.add_argument('state', choices=STATES)
    parser.add_argument('--confirmed', action='store_true', help='Employer receipt was explicitly observed')
    opts = parser.parse_args()
    record(Path(__file__).resolve().with_name('Internships.html'), opts.task, opts.state, opts.confirmed)
    print('Confirmation recorded for Applied.' if opts.confirmed else 'Progress recorded for Queue.')
