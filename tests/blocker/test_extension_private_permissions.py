"""Private browsing access belongs to Firefox's extension permission manager."""
from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[2]


class PrivateAccess(unittest.TestCase):
    def test_no_patch_forces_private_access(self):
        for patch in (ROOT / 'patches').rglob('*.patch'):
            for line in patch.read_text().splitlines():
                if line.startswith('+'):
                    self.assertNotIn('PRIVATE_ALLOWED_PERMISSION', line, patch.name)
                    self.assertNotIn('internal:privateBrowsingAllowed', line, patch.name)

    def test_native_exclusions_and_user_choice(self):
        source = ROOT / 'firefox-src/toolkit/components/extensions/Extension.sys.mjs'
        if not source.is_file():
            self.skipTest('requires patched Firefox source')
        text = source.read_text()
        self.assertIn('this.manifest.incognito === "not_allowed"', text)
        self.assertIn('this.permissions.delete(PRIVATE_ALLOWED_PERMISSION)', text)
        self.assertIn('settings?.private_browsing === false', text)
        self.assertNotIn('Allow all addons in private mode', text)
