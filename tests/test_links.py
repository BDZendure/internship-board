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

# The GPT pass runs after the normal refresh. It must work on previously
# ranked cards without staging another review or changing the sync receipt.
def run_links(board, *args, body=None):
    buf = io.StringIO()
    with patch.object(sync, 'BOARD', board), patch.object(sys, 'argv', ['sync.py', *args]), \
            patch.object(sys, 'stdin', io.StringIO(json.dumps(body))), contextlib.redirect_stdout(buf), \
            patch.object(links, 'download', side_effect=AssertionError('network request')):
        sync.main()
    return json.loads(buf.getvalue())


with TemporaryDirectory() as d:
    board = Path(d) / 'Internships.html'
    base = sync.read_board(raw)
    def card(n, **attrs):
        ident = str(n)*24
        return dict(dict(id='intern-'+ident, sourceId=ident, via='Jobright', url=links.JOBRIGHT+ident,
                         company='Lockheed Martin', role='Software Engineering Intern - Summer 2027',
                         location='Littleton, CO', why='Experience with Go, Python and C++.', rankedBy='gpt',
                         tier=1, degreeStatus='bachelors', reason='GPT · Software role.', notes='private note'), **attrs)
    base['jobs'] = [card(1), card(2, role='AI Factory Apps team-Intern', location='United States',
                                  degreeStatus='unclear', why='Agent development and Rust.'),
                    card(3, role='Software Engineer Intern (PhD only)'),
                    card(4, company='Point72', url=direct), card(5, company='Another firm'),
                    card(6, location='Huntsville, AL'), card(7, company='Point72', location='Boston, MA'),
                    card(8, company='Excluded Corporation'), card(9, rankedBy='rules')]
    board.write_text(head+sync.START+json.dumps(base)+'</script>'+tail.split('</script>',1)[1])
    before = board.read_bytes()
    result = run_links(board, '--link-candidates', '--company', 'Lockheed Martin')
    assert board.read_bytes() == before
    assert result['untrusted_listing_data'] and len(result['candidates']) == 3
    assert all(x not in json.dumps(result) for x in ('private note', 'https://', 'PhD only', 'Another firm'))
    keys = {c['location']: c['key'] for c in result['candidates']}
    with patch.object(sync, 'prefs', return_value={'exclude': {'excluded'}}):
        exposed=run_links(board,'--link-candidates')['candidates']
        assert len(exposed)==5 and all(c['company']!='Excluded Corporation' for c in exposed)
    lm = 'https://lockheedmartin.eightfold.ai/careers/job/'
    public = dict(company='Lockheed Martin', title='Software Engineer Intern - Summer 2027',
                  locations=['Littleton, CO'], url=lm+'111111111111')
    def proposal(place, *postings):
        return dict(key=keys[place], postings=list(postings))

    def submit(*rows):
        return run_links(board, '--apply-links', body=list(rows))

    # The board trusts GPT's match, including unknown sites, tenant aliases,
    # alternate job titles and locations formatted differently by the employer.
    for url in (None, '', 42, 'javascript:alert(1)', 'file:///tmp/example', 'http://example.org/job',
                'https://', 'https://example.org@other.example/job', 'https://localhost/job',
                'https://127.0.0.1/job', 'https://jobs.example.org/a\nb'):
        assert not submit(proposal('Littleton, CO', dict(public, url=url)))['updated']
    for invalid in [[], [None], [{}], [public, None]]:
        assert not submit(proposal('Littleton, CO', *invalid))['updated']
    assert not submit(proposal('Littleton, CO',dict(url=direct.replace('job-boards.', 'boards.')+'?utm_source=test')))['updated']
    custom = 'https://jobs.new-employer.example/position?jobId=5678&lang=en'
    assert not submit(proposal('Littleton, CO',dict(url=custom)),proposal('Huntsville, AL',dict(url=custom)))['updated']
    assert not submit(proposal('Littleton, CO',public),proposal('Littleton, CO',public))['updated']
    assert not submit(proposal('Littleton, CO',public),proposal('Huntsville, AL',dict(public,locations=['Huntsville, AL'])))['updated']
    assert before==board.read_bytes()
    remote = dict(public, title='AI Factory Apps Team Intern', locations=['Remote, US'], url=lm+'222222222222')
    al = dict(public, locations=['Huntsville, AL'], url=lm+'333333333333')
    decisions=[proposal('United States',remote),proposal('Huntsville, AL',al,dict(al,url=lm+'444444444444')),
               proposal('Littleton, CO', dict(public,title='Summer 2027 SWE Intern'))]
    result=submit(*decisions)
    assert result['updated']==2 and result['rejected']==1
    saved=board.read_bytes()
    assert not submit(*decisions)['updated'] and board.read_bytes()==saved
    result=sync.read_board(saved.decode())
    for idx,url in enumerate([public['url'],remote['url']]):
        old=base['jobs'][idx]
        old.update(source=old['url'],url=url,label='Jobright')
        del old['via']
    assert result==base
    assert saved.split(sync.START.encode())[1].split(b'</script>',1)[1]==before.split(sync.START.encode())[1].split(b'</script>',1)[1]
    # A new refresh invalidates old research even if the title stayed the same.
    sync.commit(board,lambda feed: feed['sync'].update(at='2026-12-25T00:00:00Z'))
    assert not submit(proposal('Huntsville, AL',al))['updated']
    remaining=run_links(board,'--link-candidates')['candidates']
    boston=next(c for c in remaining if c['company']=='Point72')
    assert not submit(dict(key=boston['key'],postings=[dict(public,company='Point72',locations=['Boston, MA'],url=direct)]))['updated']
    assert submit(dict(key=boston['key'],postings=[dict(public,company='Point72',locations=['Boston, MA'],url=direct+'4')]))['updated']==1

    # GPT has compared these equivalent postings. Keep the lowest employer ID
    # regardless of order and reserve every destination in the group.
    keys['Huntsville, AL']=next(c['key'] for c in remaining if c['location']=='Huntsville, AL')
    first = dict(al, requisitionId='10', datePosted='2026-12-16', work='Space, software engineering',
                 qualifications='CS or aerospace, C++ or Python', terms='Onsite, interim Secret, $20-28/hr')
    second = dict(url=custom, requisitionId='9')
    unchanged = board.read_bytes()
    for invalid in [al, dict(second, requisitionId=''), dict(second, url=first['url']),
                    dict(second, requisitionId='10'), dict(second, url=direct), dict(second, url=remote['url'])]:
        assert not submit(proposal('Huntsville, AL', first, invalid))['updated']
    assert board.read_bytes()==unchanged
    for order in [(first, second), (second, first)]:
        board.write_bytes(unchanged)
        assert submit(proposal('Huntsville, AL', *order))=={'updated':1,'rejected':0}
        resolved = sync.read_board(board.read_text())['jobs'][5]
        assert resolved['url']==second['url']
        assert resolved['source']==links.JOBRIGHT+'6'*24 and 'terms' not in resolved
        assert not submit(proposal('Huntsville, AL', *order))['updated']

    base['jobs'] = [card(1, company='Amazon', location='Seattle, WA'), card(2, company='DoorDash'),
                    card(3, company='Example'), card(4, company='Another firm')]
    board.write_text(head+sync.START+json.dumps(base)+'</script>'+tail.split('</script>',1)[1])
    current = {c['company']:c['key'] for c in run_links(board,'--link-candidates')['candidates']}
    amazon = 'https://www.amazon.jobs/en/jobs/1234567/software-development-engineer-intern'
    doordash = 'https://job-boards.greenhouse.io/doordashusa/jobs/12345'
    proposals = [dict(key=current['Amazon'], postings=[dict(url=amazon)]),
                 dict(key=current['DoorDash'], postings=[dict(company='DoorDash USA', title='SWE Intern',
                      locations=['Denver Metropolitan Area'], url=doordash)]),
                 dict(key=current['Example'], postings=[dict(url=custom)])]
    assert submit(*proposals)=={'updated':3,'rejected':0}
    saved = board.read_bytes()
    assert not submit(dict(key=current['Another firm'], postings=[dict(url=custom)]))['updated']
    assert board.read_bytes()==saved
    for old, url in zip(base['jobs'], [amazon, doordash, custom]):
        old.update(source=old['url'],url=url,label='Jobright')
        del old['via']
    assert sync.read_board(saved.decode())==base
    assert submit(dict(key=current['Another firm'], postings=[dict(url=custom.replace('5678','9012'))]))['updated']==1
    assert not run_links(board, '--link-candidates')['candidates']
    # The independent feed path still treats unreviewed catalog links as untrusted.
    assert not links.apply([dict(job)], {source:amazon})
print('PASS GPT links across public sites, aliases, equivalent requisitions, duplicates and stale updates.')
