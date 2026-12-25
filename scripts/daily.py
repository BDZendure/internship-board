"""Optional local macOS scheduler for listings only. No ChatGPT session is required."""
import argparse
import os
from pathlib import Path
import plistlib
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
LABEL = 'local.internships.daily-refresh'
AGENT = Path.home() / 'Library' / 'LaunchAgents' / (LABEL + '.plist')
DOMAIN = 'gui/' + str(os.getuid())
SERVICE = DOMAIN + '/' + LABEL


def agent(at):
    if not re.fullmatch(r'(?:[01][0-9]|2[0-3]):[0-5][0-9]', at):
        raise ValueError('Use a 24-hour time such as 08:00.')
    hour, minute = map(int, at.split(':'))
    return {
        'Label': LABEL,
        'ProgramArguments': [sys.executable, str(ROOT / 'outputs/sync.py')],
        'WorkingDirectory': str(ROOT),
        'StartCalendarInterval': {'Hour': hour, 'Minute': minute},
        'StandardOutPath': str(ROOT / 'outputs/refresh.log'),
        'StandardErrorPath': str(ROOT / 'outputs/refresh-errors.log'),
    }


def launch(*args, check=True, quiet=False):
    return subprocess.run(['/bin/launchctl', *args], check=check,
                          capture_output=quiet).returncode


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('action', choices=['preview', 'install', 'status', 'remove'])
    cli.add_argument('--time', default='08:00', help='Daily local time (HH:MM)')
    args = cli.parse_args()
    config = agent(args.time)
    if args.action == 'preview':
        print(plistlib.dumps(config).decode())
        return
    if sys.platform != 'darwin':
        raise ValueError('This scheduler requires macOS.')
    if args.action == 'status':
        launch('print', SERVICE)
        return
    if args.action == 'install':
        if not all((ROOT / 'outputs' / f).is_file() for f in ['Internships.html', 'sync.py']):
            raise ValueError('Build this checkout before installing.')
        if AGENT.is_symlink() or AGENT.exists() or launch('print', SERVICE, check=False, quiet=True) == 0:
            raise ValueError('A daily LaunchAgent already exists. Check its status before making changes.')
        AGENT.parent.mkdir(parents=True, exist_ok=True)
        with AGENT.open('xb') as f:
            plistlib.dump(config, f)
        try:
            launch('bootstrap', DOMAIN, str(AGENT))
        except (OSError, subprocess.CalledProcessError):
            AGENT.unlink()
            raise
        print('Scheduled listing refresh at', args.time, 'local time.')
    elif args.action == 'remove':
        if AGENT.is_symlink() or not AGENT.is_file():
            raise ValueError('No regular LaunchAgent file found for this board.')
        saved = plistlib.loads(AGENT.read_bytes())
        if saved.get('Label') != LABEL or saved.get('WorkingDirectory') != str(ROOT):
            raise ValueError('This LaunchAgent belongs to a different checkout.')
        if launch('print', SERVICE, check=False, quiet=True) == 0:
            launch('bootout', SERVICE)
        AGENT.unlink()
        print('Removed this checkout’s daily refresh.')


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, subprocess.CalledProcessError) as exc:
        raise SystemExit(str(exc))
