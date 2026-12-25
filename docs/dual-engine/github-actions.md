# GitHub Actions: Gecko and Chromium

Use **Build Cloakfox macOS** (`build-macos.yml`) for Apple Silicon builds.
Ubuntu cross-compiles Gecko. macOS packages the DMG and runs the browser
tests. Branch pushes and pull requests build Firefox only. To include Chromium
and coexistence checks, choose **Run workflow** and uncheck `gecko_only`.
Full release tags (`v*`) still require both engines.
Passing builds on `main` publish Gecko betas automatically. Use a tag such
as `gecko-v1.2.3` to prepare a separate stable draft for review.

## Reusing native builds in normal macOS CI

`build-macos.yml` runs current shared checks first, then calls `gecko-engine.yml`
and, when requested, `chromium-engine.yml`. Both also support manual
prewarming, but no extra dispatch is required. An exact matching completed artifact
skips the cold native producer. Missing or expired artifacts cause the existing
native build; a corrupt downloaded artifact fails verification rather than being
used. Standard hosted macOS runners remain selected; the repository is public and
no paid runner, external build service or billing setting is added.

The immutable artifact name contains a versioned SHA256 of committed Git tree
modes and object IDs for the relevant inputs. Chromium covers source/CEF pins,
native patch bytes/locks/apply scripts and build/checkpoint recipes. Client sources
and tests are separate: current patched/control clients and C++ tests always build
from the verified SDK, and the complete current runtime suite always runs. The
source/SDK framework hashes retain their original producer commit/run; current
clients add their embedded hash and current checkout commit. Both identities are
preserved rather than relabeling an old engine as freshly compiled.

Gecko currently reuses a complete package and its matching native test fixtures,
not a bare XUL library. Its conservative key covers patches, additions (including
the extension), settings, branding/assets, bundled fonts, scripts and its native
workflow. Current source-dependent test inputs also invalidate it so those tests
cannot silently disappear on a warm run. Changes to these bundled inputs still
require a cold package build; independent asset repackaging is not implemented.
Ordinary changes outside that boundary can reuse the verified package. Current
browser/library/coexistence tests remain mandatory even on a hit.

These keys mean identical **committed source and declared build recipes**, not
identical current runner bytes. The Chromium SDK retains its original host-content
receipt; Gecko retains Xcode/SDK/Rust/cbindgen versions. A finished relocatable
binary can be tested on a new runner. Exact host-content compatibility remains
mandatory for unfinished compiler-object checkpoint restoration. Source/recipe
changes invalidate reusable artifacts. Changing a moving upstream tool version
without changing a committed recipe does not itself invalidate a completed package;
seven-day artifact expiry bounds reuse, and current runtime gates still apply.

Cross-run discovery accepts only this repository's push/manual producers on main
or codex/firefox-158-port, from the expected platform/engine workflow, with the
specific engine completion gate successful. PR/fork producers, expired artifacts,
wrong engines/platforms/keys and mismatched producer SHA/run are rejected. Downloads
are by immutable artifact ID with `actions: read`; all payload files must match the
sealed size/SHA256 manifest before use. Gecko's original fixture/GPU commit stays
intact and is passed explicitly to their existing verifiers. Current consumer and
producer provenance is retained as evidence.

New native SDK/package artifacts retain seven days; existing checkpoint and runtime
evidence policies remain. The first run of this format must build cold, and actual
hosted cold completion, a later cache hit and end-to-end runtime success remain
pending. Local helper fixtures validate keys, trust, tampering and warm/cold gates;
they do not establish a finished hosted browser.

## Hosted storage evidence

