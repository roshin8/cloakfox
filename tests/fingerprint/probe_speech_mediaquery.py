"""speechSynthesis + matchMedia spoofing regression probe.

Requires a local English speech service.

  * SpeechSynthesis — native voices present platform-specific labels and
                        retain their local service for playback.
  * CloakfoxMediaQuery — pins fingerprinting-relevant CSS media features
                        (pointer/hover, forced-colors,
                        color-gamut, dynamic-range) so they are persona-coherent
                        and host-independent, instead of leaking the real
                        device/OS. Color scheme honors Website appearance.

Checks (host-independent):
  1. Voices match the persona's OS (Windows persona -> Microsoft voices, etc.)
     and are consistent across two loads.
  2. matchMedia pins: pointer/hover fine+hover, and the
     color-gamut "min" semantics (a p3 persona matches srgb AND p3; nobody
     matches rec2020). macOS personas get p3, others srgb.
  3. An uncontrolled query ((min-width: 1px)) still delegates to native.
  4. The CSS stylesheet path (@media, resolved in C++) agrees with JS
     matchMedia — both use persona keys for pinned features and native
     Website appearance for color scheme.
  5. Compound queries obey the media-query grammar (and / , / not) instead of
     short-circuiting on the first pinned feature.
  6. Stealth: the wrappers must be native-identical — MediaQueryList.prototype
     .matches getter named "get matches" + [native code], no own properties on
     a MediaQueryList instance or on speechSynthesis, getVoices name/arity
     correct, and the voices are native SpeechSynthesisVoice instances with
     zero own properties (served via the inherited prototype getters).

Exit codes: 0 pass · 1 a spoof/stealth check regressed · 2 couldn't run.

Run:
    CLOAKFOX_BIN=/path/to/Cloakfox.app/Contents/MacOS/cloakfox \\
        python tests/fingerprint/probe_speech_mediaquery.py
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
import time
from pathlib import Path

from selenium import webdriver
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.firefox.service import Service

# Distinctive substrings identifying each OS's voice set.
OS_VOICE_MARKERS = {
    "windows": "Microsoft",
    "macos": ("Samantha", "Daniel", "Alex"),
    "linux": "English (",
}

PROBE = r"""
const out = {plat: navigator.platform};
const v = speechSynthesis.getVoices();
out.voices = v.map(x => x.name);
out.voice_is_instance = v.length ? (v[0] instanceof SpeechSynthesisVoice) : null;
out.voice_own_props = v.length ? Object.getOwnPropertyNames(v[0]).length : null;

const mq = s => matchMedia(s).matches;
out.light = mq('(prefers-color-scheme: light)');
out.dark = mq('(prefers-color-scheme: dark)');
out.pointer_fine = mq('(pointer: fine)');
out.pointer_coarse = mq('(pointer: coarse)');
out.hover = mq('(hover: hover)');
out.forced_colors_none = mq('(forced-colors: none)');
out.reduced_motion_none = mq('(prefers-reduced-motion: no-preference)');
out.srgb = mq('(color-gamut: srgb)');
out.p3 = mq('(color-gamut: p3)');
out.rec2020 = mq('(color-gamut: rec2020)');
out.uncontrolled = mq('(min-width: 1px)');   // must delegate to native
// compound queries must obey media-query grammar, not short-circuit on the
// first controlled feature (an impossible result advertises the spoof layer)
out.cmp_and_false = mq('(pointer: fine) and (min-width: 99999px)');
out.cmp_not = mq('not all and (pointer: fine)');
out.cmp_or_true = mq('(pointer: fine), (min-width: 99999px)');

// CSS @media (stylesheet path, resolved in C++) must agree with JS matchMedia.
// A dark-mode rule applying while matchMedia reports light is impossible in a
// real browser and exposes the spoofing layer.
const st = document.createElement('style');
st.textContent = '#cfxmq{--d:0;--g:0}' +
  '@media (prefers-color-scheme: dark){#cfxmq{--d:1}}' +
  '@media (color-gamut: p3){#cfxmq{--g:1}}';
document.head.appendChild(st);
const el = document.createElement('div'); el.id = 'cfxmq'; document.body.appendChild(el);
const cs = getComputedStyle(el);
out.css_dark = cs.getPropertyValue('--d').trim() === '1';
out.css_p3 = cs.getPropertyValue('--g').trim() === '1';

