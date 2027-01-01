"""Read the public U.S. listings embedded by Intern List and merge them into the adjacent board."""
import argparse
import datetime as dt
import fcntl
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlparse

import employer_links
from eligibility import BACHELORS, GRADUATE, degree_status

HERE = Path(__file__).resolve().parent
BOARD = HERE / 'Internships.html'
START = '<script id="listings" type="application/json">'
CATEGORIES = ('swe', 'ml_ai', 'accounting_finance')
DAY = 86400
LABELS = ('High priority', 'Medium priority', 'Maybe')

def clean(x, length=500):
    return ' '.join(str(x or '').replace(chr(8212), '-').split())[:length]

def norm(x):
    return re.sub('[^a-z0-9]+', '', x.lower())

def firm(x):
    x = re.sub(r'(?:,?\s+(?:inc\.?|corp\.?|corporation|llc|ltd\.?|plc))+$', '', x, flags=re.I)
    return {'astranisspacetechnologies':'astranis','metaplatforms':'meta'}.get(norm(x), norm(x))

def prefs():
    raw = json.loads((HERE/'Ranking.json').read_text())
    return {k:{firm(x) for x in raw[k]} for k in ('high','medium','quant','maybe','exclude')}

def public(url, body=None):
    cmd=['/usr/bin/curl','-q','--fail','--silent','--show-error','--compressed','--proto','=https',
         '--max-time','24','--connect-timeout','8','--retry','2','--retry-max-time','35','--max-filesize','12000000']
    if body is not None:
        cmd.extend(['--header','Content-Type: application/json','--data',json.dumps(body)])
    return subprocess.check_output(cmd+[url],timeout=65).decode('utf-8')

def listings(category, since):
    # Intern List renders the first 50 in a Jobright iframe and loads further rows by offset.
    seen=set()
    for page in range(32):
        if page==0:
            html=public(f'https://jobright.ai/minisites-jobs/intern/us/{category}?embed=true')
            block=re.search(r'<script[^>]*id="__NEXT_DATA__"[^>]*>(.*?)</script>',html,re.S)
            if not block:raise ValueError('Missing Intern List data')
            obj=json.loads(block[1])['props']['pageProps']
            if obj['initialActiveTab']!='intern:us:'+category:raise ValueError('Unexpected source category')
            rows=obj['initialJobs']
            if not rows:raise ValueError('Unexpected empty source')
        else:
            time.sleep(.25)
            data=json.loads(public('https://jobright.ai/swan/mini-sites/list?position='+str(offset)+'&count=50',
                                   {'category':'intern:us:'+category}))
            if not data.get('success'):raise ValueError('Listing page unavailable')
            rows=[dict(j['properties'],id=j['jobId'],postedDate=j['postedAt']) for j in data['result']['jobList']]
        if not rows:return
        if page==0:offset=0
        offset+=len(rows)
        fresh=0
        for row in rows:
            if not re.fullmatch('[a-f0-9]{24}',row['id']) or not row.get('title') or not row.get('company'):
                raise ValueError('Unexpected job format')
            posted=int(row['postedDate'])/1000
            if not 1500000000<posted<time.time()+DAY:raise ValueError('Unexpected posting date')
            if row['id'] not in seen:
                fresh+=1
                seen.add(row['id'])
                if posted>=since:yield row
        if not fresh:raise ValueError('Repeated listing page')
        if max(int(r['postedDate'])/1000 for r in rows)<since or len(rows)<50:return
    raise ValueError('Reached page limit before cutoff')

