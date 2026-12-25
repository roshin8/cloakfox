"""Offline Cloakfox profile backup and recovery for macOS and Linux."""
import argparse
import fcntl
import os
from pathlib import Path
import shutil
import stat
from contextlib import contextmanager

MARKER = "cloakfox-profile-v1"
LOCKS = {".parentlock", "parent.lock", "lock"}


@contextmanager
def locked(profile):
    # Match nsProfileLock's POSIX whole-file write lock. Never copy the lock.
    fd = os.open(profile / ".parentlock", os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise ValueError("Invalid profile lock")
        try:
            fcntl.lockf(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise ValueError("Close the profile before backing it up") from error
        yield
    finally:
        os.close(fd)


def copy_tree(source, destination, root=True):
    for entry in source.iterdir():
        if root and (entry.name in LOCKS or entry.name.startswith("cloakfox-sync.sqlite")):
            continue
        target = destination / entry.name
        mode = entry.lstat().st_mode
        if stat.S_ISDIR(mode):
            target.mkdir(mode=0o700)
            copy_tree(entry, target, False)
        elif stat.S_ISREG(mode):
            with entry.open("rb") as src, target.open("xb") as dst:
                shutil.copyfileobj(src, dst, 1024 * 1024)
            target.chmod(0o600 | (mode & 0o100))
        else:
            raise ValueError(f"Cannot safely copy link or special file {entry}")


def snapshot(action, source, destination):
    source = Path(source).resolve(strict=True)
    dest = Path(destination).absolute()
    if action == "restore":
        marker = source / MARKER
        if marker.is_symlink() or not marker.is_file() or (source / "profile").is_symlink():
            raise ValueError("Expected a completed Cloakfox snapshot")
        profile = source / "profile"
    elif action == "backup":
        profile = source
    else:
        raise ValueError("Unknown action")
    if not (profile / "prefs.js").is_file() or source in dest.resolve().parents:
        raise ValueError("Choose an initialized profile and a separate destination")
    dest.mkdir(mode=0o700)  # Never merge into or replace a profile.
    try:
        if action == "backup":
            target = dest / "profile"
            target.mkdir(mode=0o700)
            with locked(profile):
                copy_tree(profile, target)
            (dest / MARKER).touch(mode=0o600)
        else:
            copy_tree(profile, dest)
    except BaseException:
        shutil.rmtree(dest)
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("backup", "restore"))
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    try:
        snapshot(args.action, args.source, args.destination)
    except (ValueError, OSError) as error:
        parser.error(str(error))
