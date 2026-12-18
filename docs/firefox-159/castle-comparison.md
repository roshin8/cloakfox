# Castle comparison — 2026-10-29

Four real API measurements (two per browser) via native application UI. No
WebDriver attached, no email supplied, no production browser settings changed.
Installed Cloakfox 159 Default container was visibly Enabled before measurement.
Baseline: installed genuine Mozilla Firefox 158.0.1 with its existing profile.

| Browser | Samples | Bot /100 | Abuse /100 | Takeover /100 | Policy | Named signals |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| Cloakfox 159 protected | 2 |25 |45 |22 |allow |none returned |
| Firefox 158.0.1 | 2 |16 |32 |22 |allow |none returned |

Each repeat matched its browser's first scores. API `signals` was `{}` in all
four responses. This does not identify the reasons for the score difference or
prove the absence of detection. The Default policy's allow action is not proof
of a clean fingerprint. Castle reported Linux/UTC for the Cloakfox persona and
Mac OS X/America-Chicago for Firefox; these are observations, not named warnings.

## Cost control

The signed-in billing dashboard confirmed $0.02 of $5.00 used after all four
requests. Authorized maximum was 10 attempts/$0.05; implementation durably reserves
an attempt before upstream fetch and counts failed requests conservatively.
Concurrent calls, restart persistence, malformed ledgers and default cap are
covered by mocked tests (all 10 pass, no real API calls in tests). After this
comparison the server restarted with CASTLE_MAX_ATTEMPTS=4 against the same
four-reservation ledger, preventing additional paid evaluations. Saved results
remain readable. Do not reset/delete the ledger to bypass the cap.

## Limits

- Loopback context IP 127.0.0.1. Public IP reputation, geolocation/timezone/IP
  consistency and actual proxy/VPN routing are not tested.
- Different browser versions and existing profiles/extensions/history. Higher
  scores cannot be attributed to one specific Cloakfox setting from these runs.
- Native UI was agent-operated, so this is not a controlled human-behavior study.
- SDK pinned to public 2.8.5. Dashboard's newer private-registry SDK not exercised.
- Neither observed GPU compatibility nor a second Cloakfox container was separately
  tested in Castle. No universal detector or cross-container unlinkability claim.
- Secret keys, request tokens and raw identifiers are excluded from this document.
  `.env`, dependencies, attempt ledger and raw reports stay ignored locally.

The maintained 146 harness was ported to tests/castle; Firefox 159 product code and
Chromium build inputs were not changed for the Castle integration.

## Parallel follow-up checks

The installed 159 build also passed all 37 cache lifecycle checks: warmed cache
invalidation on seed/secret changes, policy changes/expiry, malformed config
recovery, master toggles, reload stability and container/site separation.
Native WebRTC policy probe passed: local STUN positive control received 5 packets
in normal mode and 0 in relay-only mode, with container isolation and policy
transition checks. These loopback tests do not verify real proxy/TURN transport
or complete external-IP parity.

The GPU exclusion audit corrected inaccurate settings copy: 461 complete source
paths are unmatched/unvalidated against the current contracts, not individually
proven impossible. No unsafe admission bypass was introduced. See
full-fpgen-gpu/remaining-options.md for categories and the expansion proposal.
The copy change is source-only; this task did not reinstall the browser.

## Six-attempt follow-up — 2026-10-29

User authorized six additional attempts, bringing the persistent ledger to ten.
Normal reload, private window, and reopened-private-window measurements were run
for each installed browser using native UI, with no privacy setting disabled.
Dashboard confirmed exactly $0.05 total usage; a local guard check returned 429
without another upstream call. The ten-slot ledger remains preserved and locked.

All five Cloakfox samples stayed at bot 25/abuse 45/takeover 22; all five Firefox
samples stayed at 16/32/22. All ten policies allowed and all returned `signals:{}`.
Dashboard Explore also showed no triggered signal names for the original events.
The exposed data does not identify an exact model feature or weight responsible
for the score gap. Different versions/personas/extensions remain confounders.

### Concrete normal/private linkability finding

Cloakfox returned one device fingerprint across normal, reload, private, and
reopened-private runs. Firefox returned three: one normal and separate private
contexts. Raw identifiers stay in ignored local reports. Private mode alone did
not separate Castle's device identity for the tested Cloakfox Default owner.
This is a measured privacy limitation; it does not prove a physical hardware
identifier leaked or establish the numeric score's cause.

Source inspection supports one hypothesis: native CloakfoxSiteSeed document and
worker lookups and JS siteSeedForWindow use userContextId and top-level site,
without a distinct privateBrowsingId/session root. Scope is stable for Default
owner 0. Source evidence alone does not establish which input Castle relied on.
Next step is a no-Castle local normal/private comparison of each native/actor
vector and SDK storage to isolate the linkage, then private-session identity
isolation across all affected vectors. Do not weaken existing noise/readback
policy or change personal identities solely to chase a score. No such native
behavior change was made in this investigation.

### What Castle measures

The browser SDK collects device and behavior inputs, encodes a fresh short-lived
request token, and the backend submits it with request headers, IP context and
event type. Server models and account/device/activity history produce scores;
configured policies select allow/challenge/deny. Named signals describe detected
conditions but are not a complete explanation of numerical model weights.

Official references: [Browser SDK](https://docs.castle.io/docs/sdk-browser),
[bot detection](https://docs.castle.io/docs/bot-detection),
[signals](https://docs.castle.io/docs/signals),
[signal reference](https://docs.castle.io/docs/signals-reference),
[device fingerprinting](https://docs.castle.io/docs/device-fingerprinting).
Static observations from the pinned public SDK are in castle-sdk-observations.md.
The inspected script is older 2.8.5; newer private SDKs were not tested.


## Private-seed follow-up

The local follow-up reproduced normal/private seed reuse even when two real
workflow temporary containers had different full personas. Per-container
separation and storage isolation were already working; the missing boundary
was private mode within an actual owner. The repaired installed159 build now
passes the focused normal/private and per-session checks described in
[private-session-isolation.md](private-session-isolation.md). No additional
Castle evaluation was performed, so these local results do not establish new
Castle-assigned IDs, lower scores, or a causal explanation of the original
score difference. Instrumented offline SDK observations are documented in
[castle-sdk-observations.md](castle-sdk-observations.md).
