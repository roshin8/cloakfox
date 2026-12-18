> Current combined adapter: see “Experimental combined Gecko network adapter”
> below. Earlier raw H2/H3 profile instructions are historical and are superseded
> by the container intent toggle; they are not current Chrome-equivalence tests.

# Fingerprint tests

## Canvas and GPU API consistency

Install `tests/fingerprint/requirements-canvas.txt` into a virtual environment.
With geckodriver on PATH and `CLOAKFOX_BIN` set to the installed app:

```bash
python tests/fingerprint/probe_canvas_consistency.py
python tests/fingerprint/probe_webgl_consistency.py
```

These local disposable-profile probes check cropped/serialized pixels against
an independent PNG decoder, HTML/OffscreenCanvas including dedicated workers
and transferred canvases, glyph metric invariants, site/container isolation,
saved GPU migration, actual allocation at reported limits, extension support,
malformed settings, mutable state and native controls. Canvas results default to
`/tmp/cloakfox-canvas-consistency.json` (`CANVAS_CONSISTENCY_REPORT` overrides);
WebGL uses `REPORT_DIR` or a fresh temporary directory.
Neither probe requires membership in fingerprint-library reference tables.

The opt-in **Mask additional GPU image readbacks** setting is off by default.
It supports normalized byte-color and packed 565/4444/5551 layouts accepted by
the native framebuffer. Pixel-buffer output is masked before upload, preserving
row skips, padding and untouched bytes. Float and integer computation formats
retain the separate precise-readback policy. Masking can change image values and
pixel-buffer transfers may use more CPU and memory.

```bash
python3 tests/fingerprint/test_image_readback_mask.py
CLOAKFOX_BIN=/path/to/Cloakfox.app/Contents/MacOS/cloakfox \
  python tests/fingerprint/probe_webgl_image_readback.py
CLOAKFOX_BIN=/path/to/Cloakfox.app/Contents/MacOS/cloakfox \
  python tests/fingerprint/probe_settings_search.py
```

These probes use disposable profiles and local pages. The GPU probe covers
default blocking, masked PBO/direct consistency, buffer copies, clipping and
failed reads, strict numerical formats, determinism and site isolation. Settings
search covers labels, descriptions and preference keys across categories, hidden
media controls, keyboard shortcuts and restoration of drafts/disclosures.

## Letterboxing / native window geometry

```bash
CLOAKFOX_BIN=/path/to/Cloakfox.app/Contents/MacOS/cloakfox \
  python tests/fingerprint/probe_letterboxing.py
```

Uses a disposable profile and local HTTP pages. Checks responsive browser chrome,
shared viewport buckets, JavaScript/CSS/screen/visual-viewport agreement, same-
and cross-origin frames, multiple containers, scroll offsets, reload/navigation,
cursor default, and live master/letterboxing switches. `GECKODRIVER` may specify the driver binary;
otherwise it must be on PATH. The probe asserts that Cloakfox actually launched.

Letterboxing is enabled by default independently of global RFP (which stays off).
While enabled, native geometry ignores saved persona viewport/screen dimensions:
the actual content viewport drives layout and the protected screen dimensions.
The tabs and toolbar retain Firefox's normal flexible sizing. Disabling
`privacy.resistFingerprinting.letterboxing` restores legacy persona geometry,
but never restores the physical browser-window size hijack.

## Firefox 157 local privacy follow-ups

Install the local fixture dependencies from `tests/network/requirements-wire.txt`.
With `CLOAKFOX_BIN` and optional `FIREFOX_BIN` pointing to the current/stock apps:

- `probe_performance_timeline.py`, `probe_worker_timeline.py` and
  `probe_privacy_timing_controls.py`: native timeline/observer coherence, explicit
  marks, all worker kinds, stable delayed getters and reload controls. These
  fixtures explicitly enable resource timing; its product default remains off.
- `probe_detached_frame_timers.py`: saved iframe timers rebound to a live
  window after iframe teardown, including callbacks, arguments, cancellation
  and native receiver checks. Reproduces the Sentry Replay/reCAPTCHA scheduling
  failure with a local fixture and disposable profiles, without contacting
  a CAPTCHA or signup service.
- `probe_worker_debugger_startup.py`: opens the native debugger before loading
  a loopback worker fixture and verifies the worker delivers its startup message.
  Covers the worker-only preference-service crash that stalled CoderPad's editor
  initialization with DevTools open.
- `probe_privacy_media_hdr.py` and `probe_privacy_settings_ownership.py`: fake
  hardware only, native permission gating, actual backing selection, generic
  labels, device-ID origin/container isolation, HDR/CSS controls and live UI.
- `probe_network_wire.py`, `probe_quic_wire.py`: real loopback TLS ClientHello,
  H2 SETTINGS/window updates/pseudo-header order, QUIC parameters/H3 SETTINGS
  and stock Firefox structural parity. TLS randomness/GREASE is not a fixed
  fingerprint; QUIC TLS extension order remains randomized.
- `probe_websocket_routes.py`: ws/wss upgrades/echo/reconnect, live proxy routes,
  blocked/dead-required-proxy refusal and positive endpoint controls.