[Initial survey](https://github.com/roshin8/cloakfox/actions/runs/38836571176) executed an actual Metal shader/compute check on standard hosted macos-26 and xcode-27 runners. Both passed. macos-26 selected Xcode26.6/macOS SDK26.5 and initially had approximately95.6GiB free.

[Unused-Xcode cleanup survey](https://github.com/roshin8/cloakfox/actions/runs/38836760626) measured approximately122.0GiB free on macos-26 afterward, with Metal still passing. The xcode-27 image had only45.6GiB afterward and is not selected for source builds.

The source workflow additionally removes unused mobile target platforms and simulator data, only on disposable GitHub-hosted Macs. Its first assessment measured **157.0GiB free** (168,607,563,776bytes), with Xcode26.6/SDK26.5 and actual Metal compute still passing; see [capacity evidence](ci-20261015/capacity-provenance.json). The superseded run was cancelled for a test-placement fix, so that result establishes capacity preflight, not full compilation. It preserves the selected Xcode toolchain and MacOSX.platform. It requires at least128GiB free, arm64, full Xcode, SDK26.5+ and actual Metal execution before downloading source. Its own build stages monitor a10GiB reserve. Before/after capacity reports, per-stage minimum-free samples and build logs are uploaded even on failure. These preflights are budgets; only a completed full build demonstrates capacity for that build.

## What each gate exercises

- Gecko: existing native build/package and Selenium fingerprint probes on macOS/Linux. Browser-dependent Python test outcomes now join the final failure gate. Unit tests also block draft releases. Node tests referencing firefox-src run after patch application in each Gecko build job, rather than attempting to read an absent source tree in the fast unit job.
- Chromium source: pinned source archive size/SHA256, pinned full CEF history and depot_tools revision, official CEF patches, RNG startup repair and ordered Cloakfox native patch locks. The uncommitted identity increment is not part of remote CI until its files are committed; once present the same builder adds and verifies that final patch.
- Chromium packaging: distribution templates supply build scaffolding only. Headers/wrapper come from matching generated/source files and CEF distribution transfer mappings. The framework must have identical source-output, SDK and app-embedded SHA256. The original binary SDK builds a separate negative control.
- Chromium runtime: fresh hosted Mac, verified same-commit archive and framework, actual Metal, complete engine suite with both clients, sandbox/storage isolation and owned TCP/QUIC certificate-rejection tests. Native classes skipping for absent binaries cause failure; CLT-only characterization and source replay are explicitly excluded from this binary-only runner.
- Coexistence: downloads the Gecko DMG and Chromium apps from this exact workflow run, verifies Chromium provenance, then exercises concurrent Gecko158/Chromium containers/personas/storage and pixel privacy. It never uses an installed /Applications browser.
- Release drafts attach the Gecko DMG. Ordinary `v*` tags require both engines and coexistence checks. Gecko-only tags follow the separate process below.

No paid or self-hosted runner is required by this configuration. Hosted job time is bounded below GitHub's six-hour maximum. A cold Chromium run exceeding that bound fails visibly; cached or faster build capacity must then be evaluated rather than reporting success.

## Current verification

All 48 CI helper tests and lint for the six active/reusable/platform workflow files pass locally. Local fixture capacity is simulated at 20 GiB because the development host has less than the production 10 GiB reserve; explicit low-space rejection tests still run. The separate runner-survey workflow retains a pre-existing actionlint error for its `xcode-27` label. The packaging regression for transferred Chromium headers is covered by a failing-then-passing fixture. The full new hosted source build and runtime sequence still need their first successful run; hardware/capacity surveys alone do not establish that result. The ongoing local identity source build is independent and unchanged.

[Corrected full run](https://github.com/roshin8/cloakfox/actions/runs/38838708458) builds commit1288a030a7. Its hosted unit-test job passed; full builds and runtime completion are pending. The existing periodic build watcher now also checks the latest non-cancelled dual-engine CI run and fixes failures within this scope.

## Required upstream library audits

CreepJS and FingerprintJS now run as mandatory runtime gates for Gecko on macOS/Linux and Chromium on macOS. Exact fixture pins, three-sample stability, native controls, detector-warning retention and the strict inconclusive policy are documented in [required library audits](required-library-audits.md). No inconclusive probe allowances are enabled by default. Local runtime verification passed; hosted verification of these new gates is pending.

## Linux GTK build repair

The first full Linux compile reached dom/webgpu and exposed a transitive GTK header dependency introduced by the canonical EGL verifier. The owning WebGPU moz.build hunk now adds MOZ_GTK3_CFLAGS only for GTK, following the existing dom/canvas and gfx/gl pattern. [Failure and verification record](ci-20261015/linux-webgpu-gtk.json). The patch applies and a compile smoke test passes for GTK while checking Cocoa/Android retain no GTK flags; full Linux compilation remains pending.

Workflow concurrency now keeps healthy active full-source builds running while retaining the latest pending corrected run. A platform fix no longer cancels another engine's healthy compilation.

## Live Chromium build progress

Child stages now mirror stdout/stderr to the Actions log as bytes arrive, while preserving the complete original byte stream in each evidence log. Every 30 seconds, including during quiet compilation/linking, the runner emits `PROGRESS` with the stage, child PID, elapsed seconds, seconds since output, byte count and free GiB; it also refreshes `evidence/stage.json`. A completion line records elapsed time and exit code. Quiet output is a diagnostic signal, not proof of a hung compiler. The existing 10 GiB reserve still stops only the pipeline's own process group.

Five real-child regression tests verify output arrives before exit, silent-stage telemetry, nonzero exit preservation, descendants retaining output handles, and complete shutdown output when the storage reserve triggers. The full 14-test CI helper suite and workflow lint pass locally. This change applies to subsequent workflow runs; it cannot modify the already-running runner's loaded script. Active builds are preserved by workflow concurrency, with the newest corrected run pending behind them.

## First hosted Chromium compilation: time limit

Run 38844274069 reached 26,910/58,410 Ninja steps before GitHub enforced the configured 350-minute job limit. The job annotation explicitly reports the execution-time limit; the saved compiler log ends in ordinary C++ compilation. This was not a successful source build or runtime verification. The source evidence artifact preserves the stage logs. [Measured failure record](ci-20261015/chromium-hosted-timeout.json).

The standard hosted runner passed storage/Metal preflight, but the cold build did not fit the single-job time budget. The logging/GTK repair alone does not fix that limitation. The checkpoint implementation below addresses it; hosted handoff verification remains pending. Adding ten timeout minutes alone is insufficient. No paid runner has been selected and no active job was manually cancelled.


## Checkpointed standard hosted builds

The source workflow now chains up to four standard `macos-26` jobs. Each runs Ninja for at most 180 minutes, then interrupts only its owned compiler process group and uploads a gzip checkpoint of the full build workspace. Source, dependency tools, generated files, Ninja state, objects and nanosecond timestamps travel together. No source timestamp reconstruction or cache-hit assumption is used. Later jobs restore at the same absolute root only when the commit, source/patch locks, SDK template, Xcode/SDK and Python match. The macOS content identity policy below supersedes the original runner-image equality check. Safe internal absolute symlinks become relative links; unrecognized external links fail preflight before compilation; the exact installed SDK links described below are recreated after extraction. Archive SHA256, traversal filtering and a 10 GiB creation/extraction reserve protect the handoff. Compression/extraction emit their own progress messages.

Checkpoint uploads use unique same-run artifact names and two-day retention; the workflow uses standard runners and does not select paid machines or increase cache quotas. GitHub's [Actions billing documentation](https://docs.github.com/en/billing/concepts/product-billing/github-actions) describes standard hosted usage for public repositories. Large checkpoint storage/transfer duration and the full hosted path remain unverified.

A final source gate requires actual completed SDK/client packaging; four unfinished segments fail. Only completed source provenance and companion artifacts feed the unchanged mandatory CreepJS/FingerprintJS, native runtime, isolation, transport and same-run Gecko coexistence gates.

Local verification: all 21 CI helper tests and actionlint pass. Real Ninja resumed an owned fixture after full checkpoint restore with no recompilation and classified a budget SIGINT as checkpointed rather than successful. Tests cover byte/identity tampering, traversal/external links, exact timestamps, internal absolute links, reserve refusal, nonzero failures and the workflow's unfinished/failed-segment gate. Independent review raised the absolute-link risk, now covered by normalization plus precompile validation. Full hosted Chromium success is still pending.

## Gecko runtime runner disconnect

The macOS Gecko build in run 38844274069 passed, and GitHub records the required CreepJS/FingerprintJS step as successful. During the separate custom probe suite the hosted runner lost communication; it did not upload raw runtime evidence. The annotation does not establish whether memory, CPU, network or a runner fault caused the loss. [Failure record](ci-20261015/gecko-runtime-runner-loss.json).

A separate reproducible harness defect is repaired: each POSIX probe attempt now owns a process group and cleans its browser/server descendants after success, failure or timeout. Capturing to a temporary file avoids inherited-pipe waits and retains partial timeout output. Strict inconclusive/failure acceptance is unchanged and no allowances were added. Owned descendant fixtures were red before cleanup and green afterward; 5 outcome/process tests, 4 library contract tests and 21 CI helpers pass locally with workflow lint. Hosted verification remains pending; this is not proof of the runner disconnect's cause.

## Linux X11 macro follow-up

The next Linux compile progressed past the missing GTK header and exposed X11's `MapRequest=20` macro replacing `WebGPUParent::MapRequest` at the type references. The owning EGL include hunk now undefines that conflicting macro. The compile smoke reproduces the same diagnostic before the fix and passes with and without X11's definition afterward; the patch applies to the original158 include input, the parity digest is refreshed, and 22 CI helpers plus workflow lint pass. Full Linux compilation remains pending. [Failure record](ci-20261015/linux-webgpu-x11-macro.json).


## Installed Xcode links in checkpoints

The first checkpointed job failed its precompile guard on the legitimate `sdk/xcode_links/MacOSX.platform` link. Pinned Chromium [sdk_info.py](https://github.com/chromium/chromium/blob/154.0.8037.98/build/config/apple/sdk_info.py) intentionally links the selected SDK, platform and XcodeDefault toolchain into this directory. The runner now derives those exact targets from `xcrun -sdk macosx` and `xcode-select`, binds them to checkpoint identity, excludes them from archive bytes and recreates only the verified mapping after extraction. Unrecognized external links, changed targets and occupied/escaping destinations still fail. Tests prove that a forged archive cannot write through these links into the installed SDK. All 23 CI helpers and workflow lint pass, with independent review clear; actual hosted checkpoint size/transfer and complete source/runtime verification remain pending. [Failure record](ci-20261015/chromium-sdk-link-preflight.json).

## First complete hosted Gecko probe report

Run38880746857 finished its macOS runtime job normally: 99 probes passed and 46 failed. The separate mandatory CreepJS/FingerprintJS audit passed all 456 checks across 48 executions; browser-dependent pytest passed five tests. Full runtime verification failed. Of the 46 failing probes, 35 stopped on missing Python imports, and Monaco lacked its pinned asset directory. Both runtime jobs now install the complete canvas/network/pytest/WebSocket requirements before probes and provision the exact Monaco/Firepad versions required by the fixture. A clean Python3.12 installation verifies those imports; the actual published adapter bundles with the pinned esbuild.

Other failures remain unresolved: native appearance tests require same-build xpcshell, codec tests require source fixtures/headers and bundled libraries, the standalone GPU probe needs its explicit library directory, and several browser probes cannot create WebGL contexts. The workflow at that tested commit did not stage the separately built canonical GPU bundle. Missing GPU resources are a provisioning gap, but the report alone does not prove that they explain every native WebGL failure. No probe was skipped or waived. [Failure record](ci-20261015/gecko-runtime-prerequisites.json).

The subsequent provisioning repair carries same-build xpcshell, its runtime files and the exact codec source headers/MP4 corpus in a regular-file archive with commit and SHA256 checks. Codec tests use the final packaged app's libraries. A separate standard macOS job builds the pinned CPU renderer; Gecko consumes only that same-run artifact after commit/manifest verification. Signing refreshes library hashes after nested signing and seals the final manifest with an outer signature; signature and manifest checks run again on the packaged app. The standalone probe receives the installed library directory through an explicit environment variable. Local handoff verification restored seven native startup cases and decoded all 28 corpus cases. A temporary Mach-O app with real copied renderer libraries passed deep signature/manifest verification and the CPU Vulkan shader probe. These are fixture checks, not hosted browser acceptance. [Repair evidence](ci-20261015/gecko-native-inputs.json).

Raw hosted native and protected audit logs additionally identify `FEATURE_FAILURE_CGL_FBO` followed by exhausted WebGL drivers; Gecko's CGL provider reports this when offscreen context creation fails. FingerprintJS returned its unchanged `-1` WebGL sentinel in both native and protected samples, including the headed library audit. The 456 library checks cover their declared canvas/audio/navigator/worker fields and do not establish WebGL availability. The native graphics suite remains required and red; Metal success alone does not establish usable CGL. Adding canonical resources does not establish a repair for native CGL creation. Linux canonical backend coverage also remains unavailable in the current macOS-only builder, without an inconclusive allowance.

## Linux FFVPX video dependency link repair

Run38889379350 progressed through the repaired WebGPU compilation and failed later while linking `libmozavcodec.so`: imported AV1 lifecycle/T.35 code referenced three missing Dolby Vision helpers. Those shared provider sources, their utility metadata implementation and exports were incorrectly guarded as Darwin-only. They now follow the existing video-enabled target guard on every OS; audio-only targets and the Darwin-only additional H.264/HEVC decoder scope remain unchanged. The regression fails for non-Darwin video targets before the fix and passes afterward; actual source objects compile with Unix configuration, the updated original158 hunks apply, and 29 CI helpers plus parity inventory and workflow lint pass. Full hosted Linux linking remains pending. Chromium and macOS runtime jobs were left running. [Failure record](ci-20261015/linux-ffvpx-dovi-link.json).


## macOS checkpoint host compatibility

Run `38889379350` saved its first Chromium workspace successfully: archive bytes
13,633,709,060, SHA256 `fb3ded28b10c344443caaf39634fe59a8e5378c887f020b7f50b0ccafd714a6b`,
compression 1,321.3 seconds. Its next job received a different runner image
(`20261013.0424.1` to `20260907.0351.1`) and rejected the identity before extraction.
Both jobs reported macOS 26.6.2 build 25G83, Xcode 26.6 build 17F113 and SDK 26.5;
those version labels alone do not prove binary compatibility.

The new version-2 identity compares actual host inputs instead of the broad image
revision: full selected Xcode bundle contents, Python runtime source/native files,
recursive external Python Mach-O dependencies, Homebrew CMake/Ninja/ccache kegs and
their installed runtime dependency union. Exact macOS build/architecture, paths,
Python version/executable, source/patch/SDK locks, commit and pinned SDK link mapping
still must match. File contents, executable modes and symlink targets are bound;
host file mtimes are not used as a compatibility proxy. Unresolved external host
directory links and ambiguous/missing dynamic dependencies fail closed. Generated
Python import caches and non-runtime Homebrew install receipts/recipe metadata are
excluded; original Homebrew receipts and runner image remain provenance. This does
not alter any source/object timestamps or relax archive SHA/extraction guards.
Legacy checkpoints retain their old exact identity and cannot be upgraded without
host content evidence.

The source job pins Python 3.12.10 and uses its explicit interpreter/PATH. Small
old/current identity receipts are uploaded with segment evidence, including when
restore fails, and rejection messages identify differing identity fields. A required
post-tool-install fixture proves real Ninja resumes the same native object without
recompilation; a real Mach-O executable/library chain proves external dependency
changes are detected. All 39 helper tests, fixture checks and workflow lint passed;
independent review has no remaining blocking findings. Full hosted fingerprinting,
large checkpoint restore/reuse, source SDK packaging and strict browser/coexistence
runtime verification remain pending. Current running jobs are not retrofitted or
cancelled. [Failure and repair evidence](ci-20261015/chromium-checkpoint-host-identity.json).

## Active workflows

- `build-macos.yml` calls `checks.yml`, `gecko-engine.yml` and `chromium.yml`.
  The Chromium workflow calls `chromium-engine.yml`, which uses
  `chromium-source-segment.yml` to build or resume the SDK.
- `release-security.yml` verifies the pinned Firefox release on version tags,
  relevant pull requests and manual dispatch. The daily schedule remains paused.

Linux and Windows desktop builds are deferred. The previous platform workflows
and one-off diagnostics are available in Git history at `f06884c683`.

## Automatic macOS betas

Pushes and manual **Build Cloakfox macOS** runs on `main`, including
`gecko_only` runs, can publish a public GitHub prerelease. Pull requests,
other branches and tag builds cannot publish a beta. Stable publication
still requires manual confirmation.

The `gecko-beta` job waits for shared checks, the verified macOS package
and all four Gecko probe groups. Chromium and coexistence results are
independent. The job uses the DMG and provenance from that exact run,
verifies the commit, engine key, size and SHA-256, then uploads the DMG
and `SHA256SUMS` to a draft. Both asset digests must match before
publication. The beta is for Apple Silicon and uses ad-hoc signing.

Beta numbers advance per Firefox version, starting with
`gecko-v<version>-beta.1`. Existing tags and drafts reserve their numbers.
The counter lives on GitHub, so it does not change the native build inputs.
A repeat of the same commit with the same package returns the existing
release. A conflicting package stops publication and leaves the original
assets intact.

## Drafting a Gecko release

1. Choose the exact commit tested on `main` by **Build Cloakfox macOS**.
   Shared checks, Gecko package verification and all four Mac probe groups
   must pass in the latest attempt of the newest run for that commit.
   If needed, use **Run workflow** on `main` with `gecko_only` selected.
2. Push a tag such as `gecko-v1.2.3` on that commit. **Release security and
   Gecko drafts** checks the Firefox version against Mozilla’s release history.
   It downloads the tested DMG and provenance from that run, checks the
   commit, engine key, byte count and SHA-256, then creates a draft with
   generated notes, the DMG and `SHA256SUMS`. Chromium and coexistence
   results are independent. Tagging never starts a browser build.
3. Review the draft under **Releases**. The DMG uses ad-hoc signing
   and has no Apple notarization.

Missing or expired artifacts block the draft. The provenance artifact has
14 days of retention. A failed gate leaves existing releases untouched.
If a tag arrived before the tests finished, rerun the release workflow for
that tag after the checks pass. The ordinary `v*` release path still requires
both engines and coexistence tests. Both paths require a verifiable Mozilla
feed. Older published Firefox versions are accepted without warnings.

## Publishing a stable release

Run **Release security and Gecko drafts** on `main`. Enter the existing
stable tag (for example, `gecko-v1.2.3` or `v1.2.3`) in `stable_tag`.
Leave `publish_stable` unchecked to verify the tagged Firefox version without publishing.
To publish after review, run it again with the box checked. The workflow
checks the tagged commit's Firefox version against Mozilla's current feed,
requires the matching unpublished draft, and verifies that the DMG and
`SHA256SUMS` agree. Prerelease tags cannot pass.

Use this workflow for stable publication. GitHub's **Publish release**
button bypasses Actions checks.

The macOS concurrency group is explicitly the original
`browser-build-Build Cloakfox-${{ github.ref }}` with `cancel-in-progress: false`.
Renaming the workflow therefore queues its first successor behind the running
build without cancelling or dispatching a duplicate. Existing running jobs retain
those workflows as loaded at their own commit.


## Chromium runner versus compiler observations

The active job's downloadable log stopped at 18:12:31 UTC on October 16, 2026,
after 15,453 of 58,410 commands. Its last 30-second parent progress message was
18:12:18 UTC, with 81.1 GiB free. The log blob's Last-Modified is 18:12:33 UTC;
repeated CLI downloads remain byte-identical. GitHub still reports in_progress
and has not provided a disconnect annotation. This does not establish whether
the VM/runner, log transport, or build supervision stopped. A hosted runner ID
returning 404 from the self-hosted-runner API is not proof of a disconnect.

A separate harness bug was reproduced: a full Actions stdout pipe blocks the
same loop that enforces the Ninja deadline. The repaired Actions-only pipe/socket
mirror writes without blocking and counts dropped console bytes; the original
child output remains complete in its evidence file. The blocked-pipe regression
now reaches checkpoint with all four million original child bytes preserved.

The source job also starts an independent, lightweight observer thread before
host fingerprinting. Once per minute it writes JSON/JSONL observations and updates
a `Chromium runner telemetry / N` check through the GitHub Checks API. This channel
does not depend on Actions console delivery. Each update is a neutral snapshot,
including its observedAt timestamp; it is not a native-build success result and
cannot leave a new pending check behind after runner loss. The credential is
removed from the environment before launching build children. Snapshots contain
process executable names, CPU/RSS/state and log/stage age, never command arguments.
The checks:write permission is confined to the Chromium reusable-workflow chain.

Compare fresh snapshots and individual PIDs with log growth. CPU totals cover
currently live processes and can decrease when compilers exit. Fresh observations
with growing raw logs indicate a running build even if the console relay is stale;
fresh observations with a stale stage file distinguish a supervision problem.
No output plus no CPU change alone is not proof of a compiler deadlock. Missing
observations still require runner annotations or diagnostic evidence to distinguish
VM loss from network/API failure. Telemetry publishing errors are preserved locally
and do not waive or turn green the mandatory build/runtime gates.

The repository now enables [GitHub runner diagnostic logging](https://docs.github.com/en/actions/how-tos/monitor-workflows/enable-debug-logging)
with ACTIONS_RUNNER_DEBUG=true for subsequent jobs. Existing active jobs are not
retrofitted or cancelled. All 44 CI helper tests, native handoff fixtures and
workflow lint passed; small fixtures use simulated capacity and retain the explicit
low-space negative tests. Hosted telemetry delivery and the active job's actual
failure cause remain pending. [Evidence](ci-20261015/chromium-runner-observation.json).

## Completed run 38972153983: exact Homebrew handoff and runtime inputs

The first Chromium segment finished its compile budget and uploaded a full
checkpoint. Segment two failed before extraction because five Homebrew keg
fingerprints differed: blake3, ccache, fmt, hiredis and xxhash. Their versions,
paths, file counts and sizes matched; the available aggregate receipts cannot
identify the specific differing file bytes or modes. Xcode, Python, macOS and
all other checkpoint inputs matched. This was a compatibility rejection, not a
runner-disconnection diagnosis. The full archive and evidence remain preserved.

Segment one now publishes an immutable same-run/run-attempt snapshot of the
Homebrew tool/dependency union. Later segments validate its commit, run ID,
archive and per-file hashes, exact keg/opt mappings and complete layout before
atomically restoring only existing regular tool files. They then run the same
unchanged host-content identity and checkpoint guards. No workspace source/object
timestamps, archive checks or SDK link protections are relaxed. Per-file restore
differences are uploaded for diagnosis; hosted full restore/reuse is still pending.

Gecko's native build and canonical GPU build passed, and the corrected runtime
suite improved to 134 pass / 11 fail / zero allowances. The required library audit
completed 48 executions and 456 checks with zero failures within its declared
scope; it does not establish native WebGL availability. Three strict TLS probes
lacked ALPS_SERVER. Runtime provisioning now builds the real loopback fixture
against the documented immutable BoringSSL pin, verifies its checkout and hashes,
and retains its provenance. Provisioning and child commands have deadlines.
Network probe partial reports, driver logs and fixture transcripts survive failure.

The canonical GPU probe supports a headful mode, now selected on macOS so the
normal GPU process can run without weakening sandbox preferences. Persistent
per-probe logs and a diagnostic-only hosted CGL capability survey are uploaded.
Native/protected library logs still show CGL_FBO followed by exhausted drivers;
the exact native CGL cause remains unresolved. The native browser probes remain
strict. No hosted GPU/TLS repair success is claimed until fresh results arrive.

The latest queued run also caught a stale appearance-module digest in the
maintained inventory. That committed-source digest is refreshed without publishing
unrelated local identity/native-host work. [Raw failure record](ci-20261015/macos-checkpoint-runtime-38972153983.json).
