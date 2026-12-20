"""Release checks never write to GitHub in these tests."""
import base64
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location("release_policy", ROOT / ".github/release_policy.py")
policy = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(policy)
SHA = "a" * 40
TAG = "gecko-v1.2.3"


class ReleasePolicy(unittest.TestCase):
    def verify_feed(self, releases, url=policy.FEED):
        with tempfile.TemporaryDirectory() as tmp, patch.object(policy, "REPORT", Path(tmp) / "report"), \
                patch.object(policy.urllib.request, "urlopen") as fetch:
            response = fetch.return_value.__enter__.return_value
            response.url = url
            response.read.return_value = json.dumps({"releases": releases}).encode()
            policy.check("159.0")
            fetch.assert_called_once_with(policy.FEED, timeout=30)
            return json.loads(policy.REPORT.read_text())

    def test_published_version_passes_regardless_of_age_or_newer_versions(self):
        report = self.verify_feed({
            "firefox-159.0": dict(category="major", date="2020-01-01"),
            "firefox-162.0.1": dict(category="stability", date="2020-04-01"),
        })
        self.assertEqual(report["engine"], "159.0")
        self.assertEqual(report["released_on"], "2020-01-01")

    def test_unverified_versions_and_redirects_still_fail(self):
        for feed in [{}, {"firefox-159.0": dict(category="beta", date="2020-01-01")},
                     {"firefox-159.0": dict(category="major", date="9999-01-01")}]:
            with self.assertRaises(ValueError):
                self.verify_feed(feed)
        with self.assertRaisesRegex(ValueError, "redirect"):
            self.verify_feed({}, "https://elsewhere.invalid/")
        for source in ["", "version=159.0beta", "version=159.0\nversion=160.0"]:
            with self.assertRaises(ValueError):
                policy.pinned_version(source)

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
        self.assertIn("release_policy.py verify-engine", earlier)
        self.assertNotIn("freshness", workflow)
        self.assertNotIn("scripts/release_security.py", workflow)
        self.assertIn("default: false", earlier.split("publish_stable:", 1)[1])
        self.assertNotIn("draft=false", earlier)
        for gate in ("needs: security-rebase", "github.event_name == 'workflow_dispatch'",
                     "github.ref == 'refs/heads/main'", "inputs.publish_stable &&",
                     "needs.security-rebase.outputs.sha != ''"):
            self.assertIn(gate, publish)
        self.assertLess(publish.index("release_policy.py verify-draft"), publish.index("draft=false"))
