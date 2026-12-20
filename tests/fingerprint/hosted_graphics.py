"""Permit native macOS software GL on CI hosts without accelerated CGL."""
import json
import os
from pathlib import Path

from selenium.webdriver.firefox.options import Options


def graphics_options():
    options = Options()
    if os.getenv("GITHUB_ACTIONS") == "true" and os.getenv("RUNNER_OS") == "macOS":
        survey = Path(os.environ["RUNNER_TEMP"], "native-cgl-diagnostic", "cgl.jsonl")
        if survey.exists():
            results = {row["case"]: row["contextCreated"] for row in
                       (json.loads(line) for line in survey.read_text().splitlines())}
            if (results.get("core-accelerated-offline") is False
                    and results.get("core-offline") is True):
                print("Hosted CGL lacks acceleration. Permitting macOS software WebGL in this test profile.")
                options.set_preference("webgl.forbid-software", False)
    return options