Timing presentation mode is captured when a Performance global is created.
Reload pages and restart workers after changing its option or the master switch.
Native permission checks, native media group-ID rotation and TLS validation stay
intact. Physical capture delivery and Windows/Linux runtime are separate tests.

## Historical manual transport shaping tests

The following tests exercise explicit experimental transport overrides. Automatic
profiles in 157 always follow its actual Firefox engine, regardless of UA text.
They do not imply a Chrome TLS implementation or replace the local wire tests.

## 1. `test_h2_profile.py` — automated shape check

Launches the built Cloakfox binary under each H2 profile (firefox / chrome /
safari) via **Selenium + geckodriver**, hits `https://tls.peet.ws/api/all`,
and asserts the SETTINGS frame, WINDOW_UPDATE, and HPACK pseudo-header order
match each profile's spec.

### Why Selenium and not Playwright

Playwright's Firefox driver uses the Juggler protocol, which requires a
Juggler-patched Firefox binary. Playwright ships one; Cloakfox does not.
Attempting `playwright.firefox.launch_persistent_context(executable_path=CLOAKFOX_BIN)`
times out after 180s waiting for a Juggler handshake that never comes.

geckodriver speaks Marionette — the WebDriver protocol that every Firefox
build (vanilla, LibreWolf, Cloakfox, Camoufox) supports by default. No patch
required.

### Setup

```bash
pip install pytest selenium
brew install geckodriver          # macOS
# or download geckodriver from https://github.com/mozilla/geckodriver/releases
```

### Run

```bash
CLOAKFOX_BIN=/Applications/Cloakfox.app/Contents/MacOS/cloakfox \
  pytest tests/fingerprint/test_h2_profile.py -v
```

On Linux, point at the built-in-tree binary:

```bash
CLOAKFOX_BIN=$(pwd)/firefox-src/obj-x86_64-pc-linux-gnu/dist/bin/cloakfox \
  pytest tests/fingerprint/test_h2_profile.py -v
```

Skips cleanly when `CLOAKFOX_BIN` is unset — CI can run the test suite
without blowing up on machines without a built binary.

### What each test checks

- `test_h2_profile_shape[firefox]` — SETTINGS {1,2,4,5}, HPACK order `:method, :path, :authority, :scheme`.
- `test_h2_profile_shape[chrome]` — SETTINGS {1,2,3,4,6} with MAX_CONCURRENT=1000, INITIAL_WINDOW=6291456, MAX_HEADER_LIST=262144; WINDOW_UPDATE=15663105; HPACK order `:method, :authority, :scheme, :path`.
- `test_h2_profile_shape[safari]` — sparse SETTINGS {2,3,4} with MAX_CONCURRENT=100, INITIAL_WINDOW=2097152; WINDOW_UPDATE=10485760; HPACK order `:method, :scheme, :path, :authority`.
- `test_h2_profiles_produce_distinct_fingerprints` — all three profiles produce distinct `akamai_fingerprint_hash` values. Collapsing hashes mean the WebIDL setter isn't firing OR `cloakfox.cfg` is clobbering user prefs (see gotcha below).

### One shared probe per session

The three shape tests and the distinct-fingerprints test share a single
session-scoped fixture that launches Cloakfox once per profile. This makes
the full suite run in ~6 seconds against a local build.

### Known limitations

- **Headless is OK** for this test — we only care about wire-level bytes,
  not JS-level MAIN-world spoofing. Tests that check `navigator.*`, canvas,
  etc. would need headful.
- Geckodriver prints its log to `<tmp>/gd-<profile>.log` if you need to
  debug why a launch failed.

### Why the `pref()` vs `defaultPref()` matters (gotcha)

The AutoConfig file `settings/cloakfox.cfg` originally declared:

```
pref("network.http.http2.fingerprint_profile", "firefox");
```

In Mozilla's AutoConfig semantics, `pref()` overwrites the user value on
every startup. So if the extension (or a test, or an about:config edit)
flipped the pref to "chrome", the next startup reset it to "firefox" and
the patch emitted Firefox-default SETTINGS. The test caught this with
`test_h2_profiles_produce_distinct_fingerprints` failing — all three
profiles produced identical hashes.

Fix: use `defaultPref()` for toggleable prefs. This only seeds the default
value; the user value (set by `Preferences::SetCString` via the WebIDL
setter, or by `set_preference` in the test) survives restart.

## 2. `mitm_h2_observer.py` — local packet-level observation

A mitmproxy addon that prints the exact H2 SETTINGS frame, WINDOW_UPDATE
value, and HPACK pseudo-header order Cloakfox emits per connection. Use
when you want to see bytes on the wire, not a remote service's interpretation.

### Setup

```bash
pip install mitmproxy  # 10+ required for H2 introspection
```

### Run

```bash
mitmproxy -s tests/fingerprint/mitm_h2_observer.py --listen-port 8080
```

Then in Cloakfox, `about:config`:

```
network.proxy.type                 = 1
network.proxy.http                 = 127.0.0.1
network.proxy.http_port            = 8080
network.proxy.ssl                  = 127.0.0.1
network.proxy.ssl_port             = 8080
network.proxy.share_proxy_settings = true
```

Visit any `https://` site that speaks H2. mitmproxy prints a block per new
connection:

