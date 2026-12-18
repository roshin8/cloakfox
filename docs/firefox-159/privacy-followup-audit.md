# Firefox 159 privacy follow-up audit — 2026-10-29

Scope: audio writes/acquisition/reuse, local API integrity, GPU reference
admission, and container/private linkability. All runtime fixtures use local
synthetic data and disposable headless profiles. No Castle measurements, media
capture, public fingerprinting services or Chromium build operations are used.
This audit does not establish universal fingerprint resistance.

## Confirmed issues and repairs

1. **Audio buffer reuse compounded noise.** Acquiring an exposed AudioBuffer
   for an AudioBufferSource moves its JS arrays into shared backing. The next
   read treated this backing as fresh engine output and transformed it again.
   The two-channel lifecycle probe reproduced the drift through three reuse
   cycles on the prior installed app; its native control stayed unchanged.
   `cloakfox-audio-buffer-provenance.patch` retains provenance on acquired
   storage. Copying and materializing that view preserve the existing protected
   samples and subsequent script edits. Fresh renderer output remains protected.

2. **Known-input audio calibration.** The old per-index multiplier depended on
   the site seed but not the input. A separately rendered constant revealed a
   reusable pattern: dividing a protected triangle waveform by that pattern
   reduced maximum error from approximately 0.005 to 0.00000006. This is an
   approximate recovery result, not exact native bytes or a Castle attribution.
   Complete immutable channel data now supplies an internal SHA-256 digest;
   the digest is bound into the existing site/container/private-session HMAC.
   Different contents receive different extraction sequences. Partial reads
   reuse the complete input's digest and absolute offset, not a digest of the
   requested slice. Only immutable shared backing caches its digest, and backing
   replacement/restoration clears the cache. Repeated identical graphs remain
   deterministic. The existing transformation amplitude is not reduced.

3. **Failure paths could expose unprotected audio.** Analyser scratch allocation
   previously fell back to the raw FFT array. Required hashing/derivation failures
   must likewise not be confused with intentional disablement. These paths now
   withhold raw output: analyser reads leave the caller's destination unchanged;
   AudioBuffer reads/materialization provide silence on required crypto failure.
   Master-off, explicit zero audio seed and policy exceptions remain distinct,
   intentional native cases. Production helper adapters inject allocation,
   digest and derivation failures without exhausting system memory.

`cloakfox-audio-content-binding.patch` changes native buffer/analyser paths;
`additions/cloakcfg/CloakfoxSiteSeed.hpp` supplies the shared helper and is copied
into the source tree. It is deliberately absent from the native tail patch to
avoid applying the same header changes twice on a clean setup. Existing normal
HMAC messages are unchanged unless an audio content key is explicitly supplied.
Full analyser time-domain/FFT inputs are bound before short destination reads;
float/byte conversions use the same protected values and FFT smoothing state is
never modified by extraction noise.

## Other audited surfaces

The installed pre-repair app passed all seven existing local suites:

- Realm/API-brand checks: 222 assertions, including initial about:blank,
  srcdoc, regular frames, dedicated/shared/service workers and policy changes.
- GPU observed profiles: 8,419 assertions covering nine admitted paired records.
- GPU protected reference profiles: 1,707 assertions covering four paired records.
- WebGPU canvas/device ownership: eight assertions with WebGPU enabled and real
  adapters; no inconclusive headless-adapter results.
- Container state, AudioWorklet policy/isolation and private/site identity
  probes passed, including two different temporary-container personas.

The GPU source/admission review found no confirmed owner or capability defect.
The full corpus still contains records that lack source evidence, OS/family
bindings or validated executable contracts. This audit does not admit those
records or bypass native capacity, precise-readback or host-fallback guards.
See `full-fpgen-gpu/remaining-options.md` for the catalog boundary.

## Residual limits

AudioWorklet input perturbation is intentionally tiny and is not a canonical
host-independent DSP implementation. It changes raw bytes but can disappear
from coarse quantized/spectral statistics computed by a processor. The existing
worklet test proves distinct raw hashes, not concealment of every such statistic.
This audit did not establish an identifying host fingerprint from those
statistics. Buffer/analyser content binding is not a claim to cover arbitrary
processor messages, averaging, all signal-processing graphs or remote scoring.

Reading a renderer-produced AudioBuffer still exposes the protected view that
script can edit and subsequently feed into DSP. The provenance repair prevents
repeated transformation of the same view; it does not introduce independent
presentation and DSP backing stores.

Shared IPs, account logins, deliberately identical coarse personas and server
history can still link sessions. Separate local seeded outputs are not proof
of distinct identifiers assigned by a proprietary server.

## Verification record

Maintained probes added:
`probe_audio_buffer_lifecycle.py`, `probe_audio_calibration.py`, and
`probe_audio_analyser_consistency.py`; the existing partial-read probe remains
part of acceptance. `test_audio_content_seed.py` exercises production helper
failure handling, caching and scope. Shared CI invokes it; source-dependent
native audio tests retain their existing Gecko build-job wiring.

Independent review found an initial-derivation failure bypass in the first
content-binding implementation. A failing fault-injection test reproduced it;
the revision separates intentional off/policy decisions from crypto results.
The follow-up reviewer reported no further actionable findings. Local logs,
pre-change copies, patch replay and installed-app evidence are retained under
`.tools159/privacy-audit/` and excluded from this documentation's tracked payload.

## Final installed verification

The signed candidate and installed `/Applications/Cloakfox.app` both passed the
four audio probes plus the private/container probe. All eleven local runtime
suites then passed on the installed 159.0-beta.1, BuildID 20261029162932.
GPU/realm assertion counts remained 8,419 observed-profile, 1,707 protected-profile,
222 realm and eight WebGPU ownership checks, with zero failures or inconclusive
GPU checks. The installed calibration test retained approximately 0.00938 maximum
error after the demonstrated known-input division, versus approximately
0.00000006 before the fix. Identical graph repeats remained stable.

The invalid-identity runtime regression failed on the old installed app and
passed on the candidate and new installed app: required protection failures
withhold raw shared/materialized audio and leave analyser destinations untouched.
The master-off and explicit policy-exception controls retain native samples;
privileged browser audio also remains native.

Full Python unit run: 201 passed, 14 skipped. Full JavaScript unit run: 443
passed. Nine local browser-dependent HTTP/2, HTTP/3 preference and client-hints
checks passed separately. Five legacy public-page tests were not run; these
were among the browser-dependent skips rather than claimed runtime coverage.
Installed binary hashes match the signed tested candidate, and deep/strict
signature plus bundle verification passed after runtime tests. Both native tail
patches replay to the applied files exactly; the copied seed header matches.

The existing profile and all 63 normal tabs were restored. All 293 saved privacy
preference keys matched, except 14 expected monotonic network-state generations.
The previous app and closed profile are backed up. The Castle attempt ledger
remains byte-for-byte unchanged at ten entries; zero new measurements were used.
Chromium sources and its build-input key are unchanged; no Chromium process or
checkpoint was stopped or removed. Scoped independent review has no remaining
actionable findings. Machine-readable summary: `privacy-followup-validation.json`.

### Subsequent AudioWorklet repair

The [AudioWorklet hardening follow-up](audioworklet-hardening.md) replaces the
old data-independent worklet sequence with a full-input-bound keyed PRF, retains
the existing fidelity envelope, and verifies private/container scope and invalid
key handling. Its installed runtime and all fourteen browser-dependent checks
pass. The coarse-statistics/canonical-DSP boundary above remains; the new work
repairs demonstrated calibration without claiming universal concealment.
