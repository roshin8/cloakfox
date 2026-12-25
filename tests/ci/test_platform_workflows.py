"""Guard platform scheduling and release dependency boundaries."""
import pathlib
import re
import unittest

WORKFLOWS = pathlib.Path(__file__).resolve().parents[2] / '.github/workflows'


def jobs(name):
    text = (WORKFLOWS / name).read_text()
    body = text.split('\njobs:\n', 1)[1]
    starts = list(re.finditer(r'^  ([\w-]+):\n', body, re.M))
    return {m[1]: body[m.end():starts[i + 1].start() if i + 1 < len(starts) else len(body)]
            for i, m in enumerate(starts)}


class PlatformWorkflows(unittest.TestCase):
    def test_chromium_requires_manual_opt_in_or_full_release_tag(self):
        text = (WORKFLOWS / 'build-macos.yml').read_text()
        inputs = text.split('  workflow_dispatch:', 1)[1].split('  push:', 1)[0]
        self.assertIn('gecko_only:', inputs)
        self.assertIn('type: boolean', inputs)
        self.assertIn('default: true', inputs)
        graph = jobs('build-macos.yml')
        condition = graph['chromium'].split('if: >-', 1)[1].split('needs:', 1)[0]
        self.assertEqual(
            ' '.join(condition.split()),
            "(github.event_name == 'workflow_dispatch' && !inputs.gecko_only) || "
            "(github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v') && !github.event.deleted)",
        )
        self.assertIn('needs: [build-macos, chromium]', graph['dual-engine-tests'])
        for name in ('unit-tests', 'build-macos', 'fingerprint-tests', 'release'):
            self.assertNotIn('gecko_only', graph[name])

    def test_macos_tag_release_requires_only_macos_and_shared_checks(self):
        graph = jobs('build-macos.yml')
        release = graph['release']
        needs = re.search(r'^    needs: \[(.*?)\]', release, re.M)[1]
        self.assertEqual(set(needs.replace(' ', '').split(',')), {
            'build-macos', 'fingerprint-tests', 'unit-tests', 'chromium', 'dual-engine-tests'})
        self.assertNotIn('build-linux', graph)
        self.assertNotIn('fingerprint-tests-linux', graph)
        self.assertIn('--draft --verify-tag', release)
        self.assertIn('.github/release_policy.py verify-engine', release)
        self.assertNotIn('freshness', release)

    def test_renderer_installs_pinned_auxiliary_tools_after_clang(self):
        job = jobs('gecko-engine.yml')['canonical-gpu-macos']
        clang = 'python3 "$RUNNER_TEMP/canonical-build/angle/tools/clang/scripts/update.py"'
        self.assertIn(clang + ' --package objdump', job)
        self.assertLess(job.index(clang + '\n'), job.index(clang + ' --package objdump'))
        for tool in ('clang++', 'llvm-otool', 'llvm-nm', 'llvm-strip', 'llvm-install-name-tool'):
            self.assertIn(tool, job)
        self.assertIn('test -x', job)

    def test_active_workflows_are_reachable_from_build_or_release_security(self):
        files = {p.name for p in WORKFLOWS.iterdir() if p.suffix in ('.yml', '.yaml')}
        pending = ['build-macos.yml', 'release-security.yml']
        seen = set()
        while pending:
            name = pending.pop()
            if name in seen:
                continue
            self.assertIn(name, files)
            seen.add(name)
            for job in jobs(name).values():
                pending.extend(re.findall(r'^    uses: \./\.github/workflows/([^\s]+)', job, re.M))
        self.assertEqual(files, seen)

    def test_shared_checks_are_reusable(self):
        self.assertIn('uses: ./.github/workflows/checks.yml', jobs('build-macos.yml')['unit-tests'])
        self.assertIn('workflow_call:', (WORKFLOWS / 'checks.yml').read_text())

    def test_shared_checks_use_macos_while_linux_is_deferred(self):
        shared = jobs('checks.yml')['unit-tests']
        self.assertIn('runs-on: macos-26', shared)
        self.assertNotIn('ubuntu-', shared)
        self.assertIn('brew install zstd', shared)

    def test_current_apps_rebuild_and_runtime_gates_survive_engine_reuse(self):
        chromium = jobs('chromium.yml')
        self.assertIn('uses: ./.github/workflows/chromium-engine.yml', chromium['engine'])
        self.assertIn('scripts/ci/chromium_clients.py', chromium['clients'])
        self.assertIn('needs: engine', chromium['clients'])
        self.assertIn('needs: clients', chromium['runtime'])
        self.assertNotIn('if:', chromium['clients'].split('    steps:', 1)[0])
        for probe in ('probe_fingerprint_libraries.py', 'run_engine_tests.py', 'probe_cef_isolation.py', 'probe_cef_transport.py'):
            self.assertIn(probe, chromium['runtime'])
        for workflow, job in [('chromium.yml','clients'), ('gecko-engine.yml','gecko-engine-complete')]:
            self.assertIn('merge-multiple: true', jobs(workflow)[job])
        self.assertIn("needs.native-build.result == 'success'", jobs('gecko-engine.yml')['gecko-engine-complete'])
        self.assertIn('GECKO_BUILD_SHA', jobs('build-macos.yml')['fingerprint-tests'])

    def test_macos_preserves_existing_active_run_concurrency(self):
        text = (WORKFLOWS / 'build-macos.yml').read_text()
        self.assertIn('group: browser-build-Build Cloakfox-${{ github.ref }}', text)
        self.assertIn('cancel-in-progress: false', text)


if __name__ == '__main__':
    unittest.main()