```
─── 192.0.2.1:443 ──────────────────────────────────────
SETTINGS:
  HEADER_TABLE_SIZE          (1) = 65536
  ENABLE_PUSH                (2) = 0
  MAX_CONCURRENT             (3) = 1000
  INITIAL_WINDOW_SIZE        (4) = 6291456
  MAX_HEADER_LIST_SIZE       (6) = 262144
WINDOW_UPDATE: 15663105
HPACK order on first HEADERS: :method, :authority, :scheme, :path
```

### HTTPS interception note

mitmproxy intercepts TLS by injecting its own CA cert. Install mitmproxy's
cert (`http://mitm.it/` from a proxied browser) so Cloakfox trusts the
intercepted connections. This is pure local observation — nothing about
the cert manipulation leaks the real fingerprint.

## What lives where

```
tests/fingerprint/
├── README.md                — this file
├── test_h2_profile.py       — Selenium E2E: launches Cloakfox, hits peetwapp
└── mitm_h2_observer.py      — mitmproxy addon: logs H2 frames locally
```

## Live verification output (reference)

Run against a build at `unified-maskconfig@2195549a9c`:

```
firefox: 6ea73faa8fc5aac76bded7bd238f6433 | 1:65536;2:0;4:131072;5:16384 | WU=12517377 | m,p,a,s
chrome : a345a694846ad9f6c97bcc3c75adbe26 | 1:65536;2:0;3:1000;4:6291456;6:262144 | WU=15663105 | m,a,s,p
safari : c9da4b13f7b57d7e7082044bd0f7225c | 2:0;3:100;4:2097152 | WU=10485760 | m,s,p,a

============================ 4 passed in 6.29s ============================
```

## 3. `test_h3_profile.py` — H3 profile pref plumbing

Verifies the HTTP/3 fingerprint profile pref round-trips through Firefox's
static_prefs system. Wire-level observation of the QUIC SETTINGS frame
would need mitmproxy-quic / wireshark — out of scope here. Instead this
test proves: (a) the default pref is 0, (b) setting via prefs.js survives
browser startup (defaultPref contract), (c) the `setHttp3Profile` WebIDL
method is bound on windows.

Documents a known limitation in its header — the WebIDL setter's
`Preferences::SetUint` call runs in content-process scope and doesn't
persist to the parent prefs DB without IPC. Selenium/prefs.js is the
working path today; a WebExtensions Experiment API is the follow-up.

```bash
CLOAKFOX_BIN=... pytest tests/fingerprint/test_h3_profile.py -v
```

## 4. `test_sec_ch_ua.py` — Sec-CH-UA HTTP header injection

Checks the webRequest header-spoofer emits `Sec-CH-UA`, `Sec-CH-UA-Mobile`,
`Sec-CH-UA-Platform` headers when the assigned profile is Chromium, and
does NOT emit them for Firefox/Safari profiles. Documents the cold-start
race: first navigation in a session can't have CH headers because the
inject script hasn't posted the active profile yet.

```bash
CLOAKFOX_BIN=... pytest tests/fingerprint/test_sec_ch_ua.py -v
```

## 5. `test_math_constants.py` — Math.PI / Math.E / etc. determinism

Four tests: perturbation (not IEEE), in-session determinism, cross-domain
differentiation, Math.sin is noisy too. Uses DOM-injection pattern because
selenium's `execute_script` sandbox maintains a separate `Math` binding
from the page's.

```bash
CLOAKFOX_BIN=... pytest tests/fingerprint/test_math_constants.py -v
```

## 6. `antibot_battery.py` — pre-release validation tool (not pytest)

Drives Cloakfox through bot.sannysoft / areyouheadless / browserleaks /
CreepJS under each of the three transport profiles, captures full-page
screenshots, extracts verdicts where possible, emits a markdown report.
Not wired into pytest — runs for minutes and depends on external sites.

```bash
CLOAKFOX_BIN=... python tests/fingerprint/antibot_battery.py
```

Output at `tests/fingerprint/reports/<timestamp>/REPORT.md` with inline
screenshots.

## Gotchas we hit (and documented in tests)

Writing these tests surfaced several real bugs in the shipped build,
each worth remembering:

1. **`jar.mn` paths must match `manifest.json`.** Previously the jar
   packaged files under `dist/inject/index.js` but manifest said
   `inject/index.js` — Firefox silently skipped registering the content
   script and no JS-level spoofing ran in ANY shipped build. Fixed by
   flattening the `dist/` prefix from jar.mn destinations.

2. **AutoConfig `pref()` clobbers user values.** `cloakfox.cfg` was
   using `pref()` for the H2/H3 fingerprint toggles, which in Mozilla
   AutoConfig semantics overwrites the user pref on every startup.
   Must use `defaultPref()` so user values (set via selenium, extension,
   or about:config) survive restart.

3. **Math.PI is non-writable non-configurable per ECMA spec.** You
   can't Proxy-wrap Math and return a different PI — the proxy invariant
   for non-writable non-configurable properties demands the same value.
   Any access throws TypeError. Workaround: build a plain object with
   writable constants and replace `window.Math`.

