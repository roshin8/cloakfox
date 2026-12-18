# AudioWorklet input protection — Firefox 159

Implemented and installed 2026-10-29. The user selected preservation of audio
fidelity: no reduction of sample precision and no increase in the existing
attenuation envelope. This repair targets predictable calibration, not universal
concealment of coarse signal statistics or a canonical DSP backend.

## Reproduced weakness

A local, synthetic OfflineAudioContext/AudioWorklet graph captured a known
constant and a separate triangle signal at the same frame/port/channel positions.
The old 32-bit LCG sequence was independent of input contents. Dividing the
masked signal by the masked constant reduced maximum error from approximately
1.01e-6 to 5.35e-8 (5.3% of the original error). This is a confirmed calibration
weakness, not a Castle score attribution or an exact hardware-identity recovery.

`probe_audioworklet_calibration.py` fails on that installed pre-repair build.
On the new installed build, the calibrated error is approximately 8.39e-7
(82.8% of original error), with repeated identical graphs still stable and the
existing distortion bound retained.

## Change

- The owning document resolves an immutable 128-bit HMAC-derived key on the main
  thread. Derivation includes actual container ownership, top-level site,
  existing audio seed/secret and private-session scope, with a separate worklet
  domain. Existing persona secrets and other vectors' derivations are unchanged.
- A keyed SipHash-2-4 hashes each complete, untouched input copy. Frame, port,
  channel, count and domain use separate fixed-width words, avoiding XOR aliases.
  Float bits are encoded explicitly. A separate keyed PRF for every sample uses
  the block digest and sample index; no short hash feeds another predictable LCG.
- The mask itself performs no allocation, NSS/config access or IPC on the audio
  thread. It changes only JS-exposed copies and connected graph contributions
  to AudioParams. Intrinsic defaults, constants and automation remain native.
- Native/off/exempt and unavailable-key states are distinct. Required key/scope
  failures suppress graph contributions rather than exposing raw samples.
  System-principal browser audio and explicit policy exceptions remain native.
- The previous attenuation cap remains: 0.1–1 ppm before float rounding. Silence,
  signed zero, subnormals, exceptional values and finite magnitude bounds retain
  their previous behavior. There is no quantization or larger noise amplitude.

Keys follow the engine lifetime and are not written to new preferences or disk.
Normal same-container/site/graph results remain deterministic. Private keys
rotate with the existing last-private-context lifecycle. Recreate worklet nodes
or reload after policy/persona changes: construction snapshots remain immutable,
matching the prior implementation.

Source of truth: `additions/cloakcfg/CloakfoxAudioWorkletMask.hpp`,
`CloakfoxAudioWorkletKey.hpp`, and the ordered tail patch
`patches/cloakfox-audioworklet-content-mask.patch`. Both additions headers match
the compiled source tree, and the tail patch replays exactly against the
preserved pre-change source.

The SipHash rounds follow the authors' [CC0 reference implementation](https://github.com/veorq/SipHash/blob/32d067603b93b47828700880649198e0bfbbcffa/siphash.c).
The offline fixture pins revision 32d067603b93b47828700880649198e0bfbbcffa,
reference hashes and 64 published test vectors. Five extra vectors computed by
that pinned reference cover 64, 255, 256, 552 and 1024-byte inputs. Tests compare
aligned and unaligned mixed byte/word input paths, including length wrapping.

## Verification

Installed `/Applications/Cloakfox.app`: 159.0-beta.1, BuildID 20261029172344.
The signed candidate's tested native binary hashes match the installed app;
deep/strict code-signature and bundle checks pass after testing.

- 203 Python tests passed; 14 browser-dependent cases skipped in the unit-only
  run were subsequently all run and passed on the installed build. These include
  the five previously unrun public-page checks, HTTP/2, HTTP/3 preferences and
  client hints. The HTTP/3 preference checks do not establish full QUIC wire parity.
- 443 JavaScript tests passed. Shared CI invokes both new native-helper unit tests.
- Ten focused installed runtime suites passed: worklet calibration, worklet
  policy/fidelity/failures, actual worklet scope/private rotation, audio partial
  reads, buffer lifecycle, buffer calibration, analyser consistency, general
  private/site isolation, API realms and container storage/cache state.
- Worklet scope uses two real temporary containers with different Windows/NVIDIA
  and macOS/Apple personas. Actual userContextId/privateBrowsingId are asserted.
  Normal, cross-site and private hashes differ; private repeats remain stable;
  closing all private contexts and reopening rotates the private result while
  normal identities remain unchanged.
- Invalid-key coverage checks every channel on every processing block, including
  all six constant channels. A graph-fed AudioParam with intrinsic value .125
  retains .125 when graph contributions are suppressed. Independent control and
  automation values remain unchanged.
- Independent review found a test false-pass risk: the first invalid-key check
  inspected only one channel. The accumulated all-channel/all-block check fixes
  it. Revised code/tests have no remaining actionable review findings. An initial
  scope fixture also selected the most-recent private window for a normal case;
  actual-origin-attribute assertions caught it, and explicit normal-window
  selection plus the real last-pb-context-exited notification resolved it.

The standalone optimized mask-only benchmark on this Mac measured approximately
3.1, 23.1, 92.6 and 185.5 microseconds per 128-frame block for 1, 8, 32 and 64
copies. The 64-copy result is 7.0% of a 48 kHz quantum. This excludes JS/DSP cost
and is not a realtime guarantee: at Gecko's 768 kHz maximum, 64 copies exceed the
166.7-microsecond quantum. Large/extreme-rate graphs need separate deadline
validation; no unsupported all-rate performance claim is made.

## Preservation and limits

The app and closed personal profile were backed up; 63 normal tabs were restored.
All 293 privacy preference keys compared unchanged except the expected monotonic
network-state generations. No Castle measurements were made; the ten-entry ledger
is byte-identical. Chromium inputs/sources are unchanged, and no Chromium process
or checkpoint was stopped or deleted.

Coarse quantization, averaging and spectral summaries may still retain useful
structure. The new block-dependent mask does not establish concealment of every
statistic, exact host-independent DSP, or different server-assigned device IDs.
Cross-platform rendering was not tested in this Mac-only task. Real microphone,
camera and screen capture were not needed or invoked; these are synthetic audio
checks, not a new end-to-end Zoom media certification.

Local logs, failed/passing reproductions, source copies, benchmark and installation
receipts remain under `.tools159/worklet-hardening/`; they are not staged for Git.
Machine-readable summary: `audioworklet-hardening-validation.json`.
