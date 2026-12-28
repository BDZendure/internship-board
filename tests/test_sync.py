from pathlib import Path
from tempfile import TemporaryDirectory
import json
import time
from unittest.mock import patch
import sync
import sys

sample=dict(company='Google',title='Software Engineer Intern - Summer 2027',qualifications='Currently pursuing a BS in Computer Science',location='Chicago, IL',id='f'*24,postedDate=int(time.time()*1000))
def tier(**changes):
    row=sync.classify(dict(sample,**changes),sync.prefs())
    return None if not row else row['tier']

assert tier()==0 and tier(company='Jane Street')==0 and tier(company='Capital One')==1
assert tier(company='McDonald’s',industry=['Software'],companySize='10001+') is None
assert tier(company='Unknown Startup',industry=['Software'],companySize='1-10') is None
assert tier(company='Some Corp',industry=['Retail'],companySize='10001+') is None
assert tier(qualifications='')==2 and tier(title='Software Developer Intern 2027')==2
for value in ['MS or PhD student', 'Enrolled in a graduate degree program', 'Currently pursuing an M.S. degree or a Ph.D.', 'PhD in Computer Science']:
    assert tier(qualifications=value) is None, value
for value in ['Software Engineering Intern Summer 2026','Software Intern Spring 2027','Staff Software Engineer','Software Intern Summer 2027 (PhD)']:
    assert tier(title=value) is None, value
with TemporaryDirectory() as d:
    board=Path(d)/'Internships.html'
    source=(Path(__file__).parent/'preview/Internships.html').read_text()
    board.write_text(source)
    feed=sync.read_board(source)
    now=time.time()
    row=dict(sample,qualifications='BS student </script><script>alert(1)</script>')
    f,added=sync.write_feed(board,{'a':row,'b':dict(row,id='e'*24)},now,[])
    assert len(added)==1 and str(added[0]['id'])=='intern-'+'f'*24
    assert '</script><script>alert(1)' not in board.read_text()
    assert board.read_text().split(sync.START)[1].split('</script>',1)[1]==source.split(sync.START)[1].split('</script>',1)[1]
    assert f['jobs'][:-1]==feed['jobs'] and f['boardId']==feed['boardId']
    f2,added=sync.write_feed(board,{'a':row},now+86400,['swe'])
    assert len(added)==0 and f2['sync']['lastSuccess']==int(now) and f2['jobs']==f['jobs']
    direct='https://job-boards.greenhouse.io/example/jobs/123'
    linked,new=sync.write_feed(board,{},now+86401,[],{row['id']:direct})
    assert not new and linked['jobs'][-1]['url']==direct
    assert linked['jobs'][-1]['source']==f['jobs'][-1]['url']
    before=board.read_bytes()
    with patch.object(sync,'BOARD',board),patch.object(sync,'listings',side_effect=ValueError('test outage')):
        try:sync.main()
        except SystemExit as e:assert 'Kept the last good board' in str(e)
        else:raise AssertionError
    assert before==board.read_bytes()
print('PASS priority, employer filters, degree and season checks, deduplication, escaping, preservation, partial and total outages.')