4. **Double XOR cancels the domain contribution to the seed.** The
   inject script's fallback `generateSeed(domain)` XOR-folded domain
   into the seed, then `initializeSpoofers()` XOR'd the domain in AGAIN
   to derive the page PRNG. Domain bits cancel; every fallback page
   gets the same PRNG. Fixed by dropping the domain from generateSeed
   — let the spoofers module be the only place domain is XOR'd.

5. **Noise must exceed float64 ULP to be visible.** My first Math
   constant spoofer used 1e-15 noise. Math.PI's ULP is ~4.44e-16 — a
   1e-15 perturbation rounds to zero half the time, producing IEEE-
   identical bit patterns and defeating the spoof. Bumped to 1e-13
   (~225 ULPs — guaranteed visible, still invisible numerically).

6. **WebIDL setters from content process don't persist prefs.**
   `Preferences::SetCString/SetUint` called from a WebIDL method runs
   in content-process scope. In e10s Firefox the parent owns the prefs
   DB; content writes don't persist without IPC. The `setHttp2Profile`
   / `setHttp3Profile` methods self-destruct (proving they were called)
   but the pref doesn't actually change. Real toggle path is via
   profile prefs.js or about:config — not the page-script setter.

7. **Selenium sandbox has its own Math binding.** `driver.execute_script`
   runs in a webdriver sandbox with a separate copy of Math from the
   page. Reading `Math.PI` from selenium gets the IEEE default even when
   the page's Math is spoofed. Workaround: inject a `<script>` tag that
   writes the value to the DOM, then read via `find_element`.

## What lives where

```
tests/fingerprint/
├── README.md                — this file
├── test_h2_profile.py       — H2 SETTINGS/WINDOW_UPDATE/HPACK shape per profile
├── test_h3_profile.py       — H3 pref plumbing
├── test_sec_ch_ua.py        — HTTP header injection
├── test_math_constants.py   — Math.PI/E/LN2 noise
├── mitm_h2_observer.py      — local byte-level observer
└── antibot_battery.py       — manual pre-release validation tool
```

## Firefox 155 compatibility regressions

`probe_media_capabilities.py` checks decoding and encoding hooks independently,
native fallback for unsupported formats, and rejection of invalid inputs. It
uses disposable profiles and a local HTTP page.

`probe_webgl_readback.py` checks deterministic seeded pixel reads and canvas
exports (`toDataURL` and `toBlob`), plus native Firefox canvas randomization
when Cloakfox is disabled or the canvas seed is absent.

`test_canvas_extraction_policy.py` and `test_webgl_async_readback.py` run without
a browser and compile the production policy/noise helpers. Both run in CI.

`probe_worker_canvas.py` compares the same font-free OffscreenCanvas drawing
in windows and dedicated workers across four containers, including a zero
seed, and checks pixel/blob hashes remain stable after reloads.

`test_cpp_first_worker_cache.py` compiles the production preference-reader helper
and checks that worker reads use cached container configuration without touching
main-thread Preferences or IPC APIs. It also runs in CI.

`probe_about_dialog.py` opens the custom chrome dialog and checks the displayed
build version, absence of dialog errors, and close-command handling under the
current content security policy. It dispatches the command directly; it does
not simulate a physical Escape key press.


## Daily-driver privacy checks

After a native build, run the disposable-profile suite sequentially:

```sh
CLOAKFOX_BIN=/absolute/path/to/cloakfox python run_daily_driver.py --output /tmp/cloakfox-daily-results
```

Use the Selenium virtualenv and geckodriver described above. The suite covers
persistent defaults, engine-version migration over HTTP and JavaScript, the
bundled signed blocker and user removal, proxy failure and native bypass handling,
WebRTC policy and local STUN packets, container data/restore clearing, shared
permission preservation, site-bound outputs, and container/backup workflows.
It uses disposable profiles. The blocker test restores production addon defaults
that geckodriver otherwise disables. The WebRTC packet test explicitly enables
loopback ICE in its test profile to obtain a meaningful positive control.

Safe Browsing preferences alone do not establish working provider lists; the
suite reports missing provider configuration. Automatic browser updates also
remain unavailable until owner-controlled release signing and hosting are
configured. See `docs/daily-driver-privacy/` for implementation and evidence.


## Camoufox upstream hardening (September 2026)

```bash
python tests/fingerprint/test_upstream_hardening.py
node --test tests/fingerprint/test_mediaquery_logic.mjs tests/fingerprint/test_webrtc_lookup.mjs
CLOAKFOX_BIN=/path/to/Cloakfox.app/Contents/MacOS/cloakfox \
  python tests/fingerprint/probe_upstream_hardening.py
```

The native snippet tests require the applied Firefox source tree, a C++17
compiler, and Node. They execute the real shaping loop, voice-registration gate,
font filtering helpers, generic/emoji cache resolution, and SessionStore method. Assertions cover horizontal and
vertical glyph advances without changing shaping offsets; native voice admission
with absent/false/true flags; chrome/internal font exemptions and owner-container
selection; and tracked/untracked SessionStore windows.

The live probe requires Selenium/geckodriver and disposable profiles. It checks
page/iframe setter absence, privileged Xray access, actual rendered font families
via InspectorUtils, native chrome CSS2 fonts, different container personas,
Touch/TouchEvent plus CSS/JS pointer agreement at zero/five touch points, and
native voice registration with a sentinel positive control. An Arial-only
container exercises last-resort fallback. It never speaks audio.
This probe is included in `run_daily_driver.py`.


