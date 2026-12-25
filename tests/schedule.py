"""Exercise scheduling with fake launchctl and an isolated home."""
from pathlib import Path
import plistlib
import subprocess
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

import daily

with TemporaryDirectory(prefix='example board ') as temp:
    root = Path(temp)
    daily.ROOT = root
    daily.AGENT = root / 'agents' / 'sample.plist'
    (root / 'outputs').mkdir()
    for f in ['Internships.html', 'sync.py']:
        (root / 'outputs' / f).touch()
    def invoke(*args):
        with patch.object(sys, 'argv', ['daily.py', *args]), patch.object(sys, 'platform', 'darwin'):
            daily.main()
    with patch.object(daily, 'launch', side_effect=[1, 0]) as cmd:
        invoke('install')
        assert cmd.call_args.args == ('bootstrap', daily.DOMAIN, str(daily.AGENT))
    config = plistlib.loads(daily.AGENT.read_bytes())
    assert config['StartCalendarInterval'] == {'Hour': 8, 'Minute': 0}
    assert config['ProgramArguments'] == [sys.executable, str(root / 'outputs/sync.py')]
    assert daily.agent('21:15')['StartCalendarInterval'] == {'Hour': 21, 'Minute': 15}
    for args in [('install',), ('install','--time','24:99')]:
        try:
            invoke(*args)
        except ValueError:
            pass
        else:
            raise AssertionError('Invalid or duplicate schedule was accepted.')
    with patch.object(daily, 'launch', return_value=0) as cmd:
        invoke('remove')
        assert cmd.call_args.args == ('bootout', daily.SERVICE)
    assert not daily.AGENT.exists()
    with patch.object(daily, 'launch', side_effect=[1, subprocess.CalledProcessError(1, 'test')]):
        try:
            invoke('install')
        except subprocess.CalledProcessError:
            pass
        assert not daily.AGENT.exists()
print('PASS simulated LaunchAgent install, duplicate detection, removal and failed installation cleanup.')
