# Castle audio follow-up — installed Cloakfox159

Examined public SDK2.8.5 and the installed application with disposable headless
profiles. No microphone, speakers or screen capture was used. OfflineAudioContext
renders synthetic audio without playback. The SDK fixture used a dummy key,
CSP connect-src none and a local server without API forwarding. No Castle risk
measurements or production profile changes occurred. Chromium was untouched.

## What Castle evidence establishes

The earlier static inspection found AudioBuffer.getChannelData and
copyFromChannel references in integrity machinery. That is code capability,
not proof those checks executed in a particular scored request.

Two focused offline SDK traces observed no AudioBuffer method calls, no audio
method Function.toString calls and no audio-prototype descriptor queries.
A constructor-access trace observed one AudioContext availability read. A
second trace kept constructor descriptors native; it also observed no audio
buffer calls. Instrumentation can affect integrity branches, so absence is
bounded to these diagnostic executions. There is still no established
oscillator/offline-audio waveform collector in the inspected Castle run, and
no proven relationship to the25/45 score. Newer/private SDK versions remain
unassessed. The optional SDK debug hooks returned no explanatory diagnostics.

## Confirmed browser consistency gap

A separate local synthetic audio contract test compared the installed build
with the master switch off/on in a disposable profile. This comparison concerns
native versus protected implementation behavior, not a Castle verdict.

- AudioBuffer method names, arity, descriptors, native-function source and
  illegal-receiver errors matched the native control.
- Repeated reads, live-array identity, silence preservation and full-copy versus
  getChannelData equality passed.
- Before getChannelData materializes the channel, copyFromChannel with offsets
  1,17 and128 produced64/64 samples different from the corresponding full-read
  slice. Offset0 matched. The native control matched at every offset.
- After getChannelData, the offset17 copy matched again: behavior depends on
  which read path executed first.

AudioBuffer.cpp applies transformation to a copied subrange in the shared-data
path. AudioFingerprintManager::ApplyTransformation restarts its deterministic
sequence from the supplied seed on each call and receives no absolute sample
offset. Thus a slice uses multipliers for indices0..63 rather than its actual
buffer indices. The already-materialized JS-channel path copies previously
transformed data and is consistent.

This is a distinguishing signal revealing inconsistent privacy transformation.
The test did not establish recovery of real hardware identity or microphone
content. A corrective change should align transformation indices with the
absolute channel offset while retaining the site/container/private seed and
protection. No production fix or installation was made in this investigation.

Local evidence and reproducer are retained under .tools159/castle-audio/:
audio-contract.json, sdk-trace.json, sdk-trace-native-constructors.json and
check_audio.py. These contain no Castle request tokens or credentials.

## Partial-read repair — 2026-10-29

The subsequent repair is `patches/cloakfox-audio-partial-reads.patch`, applied
last in the ordered patch series. The raw shared-buffer read now passes the
absolute sample offset to the existing audio transformation. An affine LCG
skip-ahead computes the matching state in at most 32 iterations. The existing
full-buffer transformation is byte-for-byte unchanged; noise is not disabled,
reduced or replaced with unprotected samples. The already-transformed JS-array
read path is unchanged, avoiding a second transformation.

Site, container and private-session seed selection, policy gates, native API
metadata, receiver errors and bounds behavior remain unchanged. This fixes
read-path disagreement, not every possible audio fingerprinting signal. There
is still no evidence attributing the earlier Castle scores to this bug.

Verification used local synthetic audio and disposable headless profiles:

- The regression reproduced on the previous installed app before the fix.
- The native test preserves legacy full-read output for multiple seeds and
  verifies arbitrary slices, empty/null input and bounded maximum-offset work.
- The runtime probe verifies offsets 0, 1, 17, 128, 1000, 1024 and 1025,
  repeated reads, materialization order, silence, untouched destination tails,
  API metadata and native errors. Protected output differs from the native
  control, proving protection remains active.
- Both the signed candidate and the installed `/Applications/Cloakfox.app`
  passed the audio probe and normal/private/container isolation probe. Installed
  runtime: 159.0-beta.1, BuildID 20261029150522.
- Full unit suites: 200 Python tests passed, 14 skipped; 443 JavaScript tests
  passed. Source-dependent CI jobs now run the native audio regression.
- Independent code review found a CI wiring gap, which was corrected; the
  follow-up review reported no actionable findings. Patch replay reproduces
  the applied native files exactly. Installed signatures verify after tests.

The existing profile was backed up and retained, its 63 tabs restored, and 293
privacy preference keys checked. Only monotonic network-state generations
advanced normally. The installed native binaries match the tested candidate.
Chromium inputs/checkpoints were untouched. No Castle measurements were made;
the attempt ledger remains at 10. Detailed local evidence is retained under
`.tools159/audio-partial/` and is intentionally not committed.

### Subsequent audit

The [privacy follow-up audit](privacy-followup-audit.md) subsequently repaired
buffer reuse and known-input calibration. It binds the effective audio seed to
complete input contents; protected full-buffer hashes therefore change in that
revision even though the transformation's arithmetic and amplitude remain the
same. The byte-preservation statement above describes the partial-read-only
revision. Saved persona secrets and site/container/private isolation remain in
place. Neither investigation attributes a Castle score or uses new credits.
