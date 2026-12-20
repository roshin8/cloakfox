"""Release checks never write to GitHub in these tests."""
import base64
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location("release_policy", ROOT / ".github/release_policy.py")
policy = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(policy)
SHA = "a" * 40
TAG = "gecko-v1.2.3"
STALE = dict(engine="159.0", latest="162.0.1", age_days=54, ready=False,
             actions=["Rebase"], testOnly=False, offline_fixture=False)


class ReleasePolicy(unittest.TestCase):
    def assess(self, receipt, code, draft):
        with tempfile.TemporaryDirectory() as tmp, patch.object(policy, "REPORT", Path(tmp) / "report"):
            def checker(command):
                self.assertEqual(Path(command[1]), ROOT / "scripts/release_security.py")
                self.assertNotIn("--fixture", command)
                policy.REPORT.write_text(json.dumps(receipt))
                return subprocess.CompletedProcess(command, code)
            with patch.object(policy.subprocess, "run", checker):
                return policy.check(draft=draft)

    def test_only_drafts_tolerate_a_stale_engine(self):
        self.assertIn("159.0", self.assess(STALE, 1, True))
        with self.assertRaises(ValueError):
            self.assess(STALE, 1, False)
        for draft in (True, False):
            self.assertEqual("", self.assess(dict(STALE, ready=True, latest="159.0",
                                                  actions=[], age_days=1), 0, draft))

    def test_fixtures_unknown_versions_and_checker_errors_never_authorize(self):
        for draft in (True, False):
            for changes in [dict(testOnly=True), dict(offline_fixture=True), dict(latest=None),
                            dict(age_days=None), dict(age_days=-1), dict(actions=[])]:
                with self.assertRaises(ValueError):
                    self.assess(STALE | changes, 1, draft)
            with self.assertRaises(ValueError):
                self.assess(STALE, 2, draft)
            with self.assertRaises(ValueError):
                self.assess(dict(STALE, ready=True, testOnly=True), 0, draft)

    def test_stable_checks_tag_data_with_current_checker(self):
        contents = base64.b64encode(b"version=160.0\nrelease=stable\n").decode()
        with patch.object(policy, "api", side_effect=[{"sha": SHA}, {"content": contents}]) as api, \
                patch.object(policy, "check") as check:
            self.assertEqual(SHA, policy.stable_check("owner/repo", TAG))
            api.assert_called_with(f"repos/owner/repo/contents/upstream.sh?ref={SHA}")
            check.assert_called_once_with("160.0")
        for tag in ["gecko-v159.0-beta.1", "", "main", "v2.0-rc1", "v1.2/other"]:
            with self.assertRaises(ValueError):
                policy.stable_check("owner/repo", tag)

    def test_stable_requires_matching_draft_tag_and_asset_hashes(self):
        digest = "b" * 64
        dmg = "Cloakfox-macos-arm64.dmg"
        sums = hashlib.sha256(f"{digest}  {dmg}\n".encode()).hexdigest()
        assets = [dict(name=name, digest="sha256:" + value, state="uploaded", size=123)
                  for name, value in [(dmg, digest), ("SHA256SUMS", sums)]]
        release = dict(id=42, tag_name=TAG, target_commitish=SHA, draft=True,
                       prerelease=False, assets=assets)

        def verify(releases, sha=SHA):
            with patch.object(policy.subprocess, "check_output", return_value=json.dumps([releases])), \
                    patch.object(policy, "tag_sha", return_value=sha):
                return policy.stable_draft("owner/repo", TAG, SHA)
        self.assertEqual(42, verify([release]))
        with self.assertRaises(ValueError):
            verify([release], "c"*40)
        for changes in [dict(draft=False), dict(prerelease=True), dict(target_commitish="main"),
                        dict(tag_name="v2.0"), dict(assets=assets[:1]), dict(assets=assets[1:]),
                        dict(assets=[assets[0], dict(assets[1], digest="sha256:" + "0"*64)])]:
            with self.assertRaises(ValueError):
                verify([release | changes])
        with self.assertRaises(ValueError):
            verify([release, release])

    def test_stable_publication_requires_confirmation_on_main(self):
        workflow = (ROOT / ".github/workflows/release-security.yml").read_text()
        earlier, publish = workflow.split("  publish-stable:", 1)
        self.assertIn("needs.security-rebase.outputs.warning", earlier)
        self.assertIn("if: github.event_name == 'push'\n        id: freshness", earlier)
        self.assertIn("default: false", earlier.split("publish_stable:", 1)[1])
        self.assertNotIn("draft=false", earlier)
        for gate in ("needs: security-rebase", "github.event_name == 'workflow_dispatch'",
                     "github.ref == 'refs/heads/main'", "inputs.publish_stable &&",
                     "needs.security-rebase.outputs.sha != ''"):
            self.assertIn(gate, publish)
        self.assertLess(publish.index("release_policy.py verify-draft"), publish.index("draft=false"))
