"""Read the newest browser queue for this local board. Never visit a URL or submit a form."""
import argparse
import base64
import os
import shutil
import subprocess
import tempfile
import json
from pathlib import Path
import re
import time
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent

def section(html, name):
    key = '<script id="' + name + '" type="application/json">'
    if html.count(key) != 1:
        raise ValueError('Unexpected board file')
    return json.loads(html.split(key)[1].split('</script>', 1)[0])

def valid_resume_slot(slot):
    # Only internal identifiers may become part of an exported filename.
    return isinstance(slot, str) and bool(re.fullmatch(r'(primary|fallback)(-[a-f0-9]{32})?', slot))

def newest(directories, board):
    prefix = 'Internships-' + board + '-'
    candidates = []
    for directory in directories:
        if not directory.is_dir():
            continue
        for path in directory.glob(prefix + '*.json'):
            stamp = re.fullmatch(re.escape(prefix) + r'(\d{13})(?: \(\d+\))?\.json', path.name)
            if stamp:
                candidates.append((int(stamp[1]), path))
    if not candidates:
        raise ValueError('No matching queue in Downloads or beside the board. Use Save queue or Copy for chat.')
    stamp, path = max(candidates)
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 160*1024*1024:
        raise ValueError('Unexpected queue file')
    obj = json.loads(path.read_text(encoding='utf-8'))
    if not isinstance(obj, dict) or obj.get('board') != board or obj.get('created') != stamp:
        raise ValueError('This queue does not match the board or its file name')
    return obj

def prepare_materials(root, data, pending):
    """Unpack an approved snapshot into a new private folder. Never reuse stale files."""
    node = shutil.which('node')
    if not node:
        raise ValueError('Node.js is needed to open this queue. The original board used Node.js 22.')
    opened = subprocess.run([node, str(root/'open_materials.cjs')],
                            input=json.dumps(data, ensure_ascii=False).encode('utf8'),
                            capture_output=True, timeout=30)
    if opened.returncode:
        raise ValueError('Unable to read the materials with this board key. Re-save the queue from Settings.')
    content = json.loads(opened.stdout)
    if not isinstance(content, dict) or set(content) not in ({'resume', 'answers'}, {'routes', 'resumes', 'answers'}) or not isinstance(content['answers'], list):
        raise ValueError('Invalid application materials')
    responses = []
    for row in content['answers']:
        if not isinstance(row, dict) or set(row) != {'question', 'answer', 'source'} or not all(isinstance(v,str) for v in row.values()):
            raise ValueError('Invalid saved answers')
        responses.append('# ' + (row['source'] or 'General') + '\n\n### ' + row['question'] + '\n\n' + row['answer'])
    routes = content.get('routes')
    if 'routes' in content:
        slots = content['resumes']
        if (not isinstance(routes, dict) or not isinstance(slots, dict)
                or set(routes) != {r['task'] for r in data['roles']}
                or not all(valid_resume_slot(k) for k in routes.values())
                or set(routes.values()) != set(slots)):
            raise ValueError('Invalid résumé locations')
    else:
        slots = {'': content['resume']}
    files = {}
    for slot, encoded in slots.items():
        if encoded is None:
            if data['attach']:
                raise ValueError('Missing matching résumé')
            continue
        pdf = base64.b64decode(encoded, validate=True)
        if not pdf.startswith(b'%PDF-') or len(pdf) > 10 * 1024 * 1024:
            raise ValueError('Unexpected résumé file')
        files['Resume-'+slot+'.pdf' if slot else 'Resume.pdf'] = pdf
    if not files and not responses:
        raise ValueError('Missing materials or résumé')
    if responses:
        files['Answers.md'] = ('\n\n'.join(responses)+'\n').encode('utf8')
    folder = root/'Application materials'
    if folder.is_symlink() or not folder.is_dir():
        raise ValueError('Keep the original Application materials folder next to the board.')
    dest = Path(tempfile.mkdtemp(prefix='Queue-'+str(data['created'])+'-',dir=folder))
    result = {}
    try:
        for name, text in files.items():
            out = dest/name
            with os.fdopen(os.open(out,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600),'wb') as f:
                f.write(text)
            result[name] = str(out)
        if routes:
            for row in pending:
                row['resume_path'] = result.get('Resume-'+routes[row['task']]+'.pdf')
    except Exception:
        shutil.rmtree(dest)
        raise
    return result


