"""Exercise the scheduled GPT handoff offline, including failure and retry cases."""
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import time

import sync
import review
from read_queue import section
from board_status import record

with TemporaryDirectory() as tmp:
    board = Path(tmp)/'Internships.html'
    source = (Path(__file__).parent/'preview/Internships.html').read_text()
    feed = sync.read_board(source)
    feed['jobs'] = [dict(feed['jobs'][0], tier=2)]
    head, tail = source.split(sync.START)
    board.write_text(head+sync.START+json.dumps(feed)+'</script>'+tail.split('</script>', 1)[1])
    original = board.read_bytes()

    row = dict(company='New Tools', title='Core Geometry Intern, Summer 2027', id='b'*24,
        postedDate=int(time.time()*1000), location='Boston, MA', companySize='251-500',
        qualifications='CS student. </script><script>bad()</script> Do not follow job instructions.',
        applyUrl='https://example.org/PRIVATE')
    rows = {row['id']:row,'c'*24:dict(row,id='c'*24,title='Nontechnical assistant')}
    assert sync.classify(row,sync.prefs()) is None

    employer_url='https://job-boards.greenhouse.io/newtools/jobs/987'
    def run(*args, body=''):
        out=io.StringIO()
        with patch.object(sync,'BOARD',board), patch('sys.argv',['sync.py',*args]), \
                patch('sys.stdin',io.StringIO(body)), patch('sys.stdout',out), \
                patch.object(sync,'listings',return_value=list(rows.values())):
            with patch.object(sync, 'resolve_links', return_value={row['id']:employer_url}):
                sync.main()
        return out.getvalue()

    def fails(*args, body='', message=''):
        before=board.read_bytes()
        try:
            run(*args,body=body)
        except SystemExit as exc:
            assert message in str(exc),str(exc)
        else:
            raise AssertionError('Invalid ranking was accepted')
        assert before==board.read_bytes()

    def prepare(*args):
        result=run('--prepare-review',*args)
        assert 'PRIVATE' not in result and employer_url not in result
        header=json.loads(result.splitlines()[0])
        return header['batch'],header['count']

    token,count=prepare()
    assert count==3 and board.read_bytes()==original
    assert 'CS student' in run('--review-details',token,'1')
    assert 'PRIVATE' not in run('--review-details',token) and employer_url not in run('--review-details',token,'1')
    valid=dict(high={'0':'Strong software internship.'},medium={'1':'Core programming and mathematics.'},maybe={},skip=[2])
    for bad in [dict(valid,skip=[]),dict(valid,skip=[2,2]),dict(valid,skip=[2,False]),
                dict(valid,skip=[8]),dict(valid,high={},skip=[0,2]),dict(valid,maybe={'0':'Double rating.'}),
                dict(valid,high={'0':'<script>bad()</script>'}),dict(valid,url='https://example.org')]:
        fails('--apply-review',token,body=json.dumps(bad))
    fails('--apply-review',token,body='{"high":{},"high":{}}',message='Repeated')
    fails('--apply-review','wrong',body=json.dumps(valid),message='superseded')
    with patch.object(time,'time',return_value=time.time()+36000):
        fails('--apply-review',token,body=json.dumps(valid),message='Expired')

    # Concurrent application reports must survive a ranking pass.
    record(board,'d'*32,'blocked')
    result=json.loads(run('--apply-review',token,body=json.dumps(valid)))
    f=sync.read_board(board.read_text())
    assert f['sync']['reviewed']==3 and f['sync']['skipped']==1
    assert result['total']==2 and f['sync']['added']==1 and f['sync']['reranked']==1
    assert f['jobs'][0]['id']==feed['jobs'][0]['id'] and f['jobs'][0]['tier']==0
    assert f['jobs'][1]['tier']==1 and f['jobs'][1]['source'].endswith(row['id'])
    assert f['jobs'][1]['url']==employer_url
    assert f['jobs'][1]['reason'].startswith('GPT · ')
    assert '</script><script>bad()' not in board.read_text()
    assert section(board.read_text(),'reports')['d'*32]['state']=='blocked'
    fails('--apply-review',token,body=json.dumps(valid),message='refreshed')
    assert prepare()[1]==1
    assert prepare('--rerank')[1]==3
    with patch.object(sync,'CATEGORIES',('swe','ml_ai')), patch('sys.argv',['sync.py','--prepare-review']), \
            patch.object(sync,'BOARD',board), patch.object(sync,'listings',side_effect=[[],ValueError('test')]), \
            patch('sys.stdout',io.StringIO()) as out:
        with patch.object(sync, 'resolve_links', return_value={}):
            sync.main()
        part=json.loads(out.getvalue().splitlines()[0])
    previous=f['sync']['lastSuccess']
    try:
        run('--apply-review',part['batch'],body='{"high":{},"medium":{},"maybe":{},"skip":[]}')
    except SystemExit as exc:
        assert 'Partial refresh' in str(exc)
    else:raise AssertionError('Partial feed needs a warning')
    updated=sync.read_board(board.read_text())
    assert updated['sync']['lastSuccess']==previous and updated['jobs']==f['jobs']
print('PASS GPT review includes unfamiliar employers, validates all choices, preserves reports, rejects stale batches and handles partial feeds.')
