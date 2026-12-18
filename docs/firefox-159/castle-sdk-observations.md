# Castle public SDK: bounded static observations

Inspected 2026-10-29. This is a static inspection of the installed public npm
package `@castleio/castle-js` **2.8.5**, not a reconstruction of Castle's scoring
model or proof that every probe executed in a particular measurement. No Castle
API requests, SDK initialization, browser changes or builds were performed for
this inspection. No `.env` or saved raw device identifiers were read.

## Evidence boundary

The lab loads `dist/castle.browser.js` (`tests/castle/index.html:8`), with local
worker resources configured by `tests/castle/app.js`. The distribution also
contains the CommonJS `castle.js`, `castle.d.ts`, `cw.js`, `csw.js`, `dw.js` and
`c.css`. Its JavaScript is obfuscated. String pools were decoded offline with
Python's raw-deflate, base64 and integer operations, without executing the SDK.
Relevant surrounding call sites were then inspected; a decoded name alone was
not treated as proof of an active collector.

Artifact identities (SHA-256):

- `castle.browser.js`: `a59d267bbd075eb629cb809ea7a2c4283e77cad922cda5c703cc2a680ca8892e`
- `castle.js`: `71a8ce9da494890a038fc551fb21670b13b8b61a1d7075e21f2681e89619bc0d`
- `castle.d.ts`: `258f9edc82e774a13ea164ac5c88885fa7756f5620c394aa6bfc4cee17fc8761`

Offsets below are zero-based character offsets in the original ASCII
`dist/castle.browser.js`. They help locate evidence in this exact minified
artifact; names and offsets are not stable across versions.

## Confirmed code evidence

| Surface | What the installed code contains | Evidence anchors |
| --- | --- | --- |
| Canvas | Text/shape drawing, serialization with `toDataURL`, pixel reads with `getImageData`, image round trips and pixel differences, and comparisons involving OffscreenCanvas. These include consistency checks beyond a single canvas hash. | `jS[$L]` at 426267; `jS[iW]` at 427091; `jS[fs]` is `getImageData` (declaration at 179725); readback/consistency code around 474299–479615. |
| Fonts/text metrics | Measures `mmmmmmmmmmlli` at `100px`, compares candidate font widths with fallback families, and includes explicit font-family lists. TextMetrics and canvas API properties also appear in integrity lists. | `jS[uX]` at 465629; method alias `jS[of]`; analogous `castle.js` helper `KG[IZ]` at 439688 explicitly uses decoded `measureText`. |
| WebGL | Context creation, `getParameter`, renderer/vendor inspection, debug-renderer extension paths and API-integrity lists. Firefox and other engines have different collection branches. | `jS[rs]` is `getParameter` (179599); calls at 424073/424143 and 515853/515951; decoded worker source at 458228. |
| Window/worker identity | Dedicated-worker code reads UA, platform, device memory, hardware concurrency, language(s), OffscreenCanvas WebGL values and available high-entropy UA data. Shared-worker code reads UA and UAData fields. Unsupported APIs have explicit fallback/error paths. | Decoded embedded dedicated/shared-worker strings at 458228/458253; external `cw.js` and `csw.js` provide corresponding worker resources. |
| Automation/API integrity | `webdriver` plus other automation-related names; prototype/property inspection; native-function source checks; deliberately invalid canvas method calls and captured error text. Presence of a name is not a finding against either tested browser. | `jS[_f]` = `webdriver` at 171979; prototype-property list around 511673; canvas source/error checks around 471285–471860; decoded error strings at 543724/543742. |
| Touch/interaction | Keyboard, mouse, touch, wheel, scroll, resize, gesture and motion event names; listeners and event-processing code; event `isTrusted` recorded alongside event information; visibility/focus-related events. | Event list at 224270; `isTrusted` at 290339; corresponding listener configuration in later bundle code. |
| Timing | `performance`, `timeOrigin`, clock helpers and navigation-entry timing differences such as DNS/connect/response intervals. This establishes timing collection capability, not a known timing contribution to a score. | `JS[Oc]` = `performance` at 210889; `jS[vA]` at 210978; `jS[lA]` at 211561; navigation timing code also visible as `KG[QZ]` at 444312 in `castle.js`. |
| Storage/environment | Local/session storage access and checks, cookies, navigator/screen properties, plugins/MIME types and feature availability. Availability checks may themselves be informative. | `JS[bc]` local-storage references around 208927 and 444655–444974; navigator/screen property lists around 511673; typed configuration includes cookie/storage options. |
| Audio | `AudioBuffer.getChannelData` / `copyFromChannel` appear in API-integrity lists; AudioContext appears in feature checking in the companion bundle. This inspection did **not** establish an oscillator/offline-audio waveform fingerprint collector. | Decoded `AudioBuffer` string at 450512 and preceding method list; companion `castle.js` AudioContext reference at 434652. |

## Typed API versus scoring model

