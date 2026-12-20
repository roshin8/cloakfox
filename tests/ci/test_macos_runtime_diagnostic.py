"""Guard the hosted graphics diagnostic and its verified app inputs."""
from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[2]


class MacDiagnosticTests(unittest.TestCase):
    def test_runtime_diagnostic_uses_the_verified_dmg(self):
        workflow = (ROOT / '.github/workflows/build-macos.yml').read_text()
        runtime = workflow.split('  fingerprint-tests:', 1)[1].split('\n  unit-tests:', 1)[0]
        self.assertIn('runs-on: macos-26', runtime)
        self.assertIn('needs: build-macos', runtime)
        self.assertIn('name: cloakfox-macos-arm64', runtime)
        self.assertIn('GECKO_BUILD_SHA: ${{ needs.build-macos.outputs.producer-sha }}', runtime)
        signature = runtime.index('codesign --verify --deep --strict')
        diagnostic = runtime.index('scripts/ci/native_cgl_diagnostic.c')
        self.assertLess(signature, diagnostic)
        self.assertLess(diagnostic, runtime.index('tests/fingerprint/run_all.py'))
        self.assertNotIn('webgl.forbid-software', runtime)
        self.assertNotIn('make build', runtime)
