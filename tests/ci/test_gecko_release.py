"""Gecko promotion only accepts the Mac package tested at the tagged commit."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("gecko_release", ROOT / ".github/gecko_release.py")
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)
SHA = "a" * 40
REPO = "owner/browser"


class GeckoPromotion(unittest.TestCase):
    def setUp(self):
        self.run = dict(id=123, repository={"full_name": REPO}, head_repository={"full_name": REPO},
                        path=".github/workflows/build-macos.yml", head_sha=SHA, head_branch="main",
                        event="workflow_dispatch", run_attempt=1)
        self.jobs = [dict(name=name, run_attempt=1, conclusion="success") for name in (
            "unit-tests / unit-tests", "build-macos / gecko-engine-complete",
            "fingerprint-tests (1)", "fingerprint-tests (2)",
            "fingerprint-tests (3)", "fingerprint-tests (4)")]

    def test_no_chromium_dependency(self):
        for conclusion in ("skipped", "failure", None):
            jobs = self.jobs + [dict(name="chromium", conclusion=conclusion)]
            self.assertTrue(release.eligible(self.run, jobs, REPO, SHA))

    def test_publish_only_retry_requires_one_complete_verified_attempt(self):
        retry = self.run | dict(run_attempt=2)
        self.assertFalse(release.eligible(retry, self.jobs, REPO, SHA))
        self.assertTrue(release.eligible(retry, self.jobs, REPO, SHA, beta_retry=True))
        for change in [dict(run_attempt=2), dict(conclusion="failure"), dict(conclusion="skipped")]:
            jobs = self.jobs[:-1] + [self.jobs[-1] | change]
            self.assertFalse(release.eligible(retry, jobs, REPO, SHA, beta_retry=True))

    def test_requires_matching_main_build(self):
        for changes in (dict(head_sha="b"*40), dict(head_branch="feature"), dict(event="pull_request"),
                        dict(path=".github/workflows/other.yml"), dict(head_repository={"full_name": "fork/repo"})):
            self.assertFalse(release.eligible(self.run | changes, self.jobs, REPO, SHA))

    def test_no_missing_failed_extra_or_stale_probe_results(self):
        for i in range(len(self.jobs)):
            others = self.jobs[:i] + self.jobs[i+1:]
            self.assertFalse(release.eligible(self.run, others, REPO, SHA))
            for changes in (dict(conclusion="failure"), dict(conclusion="skipped"), dict(run_attempt=2)):
                self.assertFalse(release.eligible(self.run, others + [self.jobs[i] | changes], REPO, SHA))
        self.assertFalse(release.eligible(self.run, self.jobs + [dict(name="fingerprint-tests (5)")], REPO, SHA))

    def test_receipts_bind_tag_key_and_exact_bytes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            dmg = root / release.DMG
            dmg.write_bytes(b"fixture")
            manifest = dict(schema=1, platform="macos-arm64", kind="gecko", key="key",
                            producerSha="b"*40, producerRun="42",
                            files={release.DMG: {"size": 7, "sha256": release.digest(dmg)}})
            receipt = dict(consumerSha=SHA, build=manifest)
            (root / "verified-gecko").mkdir()
            (root / "verified-gecko/engine-artifact.json").write_text(json.dumps(manifest))
            (root / "engine-consumption.json").write_text(json.dumps(receipt))
            release.verify(root, SHA, "key")
            for sha, key in [(SHA, "other"), ("b"*40, "key")]:
                with self.assertRaises(ValueError):
                    release.verify(root, sha, key)
            dmg.write_bytes(b"changed")
            with self.assertRaises(ValueError):
                release.verify(root, SHA, "key")
            dmg.write_bytes(b"fixture")
            (root / "engine-consumption.json").write_text(json.dumps(receipt | {"build": {}}))
            with self.assertRaises(ValueError):
                release.verify(root, SHA, "key")

    def test_tag_has_separate_draft_and_security_gate(self):
        security = (ROOT / ".github/workflows/release-security.yml").read_text()
        self.assertIn("tags: ['v*', 'gecko-v*']", security)
        self.assertNotIn("schedule:", security)
        job = security.split("  gecko-draft:", 1)[1]
        self.assertIn("needs: security-rebase", job)
        self.assertIn("github.event_name == 'push'", job)
        self.assertIn("startsWith(github.ref, 'refs/tags/gecko-v')", job)
        self.assertIn("--draft", job)
        self.assertIn("--verify-tag", job)
        self.assertIn("--generate-notes", job)
        self.assertLess(job.index("python .github/gecko_release.py"), job.index("gh release create"))
        build = (ROOT / ".github/workflows/build-macos.yml").read_text()
        self.assertIn("tags: ['v*']", build)
        self.assertNotIn("gecko-v*", build)
        self.assertIn("if: startsWith(github.ref, 'refs/tags/v')", build)
