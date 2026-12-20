"""Fetch the tested Gecko DMG for a release without starting a native build."""
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts/ci"))
from engine_artifact import api, digest, input_key, trusted_run

DMG = "Cloakfox-macos-arm64.dmg"
REQUIRED = {"unit-tests / unit-tests", "build-macos / gecko-engine-complete",
            *(f"fingerprint-tests ({shard})" for shard in range(1, 5))}


def eligible(run, jobs, repository, sha, *, beta_retry=False):
    if not (trusted_run(run, repository, "gecko") and run["head_branch"] == "main"
            and run["path"] == ".github/workflows/build-macos.yml" and run["head_sha"] == sha):
        return False
    # Chromium can still be running. Only use one attempt's complete Gecko results.
    gates = [job for job in jobs if job["name"] in REQUIRED or job["name"].startswith("fingerprint-tests")]
    if len(gates) != len(REQUIRED) or {job["name"] for job in gates} != REQUIRED:
        return False
    # On a publish-only retry the latest jobs still refer to the original test attempt.
    attempt = gates[0]["run_attempt"] if beta_retry else run["run_attempt"]
    return (1 <= attempt <= run["run_attempt"]
            and all(job["conclusion"] == "success" and job["run_attempt"] == attempt for job in gates))


def verify(directory, sha, key):
    receipt = json.loads((directory / "engine-consumption.json").read_text())
    build = json.loads((directory / "verified-gecko/engine-artifact.json").read_text())
    if (receipt["consumerSha"] != sha or receipt["build"] != build or build["schema"] != 1
            or build["kind"] != "gecko" or build["platform"] != "macos-arm64" or build["key"] != key):
        raise ValueError("Gecko build provenance does not match the tagged source")
    dmg = directory / DMG
    expected = build["files"][DMG]
    if (dmg.is_symlink() or not dmg.is_file() or dmg.stat().st_size != expected["size"]
            or digest(dmg) != expected["sha256"]):
        raise ValueError("DMG does not match its verified build receipt")


def tested_package(run, repository, sha, *, beta_retry=False):
    run_id = run["id"]
    page = api(f"repos/{repository}/actions/runs/{run_id}/jobs?per_page=100")
    if page["total_count"] != len(page["jobs"]) or not eligible(
            run, page["jobs"], repository, sha, beta_retry=beta_retry):
        raise SystemExit(f"Run {run_id} lacks a complete passing set of Gecko checks for this commit")
    directory = Path(os.environ["RUNNER_TEMP"]) / "gecko-release"
    directory.mkdir()
    for name in ("cloakfox-macos-arm64", "gecko-build-provenance"):
        subprocess.run(["gh", "run", "download", str(run_id), "--repo", repository,
                        "--name", name, "--dir", str(directory)], check=True)
    verify(directory, sha, input_key(ROOT, "gecko", sha))
    print(f"Verified {DMG} from run {run_id} for {sha}")
    return directory


def main():
    repository = os.environ["GITHUB_REPOSITORY"]
    sha = os.environ["GITHUB_SHA"]
    actions = f"repos/{repository}/actions"
    runs = api(f"{actions}/workflows/build-macos.yml/runs?branch=main&head_sha={sha}&per_page=1")
    if not runs["workflow_runs"]:
        raise SystemExit("No macOS build for this commit. Run Build Cloakfox macOS on main with gecko_only.")
    run = runs["workflow_runs"][0]
    tested_package(run, repository, sha)
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        print(f"run_id={run['id']}", file=output)


if __name__ == "__main__":
    main()
