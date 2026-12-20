"""Apply the Firefox freshness policy without changing the strict checker."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
CHECKER = ROOT / "scripts/release_security.py"
REPORT = Path("security-readiness.json")
VERSION = r"[0-9]+(?:\.[0-9]+){1,3}"


def check(version=None, *, draft=False):
    command = [sys.executable, str(CHECKER), "--output", str(REPORT)]
    if version:
        command.extend(["--version", version])
    REPORT.unlink(missing_ok=True)
    result = subprocess.run(command)
    receipt = json.loads(REPORT.read_text())
    if (receipt["offline_fixture"] is not False or receipt["testOnly"] is not False
            or (version and receipt.get("engine") != version)):
        raise ValueError("Expected a live security assessment for this engine")
    if result.returncode == 0 and receipt["ready"] is True:
        return ""
    if (not draft or result.returncode != 1 or receipt["ready"] is not False
            or not receipt["actions"] or not re.fullmatch(VERSION, receipt.get("engine") or "")
            or not re.fullmatch(VERSION, receipt.get("latest") or "")
            or type(receipt["age_days"]) is not int or receipt["age_days"] < 0):
        raise ValueError("Firefox security readiness check failed")
    return (f"**Security warning** — Firefox {receipt['engine']} is {receipt['age_days']} days old. "
            f"Mozilla lists {receipt['latest']} as stable. This build fails the freshness "
            "check and is for testing only.")


def api(path):
    return json.loads(subprocess.check_output(["gh", "api", path], text=True))


def tag_sha(repo, tag):
    if not re.fullmatch(r"(?:gecko-)?v" + VERSION, tag):
        raise ValueError("Expected a stable v or gecko-v tag without a prerelease suffix")
    sha = api(f"repos/{repo}/commits/refs/tags/{tag}")["sha"]
    if not re.fullmatch("[0-9a-f]{40}", sha):
        raise ValueError("Invalid release commit")
    return sha


def stable_check(repo, tag):
    sha = tag_sha(repo, tag)
    # Read only data from the tag. Execute the checker from main.
    data = api(f"repos/{repo}/contents/upstream.sh?ref={sha}")
    source = base64.b64decode(data["content"]).decode()
    versions = re.findall(r"^version=(.*)$", source, re.M)
    if len(versions) != 1 or not re.fullmatch(VERSION, versions[0]):
        raise ValueError("Missing or ambiguous Firefox version")
    check(versions[0])
    return sha


def stable_draft(repo, tag, sha):
    pages = json.loads(subprocess.check_output([
        "gh", "api", "--paginate", "--slurp", f"repos/{repo}/releases?per_page=100"
    ], text=True))
    matches = [r for page in pages for r in page if r["tag_name"] == tag]
    if len(matches) != 1:
        raise ValueError("Expected exactly one release for this tag")
    release = matches[0]
    if (release["draft"] is not True or release["prerelease"] is not False
            or release["target_commitish"] != sha or tag_sha(repo, tag) != sha
            or type(release["id"]) is not int):
        raise ValueError("Expected an unpublished stable draft at the checked commit")
    assets = {a["name"]: a["digest"] for a in release["assets"]
              if a["state"] == "uploaded" and a["size"] > 0}
    dmg = "Cloakfox-macos-arm64.dmg"
    digest = assets.get(dmg) or ""
    if not re.fullmatch(r"sha256:[a-f0-9]{64}", digest):
        raise ValueError("Missing DMG or its SHA-256")
    sums = f"{digest[7:]}  {dmg}\n".encode()
    if assets.get("SHA256SUMS") != "sha256:" + hashlib.sha256(sums).hexdigest():
        raise ValueError("Missing or mismatched SHA256SUMS")
    return release["id"]


def main(mode):
    repo = os.environ["GITHUB_REPOSITORY"]
    if mode == "draft":
        warning = check(draft=True)
        if warning:
            print(f"::warning::{warning}")
            with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
                print(warning, file=summary)
        output = f"warning={warning}"
    elif mode == "stable":
        output = "sha=" + stable_check(repo, os.environ["STABLE_TAG"])
    elif mode == "verify-draft":
        # GitHub can rerun a failed publish job without rerunning its dependencies.
        tag = os.environ["STABLE_TAG"]
        if stable_check(repo, tag) != os.environ["CHECKED_SHA"]:
            raise ValueError("Tag changed since the initial check")
        release_id = stable_draft(repo, tag, os.environ["CHECKED_SHA"])
        output = f"release_id={release_id}"
    else:
        raise ValueError("Invalid release mode")
    with open(os.environ["GITHUB_OUTPUT"], "a") as stream:
        print(output, file=stream)


if __name__ == "__main__":
    main(sys.argv[1])
