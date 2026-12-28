"""Public employer matches, failure modes and link-only refresh. No live requests."""
import contextlib
import io
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

import employer_links as links
import sync

source = 'a'*24
job = dict(id='legacy-id', company='Point72', role='Quantitative Research Intern',
           location='New York, NY; Seattle, WA', via='Jobright', url=links.JOBRIGHT+source)
direct = 'https://job-boards.greenhouse.io/point72/jobs/123'
candidate = dict(id=123, title=job['role'], location=dict(name='New York, Seattle'))
wrong = [dict(candidate, id=4, location=dict(name='New York')),
         dict(candidate, id=5, title=job['role']+' (PhD)'),
         dict(candidate, id=6, title=job['role']+' - Fall 2027')]
with patch.object(links, 'fetch', return_value=dict(jobs=[candidate]+wrong)) as fetch:
    assert links.resolve([job]) == {source: direct}
    fetch.assert_called_once_with('https://boards-api.greenhouse.io/v1/boards/point72/jobs')
with patch.object(links, 'fetch', return_value=dict(jobs=[candidate,dict(candidate,id=456)])):
    assert links.resolve([job]) == {}
with patch.object(links, 'fetch', side_effect=ValueError('outage')), contextlib.redirect_stderr(io.StringIO()):
    assert links.resolve([job]) == {}
assert not links.resolve([dict(job, url=direct), dict(job, sourceId='e'*24)])
assert not links.apply([dict(job), dict(job,url=direct)], {source:direct})
assert not links.apply([dict(job,via=None)], {source:direct})
assert not links.city_match('Portland, OR', ['Portland, ME'])
assert not links.city_match('San Francisco, CA', ['South San Francisco, CA'])
for invalid in ('http://jobs.lever.co/a/b', 'https://jobs.ashbyhq.com@other.example/a',
                'https://job-boards.greenhouse.io/../jobs/123', direct+'.evil', 'https://localhost/',
                'https://jobs.lever.co/redirect?url='+direct, 'https://evil.example/jobs/123'):
    assert not links.posting_url(invalid)
assert links.posting_url(direct+'?utm_source=test') == direct
workday = 'https://example.wd5.myworkdayjobs.com/Careers/job/Boston-MA/Engineering-Intern_R123'
posting = dict(company_name='Example', title='Engineering Intern', locations=['Boston, MA'],
               terms=['Summer 2027'], active=True, url=workday)
sample = dict(job, company='Example', role='Engineering Intern - Summer 2027', location='Boston, MA')
with patch.object(links, 'fetch', return_value=[posting,dict(posting, active=False,url=direct),
        dict(posting, terms=['Summer 2026'],url=direct),dict(posting,company_name='Other',url=direct)]):
    assert links.resolve([sample]) == {source:workday}
held = dict(job, company='Docusign', role='Software Engineer Intern', label='Employer posting',
            source='https://careers.docusign.com/students/jobs/12345')
with patch.object(links,'download',return_value=b'<title>Temporary outage</title>'):
    assert links.resolve([held]) == {}
with patch.object(links,'download',return_value=b'<title>Software Engineer Intern in Seattle</title>') as get:
    assert links.resolve([held]) == {source:held['source']}
    get.assert_called_once_with(held['source'])
with patch.object(links,'download') as get:
    assert not links.resolve([dict(held,source='https://example.org/untrusted')])
    get.assert_not_called()
with TemporaryDirectory() as d:
    board=Path(d)/'Internships.html'
    raw=(Path(__file__).parent/'preview/Internships.html').read_text()
    head,tail=raw.split(sync.START)
    feed=sync.read_board(raw)
    feed['jobs'].append(job)
    board.write_text(head+sync.START+json.dumps(feed)+'</script>'+tail.split('</script>',1)[1])
    with patch.object(sync,'BOARD',board), patch.object(sys,'argv',['sync.py','--update-links']), \
            patch.object(links,'fetch',return_value=dict(jobs=[candidate])) as fetch, \
            contextlib.redirect_stdout(io.StringIO()):
        sync.main()
        first=board.read_bytes()
        sync.main()
        assert first==board.read_bytes() and fetch.call_count==1
    updated=sync.read_board(board.read_text())
    card=updated['jobs'].pop()
    feed['jobs'].pop()
    assert updated==feed
    assert card['id']==job['id'] and card['url']==direct and card['source']==job['url']
    assert card['sourceId']==source and 'via' not in card and card['label']=='Jobright'
print('PASS employer link matching, ambiguous jobs, offline fallback and idempotent backfill.')