## Region, policies, templates and proxy manager

The daily runner includes `regions`, `privacy_inspector`, `proxy_manager`, and
`templates`. Run them sequentially against a rebuilt browser:

```sh
CLOAKFOX_BIN=/absolute/path/to/cloakfox python tests/fingerprint/run_daily_driver.py \
  --output /tmp/cloakfox-controls --only regions --only privacy_inspector \
  --only proxy_manager --only templates
node --test tests/fingerprint/test_*.mjs
```

These probes use local servers and disposable profiles. Region measurements run
in page-owned functions, because Selenium's sandbox has its own Date/Intl realm.
The region probe checks document and dedicated-worker headers/languages/locale,
DST, explicit locales, denied/granted coarse location, and container switching.
Policy coverage checks vector/site/container isolation, expiry, unchanged seeds,
actual inspector window/worker measurement, reversible repairs and UI loading.
The proxy probe uses local HTTP Basic and SOCKS5 fixtures, including rejected
credentials, connection reuse isolation, proxy DNS and no direct fallback. It
never logs credentials. Template coverage checks persisted settings before page
opening, fresh secrets and empty site data, proxy-required failure, redacted
exports and restart stability. Inspector unit tests also cover stale repair/undo
and exclusion of private windows.

HTTP authentication intentionally supports Basic only. Diagnostics require an
explicit HTTPS endpoint and report reachability, not exit IP or location.
New controls do not provision any external account or service.


### September 2026 privacy completion probes

`run_daily_driver.py` now includes native tracking/bounce protection, HTTPS DoH,
IPv6/speculative transport checks, HTTP/3 UDP controls, worker startup/live policy,
host persona mode and isolated profile workspaces. Install
`tests/network/requirements-h3.txt` alongside Selenium for the full runner.
The workspace probe isolates app-data directories and cleans up only its owned
native test child. See `docs/privacy-completion/README.md` for evidence and exact
coverage limits. The identity workflow probe exercises encrypted v2 and v1 import.

### Chrome network reference

`probe_chrome_network_baseline.py` measures the installed Chrome release against
local TLS/H2 and QUIC/H3 servers, using three disposable profiles per protocol.
Install `tests/network/requirements-wire.txt` first. Run:

```sh
CHROME_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  CHROME_WIRE_REPORT=/tmp/chrome-network-reference.json \
  python tests/fingerprint/probe_chrome_network_baseline.py
```

Chrome trusts only the temporary fixture leaf's SPKI; the system keychain and
existing profiles are untouched. The artifact preserves cipher/group/signature
order, TLS extension IDs, QUIC transport parameters and H2/H3 SETTINGS. TLS
extension and QUIC parameter order can vary across fresh connections. Set
`CHROME_WIRE_DETAILS=1` to retain normalized GREASE lengths/placement,
public extension payloads and packet-header lengths. Fresh reference captures
exclude resumption, 0-RTT and packet scheduling; separate acceptance probes cover
those scenarios.
This is a reference capture, **not a claim that Cloakfox matches Chrome**.


### Experimental combined Gecko network adapter

Settings → Persona & identity → Identity exposes **Match network profile to
browser identity (experimental)** for the selected container. Default/master
Off uses native Firefox. Desktop Chrome/Chromium major 155 identities opt into the measured Chrome
155 fields; unsupported identities retain native networking with an explicit
status. The legacy raw H2/H3 fingerprint preferences are compatibility metadata,
not independent selectors on this branch.

Run the local acceptance probes with `CLOAKFOX_BIN` pointing at the built or
mounted application:

```sh
python tests/fingerprint/probe_network_identity.py
python tests/fingerprint/probe_quic_identity.py
python tests/fingerprint/probe_network_profile_controls.py
python tests/fingerprint/probe_network_profile_settings.py
NETWORK_PROFILE=chrome python tests/fingerprint/probe_websocket_routes.py
```

These check implemented cipher/group/key-share ordering, H2 frames/header order,
QUIC receive limits/H3 settings, exact owner/generation and pool separation, security and
routing precedence, and actual Settings persistence. They do not establish full
Chrome equivalence. Trust-anchor IDs, policy-filtered signatures, HTTP/2
priority behavior, ECH retry/QUIC acceptance and advanced QUIC behavior remain
open. Real ALPS, resumption/accepted0RTT, detailed GREASE, Retry and fresh TCP
ECH have separate acceptance probes below. WebTransport retains
native Firefox networking. The shared selector exposes intent independently
of Gecko, so a future Chromium engine can provide its own native adapter.


### Detailed protocol acceptance

Install `requirements-wire.txt` and `requirements-h3.txt`. Detailed local probes:

```sh
NETWORK_IDENTITY_DETAILS=1 python tests/fingerprint/probe_network_identity.py
NETWORK_IDENTITY_DETAILS=1 python tests/fingerprint/probe_quic_identity.py
python tests/fingerprint/probe_network_resumption.py
QUIC_ALPS=1 python tests/fingerprint/probe_quic_resumption.py
```

