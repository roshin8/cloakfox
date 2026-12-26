"""Runtime version expected by probes for the current Cloakfox build."""
from pathlib import Path
import re

_upstream = (Path(__file__).resolve().parents[2] / "upstream.sh").read_text()
FIREFOX_VERSION, = re.findall(r"^version=(\d+(?:\.\d+)+)$", _upstream, re.MULTILINE)


def matches_firefox(version):
    """Accept the pinned Firefox version with or without a Cloakfox release suffix."""
    return version.partition("-")[0] == FIREFOX_VERSION
