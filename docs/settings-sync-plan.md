# Account-free settings sync for Cloakfox

See the [local pilot guide](settings-sync.md) for implemented behavior, tests and remaining release gates.

**Proposal for priority 3 · Firefox desktop · Off by default**

A user creates a sync group on one profile, approves a second profile and chooses which container settings to share. Both profiles can then work offline. Each catches up when it reconnects. A group can span machines or separate profiles on one machine.

## What to take from Brave

Brave's [setup guide](https://support.brave.com/hc/en-us/articles/360021218111-How-do-I-set-up-Sync) describes a device list, category controls, QR pairing and a word code. The manual code uses 24 words plus a rotating word. The [Sync v2 design](https://github.com/brave/brave-browser/wiki/Brave-Sync-v2) describes a shared random seed, client-side encryption and an operator-run service. Its [server](https://github.com/brave/go-sync) implements Chromium's sync protocol. The service sees metadata even though record contents are encrypted. Brave's [retention policy](https://support.brave.com/hc/en-us/articles/360047642371-Sync-FAQ) removes server data after 12 months of inactivity and keeps local copies.

Adopt the account-free experience. Keep the Firefox implementation independent of Chromium and Brave infrastructure. Use a one-time invitation with explicit approval so users never need to share a permanent group secret to add a computer.

## What the user sees

1. In **about:cloakfox → Sync**, select **Create group**. Name this profile, select containers and review the categories before any upload.
2. Select **Add device**. The existing profile shows a one-use invitation for five minutes. On the other computer, select **Join group** and paste it. Offer QR as another encoding of the invitation once a scanner is available. Never send an invitation to an external QR service.
3. Compare the same verification words on both screens. Approve the named profile on the existing device. Reject mismatches, cancelled sessions, reuse and expired invites.
4. Preview what will be added or changed. For a matching name, explicitly link an existing container, create a separate one or skip it. Never merge by name alone.
5. Show last successful sync, pending changes, conflicts, paired profiles and **Sync now**. Make **Pause**, **Leave this group**, **Remove device** and **Delete server data** separate actions with clear consequences.

**Example.** Work has local container ID 4 on a laptop and 9 on a desktop. Changing its color on the laptop updates the desktop's Work container. Its cookies, login sessions and identity seed stay on the desktop. An unrelated desktop container numbered 4 stays untouched.

## Scope and privacy

| Data | First release |
| --- | --- |
| Selected permanent containers | Name, color and icon. Create new containers with fresh local seeds. |
| Optional settings | Language, timezone, start page and exact-host routing rules. Preview first. Require approval for routing changes. |
| Local only | Identity seeds, hardware and display overrides, coordinates, proxy routes and credentials, OS permissions, extension grants, temporary containers and private sessions. |
| Outside settings sync | Cookies, site storage, history, passwords, bookmarks, open tabs and profile files. |

Skip automatic routing into newly created containers until the user confirms local network settings. Never silently replace a proxy with a direct connection. A device joining a group can read the group's shared categories. Local filters control what gets applied and are not an access boundary. Use separate groups for separate trust domains.

## Implementation sequence

### 1. Prove the data model with two disposable profiles

Add a privileged `CloakfoxSync.sys.mjs` coordinator under `additions/browser/components/cloakfox/`. Register it in the module build manifest. Use a separate settings view packaged through `jar.mn`. Keep keys and network operations in the parent process.

Extract field validators from [container workflows](../additions/browser/components/cloakfox/CloakfoxContainerWorkflows.sys.mjs). Its backup importer creates containers and rejects existing rules. Repeated sync needs an update path with a separate, versioned allowlist. Never serialize the whole backup or preference tree.

Use random group-scoped record IDs and a local mapping to Firefox container IDs. Store revisions, pending operations, deletion markers and the last applied values in a profile-local SQLite database. Queue edits durably. Journal changes before applying Firefox settings and reconcile interrupted writes on startup. Suppress feedback from remote writes.

**Exit test** — Two profiles with different IDs converge through an in-memory test service. Replaying a batch, restarting halfway through or receiving an unknown schema never duplicates or overwrites unrelated data. Inspect outgoing records for excluded fields.

### 2. Pair devices and encrypt records

Select a maintained, reviewed pairing and group key management implementation compatible with Firefox's parent process. Require authenticated pairing, independent per-device credentials, authenticated encryption, key rotation and versioned records. Review the threat model and library choice before connecting real profiles. Never design a custom cipher or derive encryption keys from a short pairing code.

Keep private device keys in OS-protected storage, scoped to the profile. Exclude them from exports and prevent restored profile copies from silently impersonating a device. Require re-pairing when key storage is unavailable or a profile is cloned. Bind records to group, category, ID, version and key generation. Reject altered records, unauthorized writers and stale revisions. Detect rollback against locally remembered state. Document what a new device cannot verify without an existing trusted device.

**Exit test** — A hostile test relay cannot read settings or substitute a device undetected. Replayed invitations, stale writes, unavailable key storage and modified ciphertext fail safely. No secrets in logs, URLs, crash annotations or telemetry.

### 3. Run a private relay pilot

Use an isolated HTTPS service with a local development deployment first. Store encrypted records, opaque IDs, device public keys, membership, revisions and bounded invitation state. Provide registration, one-time pairing, conditional writes, incremental reads, revocation and deletion. Enforce authentication, request limits, quotas and expiry. Avoid logging payloads and invitation material. Disclose visible metadata including IP addresses, activity times, record sizes and group membership.

Sync at startup, after a short delay following edits, on reconnect and periodically with jitter and retry backoff. Both devices need to be online together only for initial approval. Start with one managed endpoint for the pilot. Leave production hosting, retention, deletion deadlines and optional self-hosting open until the pilot review.

**Exit test** — Restart the relay, disconnect a device, simulate an outage and reconnect. Previously saved local settings remain usable throughout. A server reset must never be interpreted as an instruction to erase local containers.

### 4. Resolve conflicts and recover safely

Merge independent field changes from a common revision. Surface concurrent edits to the same field side by side. Treat region settings as one unit. Never use device clocks to resolve conflicts. Sync deletion as an unlink with a retained deletion marker. Preserve local site data. Require a fresh reconciliation if a device returns after marker expiry.

Removing a device blocks future requests and rotates access keys for remaining devices. Re-encrypt current records before resuming writes. Previously downloaded data cannot be recalled. Leaving preserves local settings. Deleting the group requires confirmation, invalidates outstanding invites and stops offline clients from recreating it on reconnect.

For the first release, require an existing paired profile to approve a new one. If all are lost, create a new group from a trusted local copy or a separately saved encrypted container backup. The existing backup can restore identity seeds, so explain this explicitly. No operator-assisted decryption or permanent recovery phrase in the first release.

**Release gate** — Test conflicting edits, deletion while offline, device loss, revoked devices reconnecting, restored profiles, mixed client versions and interrupted rotation. Require independent security review before enabling public enrollment. Keep sync opt-in.
