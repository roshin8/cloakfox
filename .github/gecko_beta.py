"""Publish one verified Gecko prerelease per main commit, independently of Chromium."""
import json
import os
import re
import subprocess

from gecko_release import DMG, ROOT, api, digest, tested_package
from release_policy import pinned_version

REPO = "roshin8/cloakfox"
RELEASES = f"repos/{REPO}/releases"


def releases():
    pages = json.loads(subprocess.check_output(
        ["gh", "api", "--paginate", "--slurp", RELEASES + "?per_page=100"], text=True))
    return [release for page in pages for release in page]


def tags(prefix):
    refs = api(f"repos/{REPO}/git/matching-refs/tags/{prefix}")
    return {ref["ref"].removeprefix("refs/tags/"): ref["object"]["sha"] for ref in refs}


def select(version, sha, existing, refs):
    prefix = f"gecko-v{version}-beta."
    pattern = re.compile(re.escape(prefix) + r"([0-9]+)")
    matches = [r for r in existing if pattern.fullmatch(r["tag_name"]) and r["target_commitish"] == sha]
    if len(matches) > 1:
        raise ValueError("Multiple beta releases already target this commit")
    if matches:
        return matches[0]["tag_name"], matches[0]
    reserved = set(refs) | {r["tag_name"] for r in existing}
    last = max((int(m[1]) for name in reserved if (m := pattern.fullmatch(name))), default=0)
    return f"{prefix}{last + 1}", None


def verify_assets(release, expected):
    assets = release["assets"]
    actual = {a["name"]: (a["size"], a["digest"]) for a in assets if a["state"] == "uploaded"}
    if len(assets) != len(expected) or actual != expected:
        raise ValueError("Beta assets differ from the verified DMG and SHA256SUMS")


def publish(directory, version, sha, run_id):
    dmg = directory / DMG
    sums = directory / "SHA256SUMS"
    checksum = digest(dmg)
    sums.write_text(f"{checksum}  {DMG}\n")
    expected = {DMG: (dmg.stat().st_size, "sha256:" + checksum),
                sums.name: (sums.stat().st_size, "sha256:" + digest(sums))}
    prefix = f"gecko-v{version}-beta."
    tag, release = select(version, sha, releases(), tags(prefix))
    title = f"Cloakfox Gecko {version} beta {tag.removeprefix(prefix)} for macOS (Apple Silicon)"
    notes = (f"For testing only. This build uses Firefox {version}.\n\n"
             "The Apple Silicon app is ad-hoc signed, has no Apple notarization and does not "
             "install updates automatically.\n\n"
             f"[Verified macOS build](https://github.com/{REPO}/actions/runs/{run_id}) "
             f"at `{sha[:10]}`.\n\n"
             "Download both assets and run `shasum -a 256 -c SHA256SUMS` in the download folder.")
    if release is None:
        # Upload privately first. Only publish once GitHub reports both exact digests.
        subprocess.run(["gh", "release", "create", tag, str(dmg), str(sums), "--repo", REPO,
                        "--target", sha, "--draft", "--prerelease", "--latest=false",
                        "--title", title, "--notes", notes], check=True)
        release, = [r for r in releases() if r["tag_name"] == tag]

    if release["target_commitish"] != sha or release["prerelease"] is not True:
        raise ValueError("Beta target or release type changed")
    verify_assets(release, expected)
    if release["draft"]:
        # A retry can finish only the exact draft created by this workflow.
        if (release["author"]["login"] != "github-actions[bot]" or release["name"] != title
                or release["body"] != notes or tag in tags(prefix)):
            raise ValueError("Refusing to publish an unrelated draft or existing tag")
        payload = dict(tag_name=tag, target_commitish=sha, name=title, body=notes,
                       draft=False, prerelease=True, make_latest="false")
        release = json.loads(subprocess.check_output([
            "gh", "api", "--method", "PATCH", f"{RELEASES}/{release['id']}", "--input", "-"
        ], input=json.dumps(payload), text=True))
        verify_assets(release, expected)
    if (release["draft"] or release["prerelease"] is not True or release["tag_name"] != tag
            or not release["published_at"] or tags(prefix).get(tag) != sha):
        raise ValueError("Cannot confirm the published prerelease and its commit")
    return release["html_url"]


def main():
    if (os.environ["GITHUB_REPOSITORY"] != REPO or os.environ["GITHUB_REF"] != "refs/heads/main"
            or os.environ["GITHUB_EVENT_NAME"] not in ("push", "workflow_dispatch")):
        raise SystemExit("Only trusted main builds can publish betas")
    sha = os.environ["GITHUB_SHA"]
    run_id = int(os.environ["GITHUB_RUN_ID"])
    run = api(f"repos/{REPO}/actions/runs/{run_id}")
    if run["id"] != run_id or run["run_attempt"] != int(os.environ["GITHUB_RUN_ATTEMPT"]):
        raise SystemExit("Build attempt changed")
    directory = tested_package(run, REPO, sha, beta_retry=run["run_attempt"] > 1)
    url = publish(directory, pinned_version((ROOT / "upstream.sh").read_text()), sha, run_id)
    print(url)
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
        print(f"[Download the verified macOS beta]({url})", file=summary)


if __name__ == "__main__":
    main()
