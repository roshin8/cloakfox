# Remaining GPU catalog options

Source audit on 2026-10-29. This note does not add an option or expand runtime
admission. No browser, build, installed application, personal profile, network API
or Chromium input was used or changed for this audit.

## What the current toggle does

Settings already exposes **Use observed GPU compatibility** for the selected
container (`content/settings.html:269`). It requests a matching entry in the
generated observed registry; it does not load arbitrary source observations.
It requires **Use a reference-based GPU profile**, canonical software rendering
and container GPU persona profiles. Explicit off persists; an incompatible
explicit on is rejected. The parent override layer may automatically choose
observed mode for a matching identity when the user has not saved a choice
(`CloakfoxOverrides.sys.mjs:274`). Page reload and worker restart are required.

Existing privacy controls are separate. **Restrict precise GPU readback** is
required while canonical software rendering is on (`settings.html:533`);
disabling readback protection is not a way to admit another measured profile.

## What is excluded and why

`scripts/generate-gpu-reference-profiles.py:38` scans all 886 source paths. Its
ordered categories, recomputed from the bundled corpus during this audit, are:

| Category | Source paths | Meaning |
| --- | ---: | --- |
| Admitted exact execution equivalence | 23 | Nine Windows identities sharing the three validated legacy capability contracts. |
| Incomplete or inconsistent source | 42 | Missing/incomplete context evidence or mismatched GPU ownership. Do not invent a pair. |
| Unsupported OS binding | 337 | 156 macOS and 181 Linux paths. The observed catalog currently binds to Windows; this count does not prove backend incapacity. |
| Unsupported family | 23 | 21 `other` and two `apple` Windows paths lack an admitted observed-family mapping. |
| Capability pair not execution equivalent | 461 | Complete Windows Intel/AMD/NVIDIA paths differ from all three validated contracts after existing privacy exclusions. Each needs evaluation; this count is not a measured execution-failure count. |

These categories are ordered and mutually exclusive. For example, the OS category
can also contain unsupported families, and incomplete paths can have several
blockers. The 42 incomplete/inconsistent paths contain 65 incomplete-context,
seven not-recorded-context and four mismatched-owner blocker entries.

The authoritative generated receipt is `catalog-expansion.json`; the corpus is
`additions/cloakcfg/gpu-full-reference-records.json.gz`. The admission comparison
uses both contexts' parameters, extensions, shader precision, context attributes
and initial stencil state (`execution_projection`, generator line 23).

One concrete complete but unvalidated example is source record
`sha256:8abc1d2df1742baac53e39f156222a49e392e564ba62ffade7d9a0e1109317a3`
(Firefox, AMD Radeon HD 5850). Its projection differs from a validated contract
only in WebGL2 `MAX_SAMPLES`: four instead of eight. That is a candidate for
bounded validation, not evidence that this backend cannot execute four samples.

Other complete records need more than a different label. Record
`sha256:070d5766de375fc84fd89acee5c83f5dce08488fe8f35519af1547295480ee04`
(Chrome, AMD RX 6800 XT) also records Chrome context-attribute fields and extension
APIs such as `WEBGL_multi_draw`, `EXT_clip_control` and `WEBGL_polygon_mode`.
Gecko and the canonical backend must implement each advertised operation; copying
extension names or return values would not implement those capabilities.

## Safe configurable expansion

1. Add an optional local **Show unvalidated GPU records** diagnostic view. List
   source identity, complete/incomplete state, exclusion reason, differences from
   validated contracts and whether runtime execution has actually been tested.
   This display option can cover the full dataset without changing admission.
2. Evaluate new complete contracts in increasing scope, starting with the
   four-sample example. Preserve immutable source pairs and label any explicit
   Firefox adaptation separately. Incomplete records need additional trustworthy
   source evidence rather than guessed values.
3. Implement missing native semantics where needed: extensions and error
   behavior, resource allocation limits, shader translator budgets and precision,
   initial/mutable state, renderbuffer sample handling, and coherent WebGPU
   policy. Add OS/family descriptor mappings only with a coherent persona.
4. Validate each whole contract under the canonical backend, then add it to the
   immutable JS/C++ catalogs. Keep the native checks in
   `patches/cloakfox-reference-gpu-profiles.patch:183` (actual capacities and
   implemented extensions) and line 132 (shader precision), plus exact-owner,
   source, secret and descriptor checks in `CloakfoxGPUProfileCore.hpp`.
5. If user selection is added, offer only validated executable profiles for
   activation. Keep a saved explicit request distinct from activation status and
   preserve per-container settings. Recheck both contexts, workers, restart,
   isolation and privacy exclusions with the existing GPU probes.

A switch cannot supply missing native APIs, shader/resource behavior or missing
source evidence. An **Allow unsupported profiles** bypass would therefore make
claims without execution support. The proposed diagnostic view is implementable
independently; expanded executable selection remains native implementation and
validation work. Existing timer/debug-shader exclusions, precise/PBO readback
restrictions, own-container/site secrets and prohibition on host-GPU fallback
remain requirements.

## This audit's change and verification

The settings explanation now separates incomplete source evidence, unmatched
validated contracts and native execution rejection. The matching future runtime
probe expectation was updated. The existing Node container-rendering UI suite
passed all 17 tests, and the scoped tracked diff passed `git diff --check`. No
browser runtime probe was run for this text-only correction.

Paths beginning `content/` and module filenames above are relative to
`additions/browser/components/cloakfox/`; repository-root paths are written in
full relative form. Counts come from offline source inspection, not new native
execution evidence.