TCP ALPS, adversarial certificate compression/signature selection and fresh
ECH use the loopback BoringSSL server. Build official BoringSSL (the recorded
reference commit is `5b83e5d1abf0ae0033ae52ab579d906b67633b2c`), then:

```sh
c++ -std=c++17 -I "$BORINGSSL/include" -I "$BORINGSSL" \
  tests/network/alps_server.cc "$BORINGSSL_BUILD/libssl.a" \
  "$BORINGSSL_BUILD/libcrypto.a" -lz -o /tmp/cloakfox-alps-server
ALPS_SERVER=/tmp/cloakfox-alps-server python tests/fingerprint/probe_alps_identity.py
ALPS_SERVER=/tmp/cloakfox-alps-server python tests/fingerprint/probe_signature_selection.py
ALPS_SERVER=/tmp/cloakfox-alps-server python tests/fingerprint/probe_ech_identity.py
```

`ALPS_CHROME_REFERENCE=1` / `SIGNATURE_CHROME_REFERENCE=1` run the corresponding
installed-Chrome comparison with a temporary leaf-SPKI pin. Product probes keep
certificate verification enabled and import only the fixture CA into disposable
profiles. The ECH probe serves actual HTTPS DNS records through verified local
DoH and requires server-side decryption plus client-side accepted-ECH status.
The H3 fixture withholds ordinary SETTINGS until the first request and requires
a non-default QPACK capacity update from ALPS before releasing them.


### Firefox157 identity-gap regressions

New local, disposable-profile checks: probe_identity_network_gaps,
probe_websocket_privacy, probe_realm_privacy, probe_language_scopes,
probe_fontface_loading, probe_graphics_privacy, probe_privacy_enforcement,
probe_strict_graphics_settings, probe_turn_proxy_privacy and
probe_turn_proxy_negotiation. They cover own-container headers/masks/worker updates,
null/system principal scope, actual font loading, zero-alpha WebGL RGB, precise
readback, device enforcement and authenticated TURN proxy allocation/ICE restart.
The synthetic IP actor fixture enables lookup only behind a dead loopback proxy;
it does not deliver identity masks to external services. Supported MASQUE route
classification is checked by test_turn_proxy_routes; a full MASQUE tunnel is not
covered. These local tests do not establish live assessment compatibility or
physical camera/microphone/screen capture.

Run with CLOAKFOX_BIN set to the157 executable and the Python interpreter that
has Selenium/pytest installed. The Monaco probe also needs MONACO_PROBE_ASSETS,
as described above. Native/source tests: node --test test_*.mjs and pytest
--noconftest tests/fingerprint --ignore=tests/fingerprint/reports. Generated
reports can contain third-party fixture sources, which must not be collected as
project tests. The suite runner discovers the new probes.


The 157 regression fixtures use the current per-container network adapter
selector, trusted loopback TLS, and independently captured Firefox 157 / Chrome
155 wire references. Legacy global H2 preferences are not adapter selectors.
Math expectations use the top-level schemeful-site seed; file URLs without a
usable site intentionally receive no site noise. Restart comparisons preserve
all identity fields and separately check per-launch timing-key rotation.

The installed HackerRank recovery registration is exercised on a local HTTPS
fixture mapped to its matched hostname; it opens no real meeting or camera.
Firefox 157 requires its child-only actor to opt in to untrusted web processes.
The virtual screen permission snapshot uses both effective-state fields, and
hover retention handles 157's pointer-first boundary dispatch. Modern
Permissions-Policy denial remains enforced; the retired Feature-Policy header
follows native 157 behavior.

## Pinned CreepJS and FingerprintJS audit

Run `python3 scripts/setup-fingerprint-libraries.py`, then explicitly run
`probe_fingerprint_libraries.py` with `CLOAKFOX_BIN` and `REPORT_DIR`. It uses
upstream CreepJS and npm FingerprintJS, with exact revision/checksum checks and
three headful samples per case. The fixtures stay in ignored directories; npm
lifecycle scripts are disabled. See `libraries/upstreams.json` and
`docs/fingerprint-repairs/library-validation.md`. This audit is a mandatory separate CI gate on both Gecko platforms and native Chromium. It remains excluded
from `run_all.py` because CI invokes it separately; no library detector warnings are
suppressed or treated as proof of undetectability.

Canonical canvas foundation (experimental, complete pipeline unfinished):
`CLOAKFOX_TEST_CANVAS_PIPELINE=1` enables the internal backing experiment in the
canvas consistency, glyph, graphics, worker, GPU and library probes. It requires
`cloakfox.experimental.canvas_pipeline` support in the chosen binary. The new
`probe_canvas_canonical_backing.py` checks central policy/persistence and retained
readback behavior; `test_canvas_canonical_backing.py` compiles actual native
creation/allocation/provider branches. No content-facing backend diagnostic exists.

`probe_canvas_pipeline_baseline.py` is an adversarial diagnostic: exit0 means
measurement collection succeeded, not that privacy passed. The current known-fill
recovery attack succeeds and is a failed full-release gate. See
`docs/canonical-canvas-foundation/README.md` for the tested-prototype rollback and
unresolved first HTML glyph result. Do not describe this as a complete pipeline.

