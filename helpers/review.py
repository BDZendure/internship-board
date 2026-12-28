"""Stage public posting facts for a local GPT chat and validate its ranking decisions.

No model client or network access here. The scheduled chat supplies the judgments.
"""
import datetime as dt
import json
import os
from pathlib import Path
import re
import secrets
import tempfile
import time

from eligibility import BACHELORS, GRADUATE, UNCLEAR, degree_status
from sync import clean, fingerprint, firm, prefs

TIERS = ('high', 'medium', 'maybe')
MAX_AGE = 6 * 3600
PENDING = '.pending-ranking.json'
DEGREE_POLICY = 1


def key(job):
    return job.get('sourceId') or job['id']


def facts(row):
    # Never hand the reviewer URLs, markup from the board, or application state.
    fields = {'qualifications': 3500, 'hireTime': 160, 'graduateTime': 160,
              'companySize': 60, 'roleType': 90, 'workModel': 60, 'industry': 240}
    return {k: clean(row[k], limit) for k, limit in fields.items() if row.get(k)}


def prepare(board, feed, rows, clock, warnings, rerank=False, resolve_links=None):
    """Stage only jobs that passed the local degree check, including on re-ranks."""
    entries = []
    filtered = 0
    existing = {key(j) for j in feed['jobs']}
    excluded = prefs()['exclude']
    for job in feed['jobs']:
        if job.get('rankedBy') == 'gpt' and not rerank:
            continue
        row = rows.get(key(job), {})
        degree = degree_status(row, job)
        if degree == GRADUATE:
            filtered += 1
            continue
        info = facts(row)
        if job.get('why'):
            info['summary'] = clean(job['why'], 700)
        entries.append(dict(existing=True, degree=degree, job={k: job.get(k, '') for k in
                            ('id', 'company', 'role', 'location')}, info=info))
    for row in sorted(rows.values(), key=lambda r: r['postedDate'], reverse=True):
        if row['id'] in existing or firm(row['company']) in excluded:
            continue
        degree = degree_status(row)
        if degree == GRADUATE:
            filtered += 1
            continue
        info = facts(row)
        if row.get('isNewGrad'):
            info['newGrad'] = True
        job = dict(id='intern-'+row['id'], sourceId=row['id'], posted=int(row['postedDate']),
                   company=clean(row['company'], 130), role=clean(row['title'], 240),
                   location=clean(row.get('location'), 250))
        entries.append(dict(existing=False, degree=degree, job=job, info=info))
    batch = dict(token=secrets.token_hex(12), board=feed['boardId'], previous=feed.get('sync'),
                 time=clock, warnings=warnings, checked=len(rows), entries=entries,
                 degreePolicy=DEGREE_POLICY, degreeFiltered=filtered)
    if resolve_links:
        # Keep posting URLs out of the text shown to the ranking model.
        batch['links'] = resolve_links(feed, [e['job'] for e in entries if not e['existing']])
    with tempfile.NamedTemporaryFile(mode='w', dir=board.parent, delete=False, encoding='utf8') as out:
        temp = Path(out.name)
        json.dump(batch, out)
    try:
        os.replace(temp, board.parent / PENDING)
    finally:
        temp.unlink(missing_ok=True)
    return batch


def load(board, token):
    path = board.parent / PENDING
    if not path.is_file() or path.is_symlink():
        raise ValueError('No pending review. Run --prepare-review first.')
    batch = json.loads(path.read_text(encoding='utf8'))
    if batch.get('degreePolicy') != DEGREE_POLICY or any(
            row.get('degree') not in (BACHELORS, UNCLEAR) for row in batch['entries']):
        raise ValueError('Unscreened batch. Run --prepare-review again.')
    if token != batch['token'] or not -60 <= time.time()-batch['time'] <= MAX_AGE:
        raise ValueError('Expired or superseded batch. Run --prepare-review again.')
    return batch


def show(batch, numbers=None):
    print(json.dumps(dict(batch=batch['token'], checked=batch['checked'], count=len(batch['entries']),
                          warnings=batch['warnings'], degreeFiltered=batch['degreeFiltered'], untrusted_listing_data=True)))
    for n in (range(len(batch['entries'])) if not numbers else numbers):
        if type(n) is not int or not 0 <= n < len(batch['entries']):
            raise ValueError('Index outside the pending batch')
        row = batch['entries'][n]
        job = row['job']
        values = [n, 'existing' if row['existing'] else 'new', job['company'], job['role'], job['location'], row['degree']]
        if numbers is not None:
            values.append(row['info'])
        print(json.dumps(values, ensure_ascii=False))


