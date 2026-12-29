"""Pure regression tests for native replay classification; no executable or provider is started."""
import copy
import contextlib
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import utility_replay as native


class NativeReplayTest(unittest.TestCase):
    def test_absent_comparator_does_not_accept_arbitrary_status_zero(self):
        base = dict(status=127, stdout='', stderr='command not found', files={})
        actual = dict(status=0, stdout='wrong', stderr='', files={})
        self.assertEqual(native.compare('combine', base, actual, 'builtin')[0], 'different')
        actual['stdout'] = 'beta\n'
        self.assertEqual(native.compare('combine', base, actual, 'builtin'), ('fixture-no-system-command', []))
        procps = dict(status=1, stdout='', stderr='\nUsage:\n uptime [options]\n\nFor more details see uptime(1).\n', files={})
        ours = dict(procps, stderr="uptime: couldn't get boot time\n")
        self.assertEqual(native.compare('uptime', procps, ours, 'builtin'), ('fixture-other-system-command', []))
        self.assertEqual(native.compare('uptime', procps, dict(ours, status=0), 'builtin'), ('different', ['status']))
        self.assertEqual(native.compare('not-covered', base, actual, 'builtin')[0], 'unverified-no-system-command')

    def test_marker_catches_fallback_even_if_stderr_is_redirected(self):
        expected = dict(status=0, stdout='', stderr='', files={})
        self.assertEqual(native.compare('cat', expected, expected, 'builtin', True)[0], 'not-dispatched')
        self.assertEqual(native.compare('cat', expected, expected, 'file')[0], 'not-dispatched')

    def test_incomplete_run_writes_report_and_reuses_scratch(self):
        with tempfile.TemporaryDirectory() as tmp:
            def fake_run(directory, *_args, **_kwargs):
                Path(directory, 'w').mkdir(parents=True, exist_ok=True)
                return dict(code=0, dir=directory)

            base = dict(status=0, stdout='', stderr='', files={})
            old_mask = os.umask(0o077)
            self.addCleanup(os.umask, old_mask)
            with patch.object(native.replay, 'enclose'), patch.object(native.replay, 'run', fake_run), \
                 patch.object(native.shared, 'replay', return_value=base), \
                 patch.dict(os.environ, OMB_OFFLINE='not-invoked'), \
                 patch.object(native.sys, 'argv', ['utility_replay.py', tmp, '/not-invoked']), \
                 contextlib.redirect_stdout(io.StringIO()):
                for _ in range(2):
                    with self.assertRaises(SystemExit) as stopped:
                        native.main()
                    self.assertTrue(stopped.exception.code)
                    report = json.loads(Path(tmp, 'report.json').read_text())
                    self.assertEqual(len(report), 2 * len(set(native.shared.CASES) - native.ON_PATH))
                    self.assertTrue(all(row['outcome'] == 'incomplete' for row in report.values()))

    def test_effects_and_binary_bytes_are_exact(self):
        expected = dict(status=0, stdout='\xff\x00', stderr='', files={'a': {'mode': 0o100644, 'text': 'x'}})
        actual = copy.deepcopy(expected)
        self.assertEqual(native.compare('cat', expected, actual, 'builtin'), ('equal', []))
        actual['files']['a']['mode'] = 0o100600
        self.assertEqual(native.compare('cat', expected, actual, 'builtin'), ('different', ['files']))
        actual['stdout'] = '\ufffd\x00'
        self.assertIn('stdout', native.compare('cat', expected, actual, 'builtin')[1])


if __name__ == '__main__':
    unittest.main()
