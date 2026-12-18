# Private-session fingerprint seed isolation (Firefox159)

## Confirmed gap and scope

A headless local probe of the installed pre-fix159 build created two actual
workflow-managed temporary containers, retained their tabs, and verified each
page's real userContextId/privateBrowsingId. Each container had a different
saved fingerprint secret. Normal-container and private-container comparisons
already differed from each other. Cookie and localStorage separation also
already worked.

The failure was normal/private identity continuity within the *same* actual
container: canvas, audio, font metrics and math matched, and reopening a fully
closed private session reused those outputs. Dedicated/nested/shared workers
and tracker frames were included in the local reproduction. This is not a
claim that named containers were absent or globally broken.

## Change

A parent-owned random private root is created separately per actual container.
It is held in a dedicated nsRFPService memory map and discarded on
last-pb-context-exited. No new private root is stored in a preference, normal
persona or CookieJarSettings disk serialization. It is carried in the internal
CookieJarSettings clone/IPC snapshot to frames and workers before API execution.
A typed IPC request checks the trusted process's real PB/container owner.
Workers inherit the prepared snapshot and never make that synchronous request.

Native and privileged actor HMAC messages add a separate private domain.
Normal HMAC bytes, existing saved personas, numeric overrides and privacy
policy/exception behavior remain unchanged. Private material also participates
in canvas provenance, per-site GPU cohort selection and the worker Math cache.
A failing IPC channel uses a fresh masked per-CJS emergency root rather than
reusing the normal identity; normal operation uses the stable parent root.

This does not erase every freed heap copy. CJS/documents and bounded derivation
caches can retain old copies until their usual lifetimes end. The parent root
is retired and subsequent private sessions cannot select the retired root.

## Verification completed on installed159

- Regression demonstrated before production changes, both actor HMAC and real
  native Derive code compiled with adapters.
- Normal/private/container/site, reload, new private session, tracker frame,
  dedicated/nested/shared worker and storage checks: local probe.
- IPC ownership adapter: wrong process owner, normal mode and invalid PB ids
  refused without creating/returning a private root.
- Full JS unit suite:443 passed.
- Full Python unit retry:199 passed,14 skipped. First run had one macOS orphan
  cleanup PermissionError; its six-test group and the full retry passed.
- Independent static review: one ownership issue fixed; no remaining actionable
  finding identified in the revised code. All nine focused runtime probes subsequently passed on the installed build.
- Tail patch replay matched all13 changed native files against preserved backups.

No Castle risk API requests are part of this verification. The original
10-measurement budget remains exhausted/locked. No new Castle-assigned device
ID or score result is claimed.

## Practical boundary

These changes isolate seeded outputs; they do not promise every field differs.
Configured UA/OS/GPU labels and permitted coarse persona properties can remain
the same. Shared public IP, a login/account identifier, rare settings and a
server's historical correlation can still link activity. Separate local hashes
are not proof of different Castle-assigned device IDs.


Installed159.0-beta.1 runtime BuildID20261029141736 was verified at
`/Applications/Cloakfox.app/Contents/MacOS/cloakfox`. The same XUL tested in the
signed acceptance copy was installed. The final app excludes the development
`.purgecaches` marker before sealing, so first launch does not invalidate its
resource signature. Its signature was checked again after runtime testing.
Two real temporary containers (ids6 and7) used distinct Win32 and MacIntel
personas. Default and both named containers passed normal/private separation
and rotation; dedicated/nested/shared workers and publisher-scoped tracker
frames stayed consistent. Normal outputs and normal storage survived the
private-session closure. All actual OA values were asserted.

The broader installed suite also passed site isolation, seed caching,
container state/cache separation, permission enforcement, WebSocket privacy,
realm coverage, canonical canvas backing and immutable timing controls. These
focused checks do not claim exhaustive privacy parity for the whole engine.
The existing profile and63 normal tabs were restored;293 saved Cloakfox
settings compared unchanged. The previous app and profile are backed up.
Chromium's input key remains unchanged and its independent build was not stopped.
Machine-readable evidence is in `private-session-validation.json`.
