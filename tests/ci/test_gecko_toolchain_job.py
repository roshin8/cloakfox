"""Keep macOS build inputs, architecture and publication bound across hosts."""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = (ROOT / '.github/workflows/gecko-engine.yml').read_text()


class GeckoToolchainJob(unittest.TestCase):
    def test_linux_build_uses_source_selected_mozilla_compiler_and_sdk(self):
        job = WORKFLOW.split('\n  cross-build:\n')[1].split('\n  native-build:\n')[0]
        self.assertIn('runs-on: ubuntu-24.04', job)
        self.assertIn('BUILD_TARGET: macos,arm64', job)
        self.assertLess(job.index('make dir'), job.index('bash scripts/ci/gecko_cross.sh'))
        self.assertLess(job.index('Source-dependent Gecko regression tests'), job.index('run: make build'))
        self.assertIn('stage-package', job)
        self.assertIn('gecko_native_inputs.py pack', job)
        self.assertIn('engine_artifact.py seal --kind gecko', job)
        script = (ROOT / 'scripts/ci/gecko_cross.sh').read_text()
        for setting in ('--from-build linux64-clang', '--artifact-manifest gecko-clang-artifact.json',
                        'CC=$PWD/clang/bin/clang', 'CXX=$PWD/clang/bin/clang++',
                        'LIBCLANG_PATH=$PWD/clang/lib', 'unpack-sdk.py', 'MacOSX27.2.sdk',
                        'aarch64-apple-darwin', 'ac_add_options --enable-linker=lld'):
            self.assertIn(setting, script)
        self.assertIn('b070a3381fc960addbd3043e3871acf42be5373f34ead26f4f2b0e440707248a'
                      '7da963a7b734e226d491f6feb8dea68ad090de514e090b05c888e427eb0d1e5f', script)

    def test_mac_verifies_before_packaging_and_rechecks_mounted_dmg(self):
        job = WORKFLOW.split('\n  native-build:\n')[1].split('\n  gecko-engine-complete:\n')[0]
        self.assertIn('runs-on: macos-26', job)
        self.assertIn('needs: [resolve, cross-build]', job)
        self.assertIn('needs.cross-build.outputs.artifact-id', job)
        self.assertNotIn('make build', job)
        order = ['engine_artifact.py verify', "filter='data'", 'lipo -archs', 'org.mozilla.cloakfox',
                 'sign_canonical_gpu.py app', 'create-dmg \\', 'hdiutil attach',
                 'codesign --verify --deep --strict', 'engine_artifact.py seal', 'Publish immutable']
        positions = [job.index(label) for label in order]
        self.assertEqual(positions, sorted(positions))

    def test_cross_compile_failure_cannot_publish_or_pass_as_reuse(self):
        gate = WORKFLOW.split('\n  gecko-engine-complete:\n')[1]
        self.assertIn("needs.resolve.outputs.found == 'true' || needs.native-build.result == 'success'", gate)
        self.assertIn('engine_artifact.py verify --kind gecko', gate)
        self.assertIn('gecko-native-inputs-macos', gate)