`castle.d.ts` declares `configure`, `createRequestToken`, `page`, `form`,
`custom`, form-submit helpers, storage/cookie options and optional token
injection. Event parameters can carry user identity/traits and custom properties.
These declarations describe the integration API. They do not expose raw
fingerprint schemas, bot/abuse model weights or a function mapping a canvas,
font, timing or interaction result to a score.

The comparison's fixed **25/45** versus **16/32** scores therefore cannot be
decomposed into a 9-point bot or 13-point abuse penalty from this package. The
absence of named diagnostic flags also does not identify which underlying
inputs affected the numeric scores. Browser consistency checks are a plausible
area to investigate because the SDK contains them; they are not an established
explanation for these measurements.

The parent comparison found stable scores through normal repeats/reload and
private-window runs. It separately observed one Cloakfox device identifier
across normal/private/reopened-private contexts, versus three Firefox
identifiers. That is evidence of different identity continuity, not proof that
continuity caused the higher scores. Raw identifiers are intentionally omitted.

## Unknowns and version limitation

This public 2.8.5 package is older than newer/private SDKs that a Castle customer
may receive. The package cannot establish which version or settings another
site uses, including Grasshopper, or reproduce its server-side policy.
Conditional probe execution, collected values in the actual runs, proprietary
model features/weights, network/account/history effects and score calibration
remain unknown. Do not present this table as an exhaustive list of what Castle
currently measures or as an attribution of the observed score difference.


## Follow-up: offline execution and current documentation

The legacy2.8.5 SDK was also executed from a separate loopback-only static
server in a disposable installed-Cloakfox159 profile. It used a dummy
publishable key and `connect-src 'none'`; the fixture has no Castle forwarding
route or API secret. A separate instrumented run recorded these invocations:

| Observed invocation | Count in the instrumented run |
| --- | ---: |
| Canvas `measureText` |313 |
| Canvas `fillText` |104 |
| Canvas `getImageData` |24 |
| Canvas `toDataURL` |8 |
| `Function.prototype.toString` |159 |
| `Object.getOwnPropertyDescriptor` |334 |
| WebGL `getParameter` |2 (RENDERER7937) |
| WebGL `readPixels` |1 |
| `OffscreenCanvas.getContext` |5 |
| `performance.now` |18 |
| `performance.getEntriesByType` |1 |

Other observed reads included UA, platform, oscpu, hardwareConcurrency,
languages, webdriver, plugins/MIME types, screen dimensions, timezone and
storage. Listener registration included mouse, keyboard, touch, wheel,
composition/input, copy/cut/paste, focus, visibility, fullscreen and pointer
entry/exit. Registration proves monitoring capability; it does not prove every
registered event occurred. HTML media codec capability checks also ran.
The `mmmmmmmmmmlli` font-width probe executed. Window canvas requested2D and
WebGL contexts; OffscreenCanvas requested both as well.

Both an uninstrumented fixture run and an instrumented fixture run generated
opaque local tokens. They were never submitted for scoring or decoded into a
server fingerprint. Instrumentation changes function descriptors/source and
can affect integrity branches, so these counts are evidence for this diagnostic
execution, not exact counts for the earlier native-UI paid comparison. The
optional SDK debug callbacks returned no raw diagnostic fields. No new paid
measurements were made; the original ten-slot ledger remains intact.

A separate REA6.5.0 CLI static analysis archived the package graph locally.
Obfuscation and static graph reconstruction do not reveal the remote model.

Current public [Browser SDK documentation](https://docs.castle.io/docs/sdk-browser)
describes a newer3.x integration: the browser puts device/behavior information
in a short-lived opaque token; the site's backend submits it for evaluation.
It also documents differences from legacy2.x client-event methods. This lab
still uses pinned2.8.5 and calls `createRequestToken`, not `page/form/custom`.
The local backend sends `/v1/filter` a registration-attempt event, the token,
HTTP header context and configured IP. It used loopback IP in the paid runs,
so those runs cannot establish public-IP reputation behavior.

Castle's [device-fingerprinting documentation](https://docs.castle.io/docs/device-fingerprinting)
also describes cross-checking OS claims against graphics/screen evidence,
using account/context information, and trying to recognize devices despite
storage resets or private browsing. These are vendor-described capabilities,
not a finding that every one occurred in our runs. Distinct local container
hashes therefore do not guarantee different Castle-assigned device IDs.

The [risk-scoring documentation](https://docs.castle.io/docs/risk-scoring)
describes models using device history, account/event context, interaction
features and reputation inputs. It does not publish the scoring weights.
Consequently the observed25/45 versus16/32 result still has no proven
per-feature attribution; all ten responses contained no named signals.


## Focused audio follow-up

The [audio audit](castle-audio-audit.md) separates static integrity references
from observed execution. Focused offline traces did not execute AudioBuffer
methods; one observed an AudioContext availability read. Independent installed
browser testing confirmed a partial-read consistency defect in protected
copyFromChannel, not a demonstrated hardware-identity leak or Castle score cause.
No production changes or paid API calls were made during this investigation.
