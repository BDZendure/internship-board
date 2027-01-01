"""Match public job listings locally. Only request fixed indexes and validated employer paths."""
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import html
import json
import re
import subprocess
import sys
from urllib.parse import urlsplit

JOBRIGHT = 'https://jobright.ai/jobs/info/'
CATALOG = 'https://raw.githubusercontent.com/SimplifyJobs/Summer2027-Internships/dev/.github/scripts/listings.json'
BOARDS = {
    'greenhouse': ('https://boards-api.greenhouse.io/v1/boards/{}/jobs', {
        'point72': 'point72', 'towerresearchcapital': 'towerresearchcapital',
        'scale': 'scaleai', 'addepar': 'addepar1', 'xantium': 'xantium',
        'fiverings': 'fiveringsllc', 'ziprecruiter': 'ziprecruiter', 'twitch': 'twitch',
        'dvtrading': 'dvtrading', 'gardacapitalpartners': 'gardacp', 'sambanova': 'sambanovasystems',
    }),
    'ashby': ('https://api.ashbyhq.com/posting-api/job-board/{}', {
        'skydio': 'skydio', 'semgrep': 'semgrep', 'ramp': 'ramp',
        'rivianandvolkswagengrouptechnologies': 'rivianvw.tech',
    }),
    'lever': ('https://api.lever.co/v0/postings/{}?mode=json', {'palantirtechnologies': 'palantir'}),
}


def posting_url(url):
    """Canonicalize unreviewed index results from known portals."""
    if not isinstance(url, str) or not re.fullmatch(r'https://[a-z0-9.-]+/[A-Za-z0-9._~/%+()-]+(?:\?[^\s#]*)?', url):
        return ''
    host, path, query = urlsplit(url)[1:4]
    if '..' in path or re.search(r'%(?:2e|2f|5c|25)', path, re.I):
        return ''
    if host in ('boards.greenhouse.io', 'job-boards.greenhouse.io', 'job-boards.eu.greenhouse.io') and re.fullmatch(r'/[\w.-]+/jobs/\d+/?', path):
        canonical = 'job-boards.greenhouse.io' if host == 'boards.greenhouse.io' else host
        return 'https://'+canonical+path.rstrip('/')
    if host in ('jobs.ashbyhq.com', 'jobs.lever.co') and re.fullmatch(r'/[\w.-]+/[a-f0-9-]{36}(/apply|/application)?/?', path):
        return 'https://'+host+'/'+('/'.join(path.split('/')[1:3]))
    if re.fullmatch(r'[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com|wd\d+\.myworkdaysite\.com', host) and re.fullmatch(r'/.+/job/.+/[^/]+_[\w-]*\d[\w-]*', path):
        return 'https://'+host+path
    if host == 'careers.ibm.com' and path in ('/careers/JobDetail', '/en_US/careers/JobDetail') and re.fullmatch(r'jobId=\d+', query):
        return url
    if host == 'careers.point72.com' and path == '/CSJobDetail' and re.fullmatch(r'jobCode=CSS-\d+', query):
        return url
    paths = {
        'jobs.gem.com': r'/[\w.-]+/[\w-]{14,}',
        'careers.docusign.com': r'/(?:students/|careers-home/)?jobs/\d+',
        'careers.tiktokusds.com': r'/usds/position/\d+/detail',
        'epic.avature.net': r'/Careers/FolderDetail/[\w-]+/\d+',
        'maximus.avature.net': r'/careers/Job-Description/[\w-]+/\d+',
        'careers.twosigma.com': r'/careers/JobDetail/\d+',
        'jobs.bytedance.com': r'/en/position/\d+/detail', 'lifeattiktok.com': r'/search/\d+',
        'www.metacareers.com': r'/jobs/\d+',
        'twosigma.avature.net': r'/careers/JobDetail/\d+', 'synopsys.avature.net': r'/careers/JobDetail/\d+',
        'stmicroelectronics.eightfold.ai': r'/careers/job/\d+',
        'lockheedmartin.eightfold.ai': r'/careers/job/\d+',
        'cohnreznick.tal.net': r'/vx/lang-en-GB/mobile-0/appcentre-1/brand-4/candidate/so/pm/1/pl/2/opp/\d+-[\w-]+/en-GB',
        'icbpjb.fa.ocs.oraclecloud.com': r'/hcmUI/CandidateExperience/en/sites/LazardProfessionalCareers/job/\d+',
    }
    if host in paths and re.fullmatch(paths[host], path):
        return 'https://'+host+path
    return ''


def download(url):
    raw = subprocess.check_output(['/usr/bin/curl', '-q', '-fsS', '--compressed', '--proto', '=https',
                                   '--connect-timeout', '4', '--max-time', '12', '--max-filesize', '32000000',
                                   url], timeout=14, stderr=subprocess.DEVNULL)
    return raw


def fetch(url):
    return json.loads(download(url))


def recovered(job):
    # Retry only known employer job pages. Never follow redirects, which can
    # lead to a generic careers page or an outage notice.
    url = posting_url(job.get('source'))
    if not url.startswith(('https://careers.docusign.com/', 'https://jobs.gem.com/')):
        return ''
    try:
        page = download(url).decode('utf-8')
    except (OSError, subprocess.SubprocessError, UnicodeError):
        return ''
    # Require the posting title to reappear in page metadata.
    headings = re.findall(r'<(?:title|h1)\b[^>]*>(.*?)</(?:title|h1)>', page, re.I | re.S)
    headings += re.findall(r'<meta[^>]*property="og:title"[^>]*content="([^"]+)"', page, re.I)
    wanted = title(job['role'])
    for heading in headings:
        label = title(html.unescape(re.sub(r'<[^>]*>', '', heading)))
        if wanted and (label == wanted or label.startswith(wanted+' at ') or label.startswith(wanted+' in ')):
            return url
    return ''