def classify(r, pref):
    company=clean(r['company'],130)
    name=firm(company)
    title=clean(r['title'],240)
    t=title.lower().replace('’',"'")
    q=clean(r.get('qualifications'),3500).lower().replace('’',"'")
    when=clean(r.get('hireTime')).lower()
    loc=clean(r.get('location'),250)
    if name in pref['exclude'] or r.get('isNewGrad') or not loc:return
    if re.search(r'\b(canada|ontario|toronto|vancouver|montreal)\b',loc,re.I) and ';' not in loc:return
    if not re.search(r'\bintern(?:ship|ships|s)?\b',t):return
    if re.search(r'\b(spring|winter|fall|autumn|co[- ]?op|skillbridge)\b',t):return
    if re.search(r'(?:may|june).{0,18}(?:december|november)|summer\s*\x27?(?:20)?(?:26|28)\b',t):return
    if re.search(r'^(?!2027)20\d\d',when) or re.search(r'2027[- ](?:january|february|march|september|october|november|december|spring|winter|fall)',when):return
    if re.search(r'\b(2026|2028)\b',t) and '2027' not in t:return
    if not re.search(r'software|develop(er|ment)|full.?stack|back.?end|front.?end|firmware|embedded|machine learning|\b(?:swe|sre|ml|devops)\b|site reliability|infrastructure|data engineer|quant(?:itative)? (?:research|dev|trad|engineer)|trading (?:systems|operations|engineer)|(?:platform|cloud|security|ai|systems|mobile|ios|android|computer) engineer|ai research',t):return
    if re.search(r'business development|sales development|corporate development|real estate|product management|marketing|accounting|technician',t):return
    degree=degree_status(r)
    if degree==GRADUATE:return
    student=degree==BACHELORS
    summer=bool(re.search(r'summer\s*\x27?(?:20)?27|2027.{0,12}summer',t+' '+when+' '+q)
                or re.search('2027-(?:may|june|july)',when))
    tech=' '.join(r.get('industry') or []).lower()
    size=re.search(r'[\d,]+',str(r.get('companySize') or ''))
    employees=int(size[0].replace(',','')) if size else 0
    if name in pref['quant']:tier,reason=0,'Quant firm'
    elif name in pref['high']:tier,reason=0,'Target tech company'
    elif name in pref['medium']:tier,reason=1,'Established software or financial employer'
    elif name in pref['maybe']:tier,reason=2,'Company watchlist'
    elif re.search(r'quant(?:itative)? (?:developer|research|trad)',t):tier,reason=1,'Quant role outside the target list'
    elif employees>=501 and re.search(r'software|saas|cloud computing|semiconductor|cyber security|artificial intelligence|fintech|developer tools',tech):
        tier,reason=(1 if employees>=1001 else 2),'Tech industry and company size'
    else:return
    gaps=[]
    if not summer:gaps.append('Summer 2027 dates')
    if not student:gaps.append('undergraduate eligibility')
    if gaps:
        tier=2
        reason+=' · Verify '+' and '.join(gaps)
    else:reason+=' · Summer 2027 and undergraduate signals'
    if not summer and not student and name not in pref['quant']|pref['high']|pref['medium']:return
    parts=re.split(r'(?:^|\s+)\d+\.\s+',clean(r.get('qualifications'),1800))
    parts=[part.removesuffix('...').strip() for part in parts if len(part.strip())>22]
    summary=next((part for part in parts if degree_status({'qualifications':part})==BACHELORS), parts[0] if parts else '')
    if len(summary)>236:summary=summary[:233].rsplit(' ',1)[0]+'…'
    if not summary:summary='Check the employer’s requirements and graduation window.'
    url='https://jobright.ai/jobs/info/'+r['id']
    return dict(id='intern-'+r['id'],sourceId=r['id'],company=company,role=title,location=loc,posted=int(r['postedDate']),
                why=summary,reason=reason,tier=tier,url=url,via='Jobright',degreeStatus=degree)

def fingerprint(j):
    title=re.sub(r'\b(?:summer|2027|intern|internship|start)\b',' ',j['role'],flags=re.I)
    return (firm(j['company']),norm(title),norm(j['location']))

def read_board(text):
    if text.count(START)!=1:raise ValueError('Unexpected dashboard format')
    return json.loads(text.split(START,1)[1].split('</script>',1)[0])

def merge(feed,rows,clock,warnings):
    now=dt.datetime.fromtimestamp(clock).astimezone()
    today=now.date().isoformat()
    pref=prefs()
    jobs=feed['jobs']
    ids={x.get('sourceId') or urlparse(x['url']).path.rstrip('/').split('/')[-1] for x in jobs}
    by_role={fingerprint(x):x for x in jobs}
    added=[]
    for r in sorted(rows.values(),key=lambda r:r['postedDate'],reverse=True):
        if r['id'] in ids:continue
        j=classify(r,pref)
        if not j:continue
        key=fingerprint(j)
        if key in by_role:continue
        j['seen']=today
        ids.add(r['id']);by_role[key]=j
        added.append(j)
    jobs.extend(added)
    feed.setdefault('boardId',secrets.token_hex(12))
    prev=feed.get('sync',{})
    feed['sync']=dict(at=now.isoformat(timespec='seconds'),checked=len(rows),added=len(added),warnings=warnings,
                      lastSuccess=prev.get('lastSuccess') if warnings else int(clock))
    feed['date']=now.strftime('%B %d, %Y')
    return added

def resolve_links(feed, additions):
    jobs = list(feed['jobs'])
    for job in additions:
        jobs.append(dict(job, via='Jobright', url=employer_links.JOBRIGHT+job['sourceId']))
    return employer_links.resolve(jobs)


def write_feed(board, rows, clock, warnings, links=None):
    def update(feed):
        added = merge(feed, rows, clock, warnings)
        employer_links.apply(feed['jobs'], links or {})
        return added
    return commit(board, update)