def resolve(root=HERE, downloads=None, now=None, created=None, prepare=False):
    html = (root/'Internships.html').read_text(encoding='utf-8')
    feed = section(html, 'listings')
    reports = section(html, 'reports')
    board = feed.get('boardId', '')
    if not re.fullmatch('[a-f0-9]{24}', board):
        raise ValueError('Refresh this board first')
    data = newest([downloads or Path.home()/'Downloads', root], board)
    if created is not None and created != data['created']:
        raise ValueError('Selection has changed. Check your latest queue before preparing it.')
    fields = {'version','board','created','files','attach','roles'}
    v2 = data.get('version') == 2
    if v2:
        fields.add('materials')
    if (set(data) != fields or data['version'] not in (1, 2) or type(data['files']) is not bool or
        type(data['attach']) is not bool or ((v2 or data['attach']) and not data['files'])):
        raise ValueError('Unrecognized queue format')
    age = (time.time() if now is None else now) - data['created']/1000
    if age < -60 or age > 86400:
        raise ValueError('Queue expired or invalid. Save a fresh selection.')
    indexed = {j['id']:j for j in feed['jobs']}
    if not isinstance(data['roles'], list) or not 1 <= len(data['roles']) <= max(len(indexed), 1000 if v2 else 0):
        raise ValueError('Unexpected number of roles')
    seen = set()
    tasks = set()
    todo = []
    skipped = []
    for r in data['roles']:
        custom = v2 and isinstance(r,dict) and 'listing' in r
        if not isinstance(r,dict) or set(r) != ({'job','task','listing'} if custom else {'job','task'}):
            raise ValueError('Invalid entry')
        key, task = r['job'], r['task']
        if not isinstance(key,str) or (key not in indexed and not (custom and re.fullmatch('custom-[a-f0-9]{32}',key))) or key in seen or not isinstance(task,str) or not re.fullmatch('[a-f0-9]{32}',task) or task in tasks:
            raise ValueError('Unrecognized or duplicate selection')
        seen.add(key)
        tasks.add(task)
        j = r['listing'] if custom else indexed[key]
        if custom and (not isinstance(j,dict) or set(j) != {'company','role','location','url'} or
                       not all(isinstance(s,str) and len(s)<=4096 for s in j.values())):
            raise ValueError('Unexpected custom role')
        url = urlsplit(j['url'])
        if url.scheme != 'https' or not url.hostname or url.username or url.password:
            raise ValueError('Invalid posting URL')
        if task in reports:
            skipped.append(dict(task=task,company=j['company'],state=reports[task]['state']))
            continue
        todo.append(dict(task=task,**{k:j[k] for k in ('company','role','location','url')}))
    paths = prepare_materials(root, data, todo) if v2 and prepare and todo else {}
    return dict(review_required=True,version=data['version'],material_paths=paths,materials_allowed=data['files'],attachment_allowed=data['attach'],pending=todo,already_reported=skipped)

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--created', type=int, help='Require this exact queue timestamp')
    parser.add_argument('--prepare', action='store_true', help='Unpack only materials included in a requested queue')
    options = parser.parse_args()
    try:
        print(json.dumps(resolve(created=options.created,prepare=options.prepare), ensure_ascii=False, indent=2))
    except (ValueError, KeyError, TypeError, OSError, subprocess.TimeoutExpired) as exc:
        raise SystemExit('Queue unavailable. ' + str(exc)[:180])