The internal producer candidate adds `probe_canvas_canonical_text.py` (packaged
font outlines and author-space paint in HTML/Offscreen/worker contexts),
`probe_canvas_first_glyph.py` (cold fallback regression without retries), and
`probe_canvas_pixel_transfers.py` (bitmap/clone/worker round trips). Set
`CLOAKFOX_BIN` to the binary under test and `REPORT_DIR` for the text/transfer
probe output; first-glyph output uses `--report`. These test scoped behavior;
they do not certify the complete privacy pipeline or cross-host normalization.

## Fingerprint libraries with WebGPU enabled

Set `LIBRARY_WEBGPU_ENABLED=1` for `probe_fingerprint_libraries.py` to enable the
native API and clear the per-container WebGPU block in its disposable profiles.
CreepJS must collect adapter info and nonempty limits, stable across reloads;
FingerprintJS is also rerun but does not probe WebGPU itself. Use the headed
browser (leave `LIBRARY_HEADLESS` unset), and `CLOAKFOX_TEST_CANVAS_PIPELINE=1`
to test the canonical backend. Personal profile settings are unchanged.

Container GPU persona enforcement: `probe_container_gpu_profiles.py` tests the installed Mac binary with all four BrowserForge hardware families, identical-persona container pairs, native boundaries, workers, captured/restored contexts and restart persistence. Enable the optional mode in pinned-library audits with `LIBRARY_CONTAINER_GPU_PROFILES=1` together with `CLOAKFOX_TEST_CANVAS_PIPELINE=1`; `LIBRARY_WEBGPU_ENABLED=1` exercises WebGPU. See `docs/container-rendering-profiles/README.md` for truthful detector warnings and support limits.

Required CreepJS/FingerprintJS gates and strict inconclusive policy: see [audit contracts and evidence](../../docs/dual-engine/required-library-audits.md). Unallowed exit2 results fail run_all by default; the committed allowance list is empty.

## Browser profile picker

`probe_browser_profile_picker.py` opens `about:cloakfox`, selects a recent
Firefox/Windows profile, generates it, and verifies that DOM User-Agent,
HTTP User-Agent, `appVersion`, `platform`, and `oscpu` agree. It then applies a
Chrome identity and verifies that identity selection remains independent from
the separate rendering-engine control. Custom User-Agent text remains an
Advanced override. The probe is included in
`run_daily_driver.py` and uses a disposable profile.


## CoderPad camera frame and local-preview compatibility

`CloakfoxCoderPadMediaChild` matches HTTPS `app.coderpad.io/*/zoom_room*`,
including embedded call frames. The workaround is gated to Zoom SDK 2.5.0
and media package 7.1.0.15306. In the affected combined-worker/no-track-processor
case it selects Zoom's existing canvas sender and displays the authorized
camera stream in a muted native local preview. It never starts capture or
changes transport, permissions, browser APIs or remote players. Unknown
versions are untouched. Opt out with `cloakfox.compat.coderpad_media=false`
and reload the call.

`node --test tests/fingerprint/test_coderpad_media.mjs` checks fallback,
preview ownership, camera stop/switch, teardown, late initialization, client
replacement, version guards and opt-out. The installed-actor probe uses
loopback HTTPS, synthetic canvas video, disposable profiles and local DNS:

```sh
CLOAKFOX_BIN=/path/to/Cloakfox.app/Contents/MacOS/cloakfox \
  python3 tests/fingerprint/probe_coderpad_media.py
```

It checks native cross-realm stream binding/playback, iframe loads, repeated
navigation, origin/path exclusion and opt-out without contacting CoderPad or
opening camera/microphone/screen devices. The live check confirmed outgoing
encoding at 14 fps, remote receipt, and a visible local preview.

### Display capture label regression

`python3 tests/fingerprint/test_capture_label_scope.py` compiles the native
MediaManager masking branch in a small harness. It checks camera/microphone/
speaker privacy while preserving monitor/window/tab capture labels. No devices
are opened. `CLOAKFOX_BIN=... python3 tests/fingerprint/probe_capture_label_scope.py`
checks generic/custom camera and microphone labels in the native binary using
synthetic devices only. On Turing, verify a user-authorized entire-screen share is accepted;
window/tab sharing must still be rejected. Screen capture previously acquired
the generic camera label, causing Turing to reject a successful capture.

### Website-facing audio labels

`CLOAKFOX_BIN=... python3 tests/fingerprint/probe_audio_website_labels.py`
checks the chrome-only physical audio inventory, native microphone track and
speaker enumeration labels, per-device overrides, stable IDs, camera isolation,
and settings save/validation/persistence. Microphone and camera capture use
synthetic sources; no physical capture or playback occurs. Speaker inventory
requires an available audio output. `node --test
tests/fingerprint/test_media_website_labels.mjs` checks all three settings
controllers including defaults, invalid labels, duplicate names and placeholders.

Audio & media contains separate Camera, Microphone and Speaker label sections.
Saved names apply across containers when generic media labels are enabled.
Websites retain ordinary permission filtering; labels never grant access.
Screen/window/tab capture names remain native. Reload website tabs after changes.

### Camera exposure and capture selection

