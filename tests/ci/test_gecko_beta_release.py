"""Exercise beta promotion without publishing or launching a browser."""
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / ".github"))
import gecko_beta as beta

SHA = "a" * 40
TAG = "gecko-v159.0-beta.2"
FIRST = dict(tag_name="gecko-v159.0-beta.1", target_commitish="b" * 40)


class BetaRelease(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        (self.root / beta.DMG).write_bytes(b"tested dmg")
        self.releases = [FIRST]
        self.refs = {FIRST["tag_name"]: FIRST["target_commitish"]}
        self.enterContext(patch.object(beta, "releases", return_value=self.releases))
        self.enterContext(patch.object(beta, "tags", return_value=self.refs))
        self.create = self.enterContext(patch.object(beta.subprocess, "run", side_effect=self.stage))
        self.update = self.enterContext(patch.object(beta.subprocess, "check_output", side_effect=self.publish))

    def stage(self, cmd, check):
        self.assertTrue(check)
        self.assertEqual(cmd[:4], ["gh", "release", "create", TAG])
        for flag in ("--draft", "--prerelease", "--latest=false"):
            self.assertIn(flag, cmd)
        self.assertEqual(cmd[cmd.index("--target") + 1], SHA)
        self.assertEqual([Path(x).name for x in cmd[4:6]], [beta.DMG, "SHA256SUMS"])
        assets = [dict(name=p.name, size=p.stat().st_size, state="uploaded",
                       digest="sha256:" + beta.digest(p)) for p in map(Path, cmd[4:6])]
        self.releases.append(dict(id=42, tag_name=TAG, target_commitish=SHA, draft=True, prerelease=True,
                                  name=cmd[cmd.index("--title") + 1], body=cmd[cmd.index("--notes") + 1],
                                  author={"login": "github-actions[bot]"}, assets=assets))

    def publish(self, cmd, input, text):
        self.assertEqual(cmd, ["gh", "api", "--method", "PATCH", beta.RELEASES + "/42", "--input", "-"])
        data = json.loads(input)
        self.assertIs(data["prerelease"], True)
        self.assertIs(data["draft"], False)
        self.assertEqual(data["make_latest"], "false")
        self.assertEqual((data["tag_name"], data["target_commitish"]), (TAG, SHA))
        self.refs[TAG] = SHA
        self.releases[-1].update(data, published_at="today", html_url="published")
        return json.dumps(self.releases[-1])

    def test_beta_is_published_once_even_on_another_run_for_same_commit(self):
        for run_id in (123, 123, 456):
            self.assertEqual(beta.publish(self.root, "159.0", SHA, run_id), "published")
        self.create.assert_called_once()
        self.update.assert_called_once()
        self.assertEqual((self.root / "SHA256SUMS").read_text(),
                         f"{beta.digest(self.root / beta.DMG)}  {beta.DMG}\n")
        (self.root / beta.DMG).write_bytes(b"different dmg")
        with self.assertRaises(ValueError):
            beta.publish(self.root, "159.0", SHA, 456)
        self.update.assert_called_once()

    def test_number_respects_drafts_and_tags_without_releases(self):
        reserved = dict(FIRST, tag_name="gecko-v159.0-beta.10", draft=True)
        other = dict(FIRST, tag_name="gecko-v158.0-beta.99")
        self.assertEqual(beta.select("159.0", SHA, [FIRST, reserved, other], {"gecko-v159.0-beta.12": "x"}),
                         ("gecko-v159.0-beta.13", None))

    def test_no_publication_if_upload_is_corrupt_or_draft_is_unrelated(self):
        def corrupt(*args, **kwargs):
            self.stage(*args, **kwargs)
            self.releases[-1]["assets"][0]["digest"] = "wrong"
        self.create.side_effect = corrupt
        with self.assertRaisesRegex(ValueError, "assets"):
            beta.publish(self.root, "159.0", SHA, 123)
        draft = self.releases[-1]
        draft["assets"][0]["digest"] = "sha256:" + beta.digest(self.root / beta.DMG)
        draft["author"]["login"] = "someone-else"
        with self.assertRaisesRegex(ValueError, "unrelated"):
            beta.publish(self.root, "159.0", SHA, 123)
        self.update.assert_not_called()

    def test_untrusted_events_cannot_enter_release_path(self):
        base = dict(GITHUB_REPOSITORY=beta.REPO, GITHUB_REF="refs/heads/main", GITHUB_EVENT_NAME="push")
        for changes in (dict(GITHUB_REPOSITORY="fork/repo"), dict(GITHUB_REF="refs/tags/v1"),
                        dict(GITHUB_EVENT_NAME="pull_request"), dict(GITHUB_REF="refs/heads/other")):
            with patch.dict(os.environ, base | changes), self.assertRaises(SystemExit):
                beta.main()
        self.create.assert_not_called()
        self.update.assert_not_called()

    def test_workflow_is_gated_on_shared_checks_and_every_gecko_shard(self):
        text = (ROOT / ".github/workflows/build-macos.yml").read_text()
        job = text.split("  gecko-beta:\n", 1)[1].split("\n  dual-engine-tests:", 1)[0]
        self.assertIn("needs: [unit-tests, build-macos, fingerprint-tests]", job)
        self.assertIn("success() && github.repository == 'roshin8/cloakfox'", job)
        self.assertIn("github.ref == 'refs/heads/main'", job)
        self.assertIn("github.event_name == 'push' || github.event_name == 'workflow_dispatch'", job)
        self.assertNotIn("chromium", job)
        self.assertIn("persist-credentials: false", job)
        self.assertLess(job.index("release_policy.py verify-engine"), job.index("python .github/gecko_beta.py"))