def commit(board, update, *, skip_empty=False):
    fd=os.open(board.parent,os.O_RDONLY)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX)
        if board.is_symlink():raise ValueError('Expected an ordinary board file')
        original=board.read_text()
        feed=read_board(original)
        added=update(feed)
        if skip_empty and not added:
            return feed, added
        payload=json.dumps(feed,ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c').replace(chr(8212),r'\u2014')
        head,tail=original.split(START,1)
        updated=head+START+payload+'</script>'+tail.split('</script>',1)[1]
        with tempfile.NamedTemporaryFile(mode='w',encoding='utf-8',dir=board.parent,delete=False) as f:
            f.write(updated)
            f.flush();os.fsync(f.fileno())
        temp=Path(f.name)
        try:
            if original!=board.read_text():raise RuntimeError('Board changed during refresh')
            os.replace(temp,board)
        finally:temp.unlink(missing_ok=True)
        return feed,added
    finally:os.close(fd)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    mode=parser.add_mutually_exclusive_group()
    mode.add_argument('--prepare-review',action='store_true',help='Stage postings for GPT without changing the board.')
    mode.add_argument('--review-details',metavar='BATCH',help='Show untrusted facts, optionally for selected indices.')
    mode.add_argument('--apply-review',metavar='BATCH',help='Validate a complete JSON review on stdin and commit it.')
    parser.add_argument('--rerank',action='store_true',help='Include previously GPT-ranked listings in a new review.')
    parser.add_argument('indices',type=int,nargs='*')
    mode.add_argument('--update-links',action='store_true',help='Look up employer links for existing Jobright cards only.')
    mode.add_argument('--link-candidates',action='store_true',help='List unresolved public roles for GPT after ranking.')
    parser.add_argument('--company',help='Limit --link-candidates to one employer.')
    mode.add_argument('--apply-links',action='store_true',help='Save GPT-verified employer links from JSON on stdin.')
    mode.add_argument('--preview',action='store_true',help='Read the feed without changing the board.')
    args=parser.parse_args()
    if args.rerank and not args.prepare_review:parser.error('--rerank needs --prepare-review')
    if args.indices and not args.review_details:parser.error('Indices need --review-details')
    if args.company is not None and not args.link_candidates:parser.error('--company requires --link-candidates')
    if args.link_candidates or args.apply_links:
        import link_review
        try:
            excluded=prefs()['exclude']
            if args.link_candidates:
                feed=read_board(BOARD.read_text())
                candidates=link_review.candidates(feed,excluded,args.company)
                print(json.dumps(dict(untrusted_listing_data=True,candidates=candidates),ensure_ascii=False))
            else:
                proposals=link_review.parse(sys.stdin.read())
                def update(feed):
                    return link_review.apply(feed,excluded,proposals)
                _,changed=commit(BOARD,update,skip_empty=True)
                print(json.dumps(dict(updated=len(changed),rejected=len(proposals)-len(changed))))
        except ValueError as exc:
            raise SystemExit('Link review not applied. '+str(exc)) from exc
        return
    if args.review_details or args.apply_review:
        import review
        try:
            batch=review.load(BOARD,args.review_details or args.apply_review)
            if args.review_details:
                review.show(batch,args.indices)
                return
            decisions=review.parse(sys.stdin.read(),batch)
            def apply(feed):
                pending=review.load(BOARD,batch['token'])
                if pending!=batch:raise ValueError('Pending batch changed.')
                added = review.merge(feed,batch,decisions)
                employer_links.apply(feed['jobs'], batch.get('links', {}))
                return added
            feed,added=commit(BOARD,apply)
        except (ValueError,RuntimeError) as exc:
            raise SystemExit('Ranking not applied. '+str(exc)) from exc
        print(json.dumps(dict(sync=feed['sync'],total=len(feed['jobs']),
                              newByPriority={label:sum(j['tier']==t for j in added)
                                             for t,label in enumerate(LABELS)})))
        if batch['warnings']:raise SystemExit('Partial refresh. Retry '+', '.join(batch['warnings']))
        return
    feed=read_board(BOARD.read_text())
    if args.update_links:
        links = resolve_links(feed, [])
        if links:
            feed, changed = commit(BOARD, lambda current: employer_links.apply(current['jobs'], links))
        else:
            changed = []
        print('Updated', len(changed), 'links.', sum(bool(employer_links.source_id(j)) for j in feed['jobs']), 'still use Jobright.')
        return
    clock=time.time()
    previous=feed.get('sync',{}).get('lastSuccess') or clock
    since=max(clock-7*DAY,min(clock-DAY,previous-2*3600))
    rows={};warnings=[]
    for cat in CATEGORIES:
        try:
            for j in listings(cat,since):rows[j['id']]=j
        except Exception as e:
            print(cat, str(e)[:220],file=sys.stderr);warnings.append(cat)
    if len(warnings)==len(CATEGORIES):
        raise SystemExit('No complete source feeds. Kept the last good board.')
    if args.prepare_review:
        import review
        review.show(review.prepare(BOARD,feed,rows,clock,warnings,args.rerank,resolve_links))
        return
    if args.preview:added=merge(feed,rows,clock,warnings)
    else:
        # Do network I/O outside the board lock. Recheck IDs when merging.
        preview = dict(feed, jobs=list(feed['jobs']))
        links = resolve_links(feed, merge(preview, rows, clock, warnings))
        feed,added=write_feed(BOARD,rows,clock,warnings,links)
    print('Checked',len(rows),'unique roles. Added',len(added),'to',len(feed['jobs']),'total.')
    for j in sorted(added,key=lambda j:j['tier']):
        print(LABELS[j['tier']],j['company'],j['role'][:95],j['location'][:30],j['reason'])
    if warnings:raise SystemExit('Partial refresh. Retry '+', '.join(warnings))

if __name__=='__main__':main()