`python3 tests/fingerprint/test_camera_exposure_policy.py` compiles the shared
native camera policy. `CLOAKFOX_BIN=... python3
tests/fingerprint/probe_camera_exposure.py` uses synthetic capture to check
selected/missing cameras, zero limits, privileged preview isolation, per-container
selection persistence and native container isolation. It never opens a real camera.
Camera access for this container in Audio & media selects up to the configured
maximum using checkboxes, or Automatic (system order up to that maximum). This is separate from
global website-facing device names. Disconnecting an explicitly selected camera
does not fall back to another. Reload sites and stop existing streams after edits.

Device limits, camera selection and website-facing labels are grouped per device
inside Audio & media → Media & surfaces → Advanced field overrides. Camera and
audio label names remain global; exposure limits and camera selection use the
container being edited. Runtime camera probes check the placement after each
matching maximum.

### IP lookup route choice

Connections & proxies → IP conflict management offers Background and Tab lookup routes.
Background remains the default. Tab probes use temporary hidden, unselected tabs in the
requested container, so tab-based proxy extensions receive a real tab ID.
Switching invalidates cached results, cancels pending probes, and rejects stale
completions. Legacy warning tabs retain their destination and require a fresh check.
Saved visit history remains scoped to its lookup mode.
Private windows are never used as probe hosts; probe tabs never count as visits.

With checking enabled and the response set to **warning**, the parent suspends
eligible top-level HTTP(S) channels at `http-on-modify-request`, before native
`OnBeforeConnect`. A matching family opens a separate native warning window while
the original channel remains suspended. A complete clear dual-family result
releases it automatically; incomplete/failed checks stay paused. Continue once
releases only that original request, preserving POST uploads. Closing the warning
cancels it. Redirect targets are checked independently. Changing the route before
continuing rebinds the original native request with its upload intact.

Strict warning mode temporarily locks speculative connections, Early Hints
preconnects, prefetch and predictor features off. Existing user preference values
are preserved and become effective again when strict warning mode is disabled.
The notification response remains report-only. Private-window exclusions and
explicit website/container/IP exceptions retain their existing scope.

The native tab session stores the warning's destination, container and required
families, without persisting IP measurements in that tab value. A restored warning
requires a fresh check; older warnings can recover their immediately preceding
HTTP(S) entry from the same tab's session history. Recovery never imports a token
from another container or a private tab. This compatibility path is for older
warning tabs; new preconnection warnings retain the live channel in memory.

Run `node --test tests/fingerprint/test_ip_conflicts_dual.mjs` and
`CLOAKFOX_BIN=/Applications/Cloakfox.app/Contents/MacOS/cloakfox python tests/fingerprint/probe_ip_check_routes.py`.
The latter uses local TLS fixtures in a disposable profile and tests native proxies,
tab-based extension routes, blocked routes, cache invalidation, UI wiring and cleanup.
`node --test tests/fingerprint/test_ip_preflight.mjs` checks channel suspension,
request-scoped continuation, upload retention, route replacement, cancellation,
diagnostic/private exclusions and speculation preference restoration.
`CLOAKFOX_BIN=... python tests/fingerprint/probe_ip_preflight.py` counts actual
destination TCP accepts and HTTP requests. It checks zero connections before
approval for HTTP, HTTPS and redirect targets, native POST continuation/rebinding,
unknown results staying blocked, tab-route probe exclusion and clear-result
continuation. All destinations and echo responses use local fixtures.

### Firefox 146 parity regression coverage

- `test_consistency_inspector.mjs` covers configuration contradictions, optional
  fields, canonical language aliases, and existing repair/measurement safeguards.
- `test_settings_consistency.mjs` executes the actual settings edit and generation
  handlers: Cancel preserves seed/preferences/overrides; Accept keeps custom values.
- `probe_settings_consistency.py` loads the maintained inspector through a temporary
  resource mapping in a disposable browser profile and exercises real override
  writes. It does not replace installed application resources or drive the settings UI.
- `probe_container_state_isolation.py` checks same-origin, non-default-container
  service-worker registration separation, worker identity, storage, and HTTP-cache
  separation with same-owner cache-reuse and worker positive controls.
- `probe_container_storage_channels.py` covers cookies (including request cookies),
  local/session storage, IndexedDB, CacheStorage, SharedWorker and BroadcastChannel
  separation plus profile-restart controls. CacheStorage is distinct from HTTP cache.

Run the runtime probes with `CLOAKFOX_BIN` pointing to the respective development
app and `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1` for builds requiring explicit privileged
automation access. Profiles and servers are temporary/local. These checks do not
establish complete native privacy parity, proxy/IP behavior, or remote-site behavior.
The Castle lab is outside this verification and is not covered by these probes.

The current Firefox 159 verification is recorded in
[`docs/feature-parity-146.json`](../../docs/feature-parity-146.json): 49 state/worker/
HTTP-cache checks, 70 storage/channel/restart checks, 7 sandboxed settings checks,
and 440 JavaScript tests passed. The state probe requires the configured Windows
and Linux identities for both pages and workers; agreement alone is insufficient.
These results apply to the tested macOS 159 binary, not a fresh 146/158 comparison.
Raw browser logs and local tooling are kept outside the committed evidence.
