"""Assemble a local board without fetching jobs or publishing user data."""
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

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'helpers'))
from board_status import publish, write_atomic
from read_queue import section


def data_block(name, value):
    text = json.dumps(value, ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
    return f'<script id="{name}" type="application/json">{text}</script>'


def render(feed, reports):
    src = ROOT / 'src'
    ui = (src / 'app.js').read_text(encoding='utf-8')
    for module in ('locations','materials', 'profile', 'dropdowns', 'transfer', 'screening', 'bridge', 'browser'):
        marker = f'/*{module.upper()}*/'
        if ui.count(marker) != 1:
            raise ValueError('Missing module placeholder ' + marker)
        ui = ui.replace(marker, (src / f'{module}.js').read_text(encoding='utf-8'))
    template = (src / 'shell.html').read_text(encoding='utf-8')
    css = (src / 'style.css').read_text(encoding='utf-8')
    page = template.replace('/*STYLE*/', css).replace('/*APP*/', ui)
    blocks = data_block('listings', feed) + '\n' + data_block('reports', reports)
    return page.replace('<!-- DATA -->', blocks)


def build(folder, initial=None):
    """Generate new installs or preserve the identity and contents of an existing board."""
    if folder.is_symlink():
        raise ValueError('Expected an ordinary output directory')
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd = os.open(folder, os.O_RDONLY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        board = folder / 'Internships.html'
        if board.is_symlink():
            raise ValueError('Expected an ordinary board file')
        previous = board.read_text(encoding='utf-8') if board.exists() else None
        if previous is not None:
            feed = section(previous, 'listings')
            reports = section(previous, 'reports')
        else:
            feed = dict(date=dt.date.today().isoformat(), jobs=[], boardId=secrets.token_hex(12))
            feed.update(initial or {})
            reports = {}
        if not re.fullmatch('[0-9a-f]{24}', feed['boardId']) or not isinstance(reports, dict):
            raise ValueError('Invalid board identity or reports')
        html = render(feed, reports)
        if section(html, 'listings') != feed or section(html, 'reports') != reports:
            raise ValueError('Data did not round-trip through the board template')
        subprocess.run(['node', str(ROOT / 'scripts/init-key.cjs'), str(folder)], check=True)
        prefs = folder / 'Ranking.json'
        if not prefs.exists():
            write_atomic(prefs, (ROOT / 'config/Ranking.example.json').read_text(encoding='utf-8'))
        rubric = folder / 'Ranking.md'
        if not rubric.exists():
            write_atomic(rubric, (ROOT / 'config/Ranking.md').read_text(encoding='utf-8'))
        for name in ('public_url.py', 'employer_links.py', 'link_review.py', 'sync.py', 'review.py', 'eligibility.py', 'read_queue.py', 'open_materials.cjs', 'board_status.py', 'queue_mcp.py', 'Browser.md'):
            write_atomic(folder / name, (ROOT / 'helpers' / name).read_text(encoding='utf-8'))
        write_atomic(board, html, previous)
        publish(board, html, reports)
        return feed
    finally:
        os.close(fd)


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--mac', action='store_true', help='Also compile the local macOS app')
    args = cli.parse_args()
    if args.mac and sys.platform != 'darwin':
        cli.error('The native build needs macOS. Omit --mac for a local HTML board on Linux.')
    output = ROOT / 'outputs'
    feed = build(output)
    print(f"Built {output / 'Internships.html'} with {len(feed['jobs'])} listings.")
    if args.mac:
        subprocess.run(['bash', str(ROOT / 'macos/build.sh'), feed['boardId']], check=True)
    if not feed['jobs']:
        print('Run python3 outputs/sync.py to fetch listings, or use Add role.')