def company(text):
    return re.sub('[^a-z0-9]', '', re.sub(r'\b(inc|llc|corp|ltd)\.?$', '', text.lower()))


def title(text):
    # Keep qualifiers like C++, PhD, graduation years, teams and seasons.
    return ' '.join(re.findall(r'[a-z0-9+#]+', text.lower().replace('&', ' and ')))


def city_match(location, places):
    if not isinstance(places, list) or not places:
        return False
    # Require all listed US cities. A single-city opening may be a different team.
    cities = []
    for part in location.split(';'):
        city, sep, state = part.strip().partition(',')
        state = state.strip().upper()
        if not sep or not re.fullmatch('[A-Z]{2}', state):
            continue
        cities.append((title(city), state))
    aliases = {'NYC': 'New York, NY', 'SF': 'San Francisco, CA', 'LA': 'Los Angeles, CA'}
    def matches(city, state):
        for raw in places:
            if not isinstance(raw, str):
                continue
            place = aliases.get(raw, raw).replace('D.C.', 'DC')
            for piece in re.split(r'[;/]', place):
                words = [title(re.sub(r'\s*\(HQ\)| Office$', '', x.strip())) for x in piece.split(',')]
                if city and city in words:
                    codes = re.findall(r',\s*([A-Z]{2})\b', piece)
                    if not codes or state in codes:
                        return True
        return False
    return bool(cities) and all(matches(*pair) for pair in cities)


def candidates(kind, slug, data):
    if kind == 'catalog':
        for row in data:
            if row.get('active') is True and 'Summer 2027' in row.get('terms', []):
                yield company(row['company_name']), row['title'], row['locations'], row['url']
        return
    for row in (data if kind == 'lever' else data['jobs']):
        if kind == 'greenhouse':
            url = f"https://job-boards.greenhouse.io/{slug}/jobs/{row['id']}"
            yield None, row['title'], [row['location']['name']], url
        elif kind == 'ashby':
            if row.get('isListed', True):
                places = [row['location']] + [x['location'] for x in row.get('secondaryLocations', [])]
                yield None, row['title'], places, row['jobUrl']
        else:
            yield None, row['text'], [row['categories']['location']], row['hostedUrl']


def source_id(job):
    url = job.get('url', '')
    if job.get('via') == 'Jobright' and re.fullmatch(re.escape(JOBRIGHT)+r'[a-f0-9]{24}', url):
        ident = url[len(JOBRIGHT):]
        if job.get('sourceId', ident) == ident:
            return ident


def resolve(jobs):
    """Only contact fixed indexes. A failed or ambiguous lookup leaves the source link intact."""
    retry = {}
    targets = defaultdict(list)
    for job in jobs:
        ident = source_id(job)
        if not ident:
            continue
        if job.get('label') == 'Employer posting' and job.get('source'):
            retry[ident] = job
        else:
            targets[company(job['company'])].append(job)
    if not targets and not retry:
        return {}
    requests = []
    remaining = set(targets)
    for kind, (template, companies) in BOARDS.items():
        for name in sorted(targets.keys() & companies.keys()):
            slug = companies[name]
            requests.append((kind, name, slug, template.format(slug)))
            remaining.discard(name)
    if remaining:
        requests.append(('catalog', None, None, CATALOG))

    def lookup(request):
        kind, name, slug, url = request
        matches = defaultdict(set)
        try:
            for employer, role, places, raw in candidates(kind, slug, fetch(url)):
                if not name and employer not in remaining:
                    continue
                for job in targets[name or employer]:
                    wanted = title(job['role'])
                    if kind == 'catalog':
                        wanted = re.sub(r' (summer 2027|2027 summer|2027 start|2027)$', '', wanted)
                        role_key = re.sub(r' (summer 2027|2027 summer|2027 start|2027)$', '', title(role))
                    else:
                        role_key = title(role)
                    if wanted == role_key and city_match(job['location'], places):
                        matches[source_id(job)].add(posting_url(raw))
        except (OSError, subprocess.SubprocessError, ValueError, TypeError, KeyError, AttributeError, IndexError):
            print('Direct links unavailable for '+(slug or 'the Summer 2027 catalog'), file=sys.stderr)
            return {}
        return {k: next(iter(v)) for k,v in matches.items() if len(v)==1 and '' not in v}

    with ThreadPoolExecutor(max_workers=4) as pool:
        links = {k:v for result in pool.map(lookup, requests) for k,v in result.items()}
        for ident, url in zip(retry, pool.map(recovered, retry.values())):
            if url:
                links[ident] = url
        return links


def apply(jobs, links):
    """The automatic index lookup has no GPT review. Only use known posting formats."""
    return save_links(jobs, {source: posting_url(url) for source, url in links.items()})


def destination_key(url):
    """Collapse known URL variants only for duplicate detection. Keep unknown sites intact."""
    return posting_url(url) or url


def save_links(jobs, links):
    """Store resolved destinations without rewriting employer paths or required query IDs."""
    if not links:
        return []
    used = {destination_key(j['url']) for j in jobs if j.get('url')}
    changed = []
    for job in jobs:
        ident = source_id(job)
        if not ident:
            continue
        url = links.get(ident)
        if not url or destination_key(url) in used:
            continue
        job.update(sourceId=ident, source=job['url'], label='Jobright', url=url)
        del job['via']
        used.add(destination_key(url))
        changed.append(job)
    return changed
