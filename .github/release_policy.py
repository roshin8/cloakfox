"""Verify Firefox release provenance, stable tags and draft assets."""
import base64
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
FEED = "https://product-details.mozilla.org/1.0/firefox.json"
REPORT = Path("security-readiness.json")
VERSION = r"[0-9]+(?:\.[0-9]+){1,3}"


def pinned_version(source):
    versions = re.findall(r"^version=(.*)$", source, re.M)
    if len(versions) != 1 or not re.fullmatch(VERSION, versions[0]):
        raise ValueError("Missing or ambiguous Firefox version")
    return versions[0]


def check(version):
    """Require a real Mozilla release. Its age and later releases are irrelevant."""
    limit = 2 * 1024 * 1024
    with urllib.request.urlopen(FEED, timeout=30) as response:
        if response.url != FEED:
            raise ValueError("Unexpected Mozilla feed redirect")
        raw = response.read(limit + 1)
    if len(raw) > limit:
        raise ValueError("Oversized Mozilla feed")
    releases = json.loads(raw)["releases"]
    dates = {dt.date.fromisoformat(entry["date"]) for key, entry in releases.items()
             if entry.get("category") in ("major", "stability")
             and entry.get("version", key.removeprefix("firefox-")) == version}
    today = dt.datetime.now(dt.timezone.utc).date()
    released = dates.pop() if len(dates) == 1 else None
    if released is None or released > today:
        raise ValueError(f"Cannot verify Firefox {version} as a published Mozilla release")
    report = dict(engine=version, released_on=released.isoformat(),
                  checked_on=today.isoformat(), source=FEED)
    REPORT.write_text(json.dumps(report, indent=2) + "\n")
    print(f"Verified Firefox {version} in Mozilla's release history")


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
    check(pinned_version(base64.b64decode(data["content"]).decode()))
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
    if mode == "verify-engine":
        check(pinned_version((ROOT / "upstream.sh").read_text()))
        return
    repo = os.environ["GITHUB_REPOSITORY"]
    if mode == "stable":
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
