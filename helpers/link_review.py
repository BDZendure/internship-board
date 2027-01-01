"""Public, post-ranking link review. The scheduled GPT reviewer verifies the
employer's posting. This module never visits a URL supplied by the reviewer.
"""
from collections import Counter
import hashlib
import json
import re

import employer_links as links
from eligibility import GRADUATE, degree_status
from public_url import public_application
from sync import firm


def _public(text):
    # Search terms must not carry source links, markup or tracking parameters.
    return ' '.join(re.sub(r'https?://\S+|www\.\S+|<[^>]*>', ' ', text, flags=re.I).split())


def _pending(feed, excluded, employer=None):
    counts = Counter(links.source_id(job) for job in feed['jobs'])
    for job in sorted(feed['jobs'], key=lambda j: j.get('posted') or 0, reverse=True):
        source = links.source_id(job)
        if not source or counts[source] != 1 or job.get('rankedBy') != 'gpt':
            continue
        name = links.company(job['company'])
        if not name or firm(job['company']) in excluded or (employer is not None and links.company(employer) != name):
            continue
        if job.get('degreeStatus') == GRADUATE or degree_status({}, job) == GRADUATE:
            continue
        # Bind each result to this card and refresh without exporting the board
        # ID, source URL, application state, or a mutable array index.
        public = {k: _public(job.get(k, '')) for k in ('company', 'role', 'location', 'why')}
        identity = [feed['boardId'], feed.get('sync'), job['id'], source, public]
        key = hashlib.sha256(json.dumps(identity, sort_keys=True).encode()).hexdigest()[:24]
        yield dict(key=key, **public), source


def candidates(feed, excluded, employer=None):
    return [row for row, _ in _pending(feed, excluded, employer)]


def parse(text):
    def unique(pairs):
        obj = dict(pairs)
        if len(obj) != len(pairs):
            raise ValueError('Duplicate JSON field')
        return obj

    rows = json.loads(text, object_pairs_hook=unique)
    if not isinstance(rows, list):
        raise ValueError('Expected a list of employer matches')
    for row in rows:
        if (not isinstance(row, dict) or set(row) != {'key', 'postings'} or
                not isinstance(row['key'], str) or not isinstance(row['postings'], list)):
            raise ValueError('Each result needs a key and a list of postings')
    return rows


def _requisition_order(value):
    # Natural order for both 9 vs 10 and R9 vs R10. Do not order by portal URL.
    return tuple(int(part) if i % 2 else part for i, part in enumerate(re.split(r'([0-9]+)', value.casefold())))


def _choose(postings):
    """GPT decides equivalence. For a group only the employer IDs determine order."""
    if not postings or any(not isinstance(p, dict) or not public_application(p.get('url')) for p in postings):
        return None
    if len(postings) == 1:
        return postings[0]['url']
    ids = [p.get('requisitionId') for p in postings]
    if any(not isinstance(i, str) or not i.strip() or len(i) > 256 for i in ids):
        return None
    order = [_requisition_order(i.strip()) for i in ids]
    if len(set(order)) != len(order):
        return None
    return postings[order.index(min(order))]['url']


def apply(feed, excluded, proposals):
    """Use the reviewer's matches, protecting stale cards and duplicate destinations."""
    pending = {card['key']: source for card, source in _pending(feed, excluded)}
    counts = Counter(row['key'] for row in proposals)
    matches = {}
    destinations = Counter(links.destination_key(job.get('url')) for job in feed['jobs'])
    for row in proposals:
        key = row['key']
        if key not in pending or counts[key] != 1:
            continue
        url = _choose(row['postings'])
        if url:
            alternatives = [links.destination_key(p['url']) for p in row['postings']]
            destinations.update(alternatives)
            matches[pending[key]] = url, alternatives
    unique = {source: url for source, (url, alternatives) in matches.items()
              if all(destinations[u] == 1 for u in alternatives)}
    return links.save_links(feed['jobs'], unique)
