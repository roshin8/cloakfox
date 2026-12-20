import importlib.util
from pathlib import Path
import datetime
import unittest

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('probe_policy', HERE / 'run_all.py')
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


class ProbeOutcomePolicy(unittest.TestCase):
    def test_shards_partition_the_full_suite_exactly_once(self):
        probes = [Path(f'probe_{n}.py') for n in range(197)]
        parts = [runner.select_shard(probes, n, 4) for n in range(1, 5)]
        self.assertEqual([len(part) for part in parts], [50, 49, 49, 49])
        self.assertCountEqual([p for part in parts for p in part], probes)
        self.assertEqual(runner.select_shard(probes, 1, 1), probes)
        for index, count in [(0, 1), (1, 0), (5, 4), (1, 198)]:
            with self.subTest(index=index, count=count), self.assertRaises(ValueError):
                runner.select_shard(probes, index, count)

    def test_diagnostic_baseline_is_separate_from_new_native_acceptance(self):
        selected = {p.name for p in runner.discover()}
        self.assertNotIn('probe_canonical_geometry_readiness.py', selected)
        self.assertIn('probe_canonical_geometry.py', selected)
        self.assertIn('probe_gpu_reference_profiles.py', selected)

    def test_inconclusive_is_failure_unless_exact_unexpired_allowance(self):
        today = datetime.date(2026, 10, 15)
        entry = {'probe': 'probe_example.py', 'platform': 'linux',
                 'reason': 'Tracked hardware limitation: fixture issue 123', 'expires': '2026-10-20'}
        self.assertFalse(runner.accept_outcome('probe_example.py', 2, [], 'linux', today))
        self.assertTrue(runner.accept_outcome('probe_example.py', 2, [entry], 'linux', today))
        self.assertFalse(runner.accept_outcome('probe_other.py', 2, [entry], 'linux', today))
        self.assertFalse(runner.accept_outcome('probe_example.py', 2, [entry], 'darwin', today))
        self.assertFalse(runner.accept_outcome('probe_example.py', 2, [entry], 'linux', datetime.date(2026, 10, 21)))
        self.assertFalse(runner.accept_outcome('probe_example.py', 1, [entry], 'linux', today))
        self.assertTrue(runner.accept_outcome('probe_example.py', 0, [], 'linux', today))

    def test_blanket_or_unexplained_allowances_are_rejected(self):
        for entry in [
            {'probe': '*', 'platform': 'linux', 'reason': 'known', 'expires': '2026-10-20'},
            {'probe': 'probe_example.py', 'platform': '*', 'reason': 'known', 'expires': '2026-10-20'},
            {'probe': 'probe_example.py', 'platform': 'linux', 'reason': '', 'expires': '2026-10-20'},
            {'probe': 'probe_example.py', 'platform': 'linux', 'reason': 'known'},
        ]:
            with self.subTest(entry=entry), self.assertRaises(ValueError):
                runner.validate_allowances([entry])

    def test_cli_records_and_rejects_inconclusive_then_accepts_exact_allowance(self):
        import contextlib
        import io
        import json
        import os
        import sys
        import tempfile
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / 'probe_example.py').write_text('print("INCONCLUSIVE missing test device"); raise SystemExit(2)')
            policy = root / 'inconclusive-allowances.json'
            policy.write_text(json.dumps({'schemaVersion': 1, 'allowances': []}))
            report = root / 'report.json'
            args = ['runner', '--retries', '0', '--report', str(report)]
            with patch.object(runner, 'HERE', root), patch.object(sys, 'argv', args), patch.dict(os.environ, {'CLOAKFOX_BIN': sys.executable}), contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(runner.main(), 1)
                self.assertFalse(json.loads(report.read_text())['results'][0]['accepted'])
                policy.write_text(json.dumps({'schemaVersion': 1, 'allowances': [{
                    'probe': 'probe_example.py', 'platform': sys.platform,
                    'reason': 'Owned fixture explicitly permits absent test device',
                    'expires': (datetime.date.today() + datetime.timedelta(days=1)).isoformat()}]}))
                self.assertEqual(runner.main(), 0)
                result = json.loads(report.read_text())['results'][0]
                self.assertTrue(result['accepted'])
                self.assertEqual(result['exitCode'], 2)
                self.assertTrue(result['allowance']['reason'])

    def test_cleanup_accepts_permission_race_only_after_group_disappears(self):
        import signal
        import tempfile
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as folder:
            probe = Path(folder) / 'probe_exit.py'
            probe.write_text('raise SystemExit(7)')
            for denied in (signal.SIGTERM, signal.SIGKILL):
                with self.subTest(denied=denied):
                    # Darwin can return EPERM during exit, then ESRCH after reaping.
                    effects = [PermissionError(), PermissionError(), ProcessLookupError()]
                    if denied == signal.SIGKILL:
                        effects.insert(0, None)
                    else:
                        effects.append(ProcessLookupError())
                    with patch.object(runner.os, 'killpg', side_effect=effects) as send:
                        code, _ = runner.run_probe(probe, timeout=2)
                    self.assertEqual(code, 7)
                    self.assertEqual([call.args[1] for call in send.call_args_list],
                                     [signal.SIGTERM, 0, 0, signal.SIGKILL] if denied == signal.SIGTERM
                                     else [signal.SIGTERM, signal.SIGKILL, 0, 0])

    def test_cleanup_does_not_hide_denied_signal_to_live_group(self):
        import tempfile
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as folder:
            probe = Path(folder) / 'probe_exit.py'
            probe.write_text('raise SystemExit(0)')
            for check in (None, PermissionError()):
                def send(pgid, sig):
                    if sig or isinstance(check, PermissionError):
                        raise PermissionError('cleanup denied')
                with self.subTest(check=check), patch.object(runner.os, 'killpg', side_effect=send):
                    with self.assertRaisesRegex(PermissionError, 'cleanup denied'):
                        runner.run_probe(probe, timeout=2)

    def test_probe_attempt_cleans_descendants_on_success_and_timeout(self):
        import os
        import signal
        import subprocess
        import sys
        import tempfile
        import time
        for finish in (True, False):
            with self.subTest(finish=finish), tempfile.TemporaryDirectory() as folder:
                root = Path(folder)
                pidfile = root / 'descendant.pid'
                # Wait for the handler so the success case actually requires SIGKILL.
                descendant = ('import os,signal,time;from pathlib import Path;'
                              'signal.signal(signal.SIGTERM,signal.SIG_IGN);'
                              f'Path({str(pidfile)!r}).write_text(str(os.getpid()));time.sleep(30)')
                probe = root / 'probe_child.py'
                probe.write_text('import subprocess,sys,time\nfrom pathlib import Path\n'
                    f'child=subprocess.Popen([sys.executable,"-c",{descendant!r}])\n'
                    f'while not Path({str(pidfile)!r}).exists(): time.sleep(.01)\n'
                    'print("partial probe output",flush=True)\n' +
                    ('raise SystemExit(0)\n' if finish else 'time.sleep(30)\n'))
                try:
                    code, output = runner.run_probe(probe, timeout=1)
                    self.assertEqual(code, 0 if finish else 3)
                    self.assertIn('partial probe output', output)
                    pid = int(pidfile.read_text())
                    # A killed orphan can briefly remain a zombie until reaped.
                    deadline = time.monotonic() + 2
                    while True:
                        state = subprocess.run(['ps','-p',str(pid),'-o','stat='], capture_output=True, text=True).stdout.strip()
                        if not state or state.startswith('Z') or time.monotonic() >= deadline:
                            break
                        time.sleep(.01)
                    self.assertTrue(not state or state.startswith('Z'), state)
                    pidfile.unlink()
                finally:
                    if pidfile.exists():
                        try: os.kill(int(pidfile.read_text()), signal.SIGKILL)
                        except ProcessLookupError: pass

    def test_probe_attempt_preserves_failure_code_and_stderr(self):
        import tempfile
        with tempfile.TemporaryDirectory() as folder:
            probe = Path(folder) / 'probe_failed.py'
            probe.write_text('import sys;print("failure detail",file=sys.stderr);raise SystemExit(7)')
            code, output = runner.run_probe(probe, timeout=2)
            self.assertEqual(code, 7)
            self.assertIn('failure detail', output)