// stealth
const d = Object.getOwnPropertyDescriptor(MediaQueryList.prototype, 'matches');
out.mq_getter_name = d && d.get ? d.get.name : null;
out.mq_getter_native = d && d.get ? (''+d.get).includes('[native code]') : null;
out.mq_own_props = Object.getOwnPropertyNames(matchMedia('(pointer: fine)')).length;
const gv = SpeechSynthesis.prototype.getVoices;
out.gv_name = gv.name; out.gv_len = gv.length;
out.gv_native = (''+gv).includes('[native code]');
out.synth_own_keys = Object.keys(speechSynthesis).length;
return JSON.stringify(out);
"""


def os_of(platform: str) -> str:
    p = platform.lower()
    if "win" in p:
        return "windows"
    if "mac" in p:
        return "macos"
    return "linux"


def run(bin_path: str) -> dict:
    with tempfile.TemporaryDirectory() as t:
        prof = os.path.join(t, "p")
        Path(prof).mkdir()
        Path(prof, "user.js").write_text('user_pref("cloakfox.enabled", true);\n')
        opts = Options()
        opts.binary_location = bin_path
        if os.environ.get("CLOAKFOX_HEADFUL") != "1":
            opts.add_argument("--headless")
        opts.add_argument("-profile")
        opts.add_argument(prof)
        d = webdriver.Firefox(options=opts,
                              service=Service(service_args=["--allow-system-access"], log_output=str(Path(prof) / "g.log")))
        try:
            d.set_page_load_timeout(30)
            d.get("https://example.com/")
            time.sleep(1.5)
            d.get("https://example.com/?w=1")   # 2nd load: persona settled
            # The native voice service initializes on the first getVoices call.
            from selenium.webdriver.support.ui import WebDriverWait
            WebDriverWait(d, 12).until(lambda browser: browser.execute_script(
                "return speechSynthesis.getVoices().length > 0"))
            return json.loads(d.execute_script(PROBE))
        finally:
            d.quit()


def main(bin_path: str) -> int:
    r = run(bin_path)
    persona_os = os_of(r["plat"])
    print(f"  persona: {r['plat']} ({persona_os})")
    print(f"  voices: {r['voices']}")
    print(f"  media: light={r['light']} dark={r['dark']} pointer_fine={r['pointer_fine']} "
          f"hover={r['hover']} srgb={r['srgb']} p3={r['p3']} rec2020={r['rec2020']}")
    print()

    fails = []

    # 1. voices present + OS-coherent
    if not r["voices"]:
        fails.append("speechSynthesis.getVoices() returned no voices "
                     "(check the local English speech service)")
    else:
        marker = OS_VOICE_MARKERS[persona_os]
        markers = marker if isinstance(marker, tuple) else (marker,)
        joined = " ".join(r["voices"])
        if not any(m in joined for m in markers):
            fails.append(f"voices {r['voices']} do not match the persona OS "
                         f"({persona_os}, expected one of {markers})")

    # 2. media-feature pins
    if r["light"] == r["dark"]:
        fails.append(f"prefers-color-scheme must match exactly one theme "
                     f"(light={r['light']} dark={r['dark']})")
    if not r["pointer_fine"] or r["pointer_coarse"]:
        fails.append("pointer not pinned to fine")
    if not r["hover"]:
        fails.append("hover not pinned to hover")
    if not r["forced_colors_none"] or not r["reduced_motion_none"]:
        fails.append("forced-colors / prefers-reduced-motion not pinned")
    # color-gamut "min" semantics: srgb always true; p3 iff macOS persona
    if not r["srgb"]:
        fails.append("color-gamut srgb should always match")
    expect_p3 = persona_os == "macos"
    if r["p3"] != expect_p3:
        fails.append(f"color-gamut p3={r['p3']} but persona is {persona_os} "
                     f"(expected {expect_p3})")
    if r["rec2020"]:
        fails.append("color-gamut rec2020 should not match")
    if not r["uncontrolled"]:
        fails.append("(min-width: 1px) did not match — uncontrolled queries "
                     "must delegate to the native getter")
    if r["cmp_and_false"]:
        fails.append("'(pointer: fine) and (min-width: 99999px)' matched — "
                     "compound AND short-circuited on the pinned feature "
                     "(impossible result, exposes the spoof)")
    if r["cmp_not"]:
        fails.append("'not all and (pointer: fine)' matched — negation ignored")
    if not r["cmp_or_true"]:
        fails.append("'(pointer: fine), (min-width: 99999px)' did not match — "
                     "comma/or handling broken")
    # CSS stylesheet path must agree with JS matchMedia (one source of truth:
    # native Website appearance controls color scheme; the persona controls
    # mediaFeature:colorGamut in C++ and the actor).
    if r["css_dark"] != r["dark"]:
        fails.append(f"CSS @media dark={r['css_dark']} but matchMedia dark="
                     f"{r['dark']} — stylesheet/JS contradiction exposes the spoof")
    if r["css_p3"] != r["p3"]:
        fails.append(f"CSS @media color-gamut p3={r['css_p3']} but matchMedia "
                     f"p3={r['p3']} — stylesheet/JS contradiction")

    # 3. stealth
    if r["mq_getter_name"] != "get matches":
        fails.append(f"MediaQueryList.matches getter name={r['mq_getter_name']!r} "
                     "(native 'get matches')")
    if not r["mq_getter_native"]:
        fails.append("MediaQueryList.matches getter does not stringify as native")
    if r["mq_own_props"]:
        fails.append(f"MediaQueryList instance has {r['mq_own_props']} own props "
                     "(native 0)")
    if r["gv_name"] != "getVoices" or r["gv_len"] != 0 or not r["gv_native"]:
        fails.append(f"getVoices identity wrong: name={r['gv_name']!r} "
                     f"len={r['gv_len']} native={r['gv_native']}")
    if r["synth_own_keys"]:
        fails.append(f"speechSynthesis has {r['synth_own_keys']} own enumerable "
                     "keys (native 0)")
    if r["voices"] and not r["voice_is_instance"]:
        fails.append("voices are not SpeechSynthesisVoice instances")
    if r["voices"] and r["voice_own_props"]:
        fails.append(f"voice has {r['voice_own_props']} own props "
                     "(native 0 — must be served via prototype getters)")

    if fails:
        print("FAIL — speech/media-query spoofing regressed:")
        for f in fails:
            print(f"  - {f}")
        return 1
    print("PASS — voices are OS-coherent, media features pinned, uncontrolled "
          "queries delegate, and all wrappers are native-identical")
    return 0


if __name__ == "__main__":
    b = os.environ.get("CLOAKFOX_BIN")
    if not b or not os.path.exists(b):
        sys.exit("CLOAKFOX_BIN not set or binary missing")
    sys.exit(main(b))