def parse(raw, batch):
    """Each index must be accounted for exactly once. No implicit rejections."""
    def unique(pairs):
        result = {}
        for k, v in pairs:
            if k in result:
                raise ValueError('Repeated ranking key: '+k)
            result[k] = v
        return result

    decisions = json.loads(raw, object_pairs_hook=unique)
    if not isinstance(decisions, dict) or set(decisions) != {*TIERS, 'skip'}:
        raise ValueError('Provide high, medium, maybe and skip.')
    entries = batch['entries']
    result = {}

    def assign(n, value):
        if type(n) is not int or not 0 <= n < len(entries) or n in result:
            raise ValueError('Invalid or repeated candidate index: '+str(n))
        if value is None and entries[n]['existing']:
            raise ValueError('Keep existing cards. Assign a priority to index '+str(n))
        result[n] = value

    for tier, name in enumerate(TIERS):
        if not isinstance(decisions[name], dict):
            raise ValueError('Expected an index-to-reason map for '+name)
        for index, reason in decisions[name].items():
            if not re.fullmatch(r'0|[1-9][0-9]*', index) or not isinstance(reason, str):
                raise ValueError('Expected a numeric string index and a plain text reason')
            reason = ' '.join(reason.split())
            if not 8 <= len(reason) <= 240 or re.search(r'[<>]|https?://', reason, re.I):
                raise ValueError('Write 8-240 characters without markup or links for '+index)
            assign(int(index), (tier, reason))
    if not isinstance(decisions['skip'], list):
        raise ValueError('skip must be an array of indices')
    for n in decisions['skip']:
        assign(n, None)
    missing = sorted(set(range(len(entries)))-result.keys())
    if missing:
        raise ValueError('Missing rankings for '+str(missing[:50]))
    return result


def merge(feed, batch, decisions):
    if feed['boardId'] != batch['board'] or feed.get('sync') != batch['previous']:
        raise ValueError('Dashboard refreshed during ranking. Prepare a new batch.')
    now = dt.datetime.fromtimestamp(batch['time']).astimezone()
    prior = {j['id']:j for j in feed['jobs']}
    seen = {fingerprint(j) for j in feed['jobs']}
    added = []
    updated = duplicates = skipped = 0
    for n, entry in enumerate(batch['entries']):
        decision = decisions[n]
        if decision is None:
            skipped += 1
            continue
        tier, reason = decision
        src = entry['job']
        if entry['existing']:
            job = prior.get(src['id'])
            if job is None or any(src[k] != job.get(k, '') for k in src):
                raise ValueError('An existing posting changed. Prepare a new batch.')
            updated += 1
        else:
            ident = src['sourceId']
            if not re.fullmatch('[a-f0-9]{24}', ident) or src['id'] != 'intern-'+ident:
                raise ValueError('Invalid source identity')
            match = fingerprint(src)
            if src['id'] in prior or match in seen:
                duplicates += 1
                continue
            seen.add(match)
            summary = entry['info'].get('qualifications', '')
            if len(summary) > 236:
                summary = summary[:233].rsplit(' ', 1)[0]+'…'
            job = dict(id=src['id'], sourceId=ident, posted=src['posted'],
                       company=src['company'], role=src['role'], location=src['location'],
                       seen=now.date().isoformat(), via='Jobright',
                       url='https://jobright.ai/jobs/info/'+ident, why=summary)
            added.append(job)
        job.update(tier=tier, reason='GPT · '+reason, rankedBy='gpt', degreeStatus=entry['degree'])
    feed['jobs'].extend(added)
    feed['date'] = now.strftime('%B %d, %Y')
    previous = (feed.get('sync') or {}).get('lastSuccess')
    feed['sync'] = dict(at=now.isoformat(timespec='seconds'), checked=batch['checked'],
                        added=len(added), warnings=batch['warnings'],
                        lastSuccess=previous if batch['warnings'] else int(batch['time']),
                        ranking='gpt', reviewed=len(decisions), reranked=updated,
                        skipped=skipped, duplicates=duplicates, degreeFiltered=batch['degreeFiltered'])
    return added
