from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from profile_snapshot import locked, snapshot


class ProfileSnapshot(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.profile = self.root / "profile"
        self.profile.mkdir()
        (self.profile / "prefs.js").write_text("before")
        self.backup = self.root / "backup"

    def test_restores_independent_private_copy(self):
        (self.profile / "storage").mkdir()
        (self.profile / "storage/data").write_bytes(b"test")
        for suffix in ("", "-wal", "-shm"):
            (self.profile / ("cloakfox-sync.sqlite"+suffix)).write_bytes(b"device")
        snapshot("backup", self.profile, self.backup)
        (self.profile / "prefs.js").write_text("after")
        restored = self.root / "restored"
        snapshot("restore", self.backup, restored)
        self.assertEqual((restored / "prefs.js").read_text(), "before")
        self.assertEqual((restored / "storage/data").read_bytes(), b"test")
        self.assertEqual(restored.stat().st_mode & 0o777, 0o700)
        self.assertFalse((restored / ".parentlock").exists())
        self.assertFalse(list(restored.glob("cloakfox-sync.sqlite*")))
        with self.assertRaises(FileExistsError):
            snapshot("restore", self.backup, self.profile)
        self.assertEqual((self.profile / "prefs.js").read_text(), "after")

    def test_refuses_live_profile(self):
        with locked(self.profile):
            result = subprocess.run([sys.executable, str(Path(__file__).resolve().parents[2] / "scripts" / "profile_snapshot.py"),
                                     "backup", self.profile, self.backup], capture_output=True)
        self.assertIn(b"Close the profile", result.stderr)
        self.assertFalse(self.backup.exists())

    def test_rejects_incomplete_recursive_and_linked_copies(self):
        with self.assertRaises(ValueError):
            snapshot("restore", self.profile, self.backup)
        with self.assertRaises(ValueError):
            snapshot("backup", self.profile, self.profile / "inside")
        (self.profile / "link").symlink_to(self.root)
        with self.assertRaises(ValueError):
            snapshot("backup", self.profile, self.backup)
        self.assertFalse(self.backup.exists())
