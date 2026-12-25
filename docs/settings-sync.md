# Cloakfox Sync local pilot

**Test with disposable profiles on one computer.** This is an opt-in development feature. It has no public service and has not had an independent security review.

## Start a test

1. Use a development build with the sync modules. Start the relay from the repository root with Node 22.13 or newer. The browser and server use the same fixed loopback endpoint. Only one server can run at a time.
2. In the first profile, open **about:cloakfox → Sync**. Choose a nickname, select the permanent containers to share, and choose optional categories. Select **Create group**.
3. Select **Add device**. In the second profile on the same machine, paste the invitation or open an image of its QR code. Enter a nickname and select **Join group**.
4. On the owner profile, select **Check for request**. Compare all eight words on both screens before approving. Reject any mismatch. Invitations expire after five minutes and accept one request. Delete screenshots and clear copied codes after use.
5. On the second profile, review each container. Link an existing one, create a separate one or skip it. Confirm opening pages and site rules separately. Check local proxy settings before accepting routing. Use **Sync now** to refresh the view after changes.

```sh
mkdir -p "$HOME/.cloakfox-sync-pilot"
node scripts/sync/relay.mjs "$HOME/.cloakfox-sync-pilot/relay.sqlite"
```

Stop the server with Ctrl+C. Start it again with the same database to resume. A warning about Node's SQLite API is expected on Node 22. The packaged JavaScript dependencies are already included. Run `sh scripts/sync/bundle.sh` only to reproduce them from the lockfile.

## What moves between profiles

| Shared | Stays local |
| --- | --- |
| Name, icon and color of chosen permanent containers | Local container numbers, seeds, browser identity and display overrides |
| Optional language and timezone | Coordinates and OS location grants |
| Optional opening pages and exact-host rules | Proxy configuration, credentials, extension grants, temporary containers, browsing data and sessions |

Every group member can read and modify the shared settings. **Skip** controls local application only. Optional categories are fixed at group creation. Use separate groups for separate trust boundaries. The pilot supports up to eight profiles, 500 records including deletion markers, and a bounded snapshot size. Choose harmless test URLs without access tokens.

## What happens during failures

- **Offline** — Settings remain available. The browser compares current settings with its last applied values after reconnecting. A failed management action such as approval or deletion may need repeating. Normal polling is every 45–60 seconds. Selected local changes trigger earlier checks. Errors back off up to five minutes.
- **Conflicts** — Independent changes merge. Choose local or group values for concurrent changes to one field. Region, opening pages and site rules are each resolved as a unit. Keeping a local value publishes it to the group.
- **Stop sharing** — Unlinks a record across the group. Removing a local container also produces an unlink. No remote change deletes a local container or clears its site data.
- **Pause** — Stops scheduled sync for this profile. Resume to reconcile edits. **Disconnect locally** deletes the local pairing state only. Use **Remove** on the owner profile to revoke access.
- **Leave or remove** — A leaving profile loses relay access. The owner updates the signed membership on the next sync. Owner removal updates membership and re-encrypts the current snapshot in one server commit. Previously downloaded copies remain available to the removed profile.
- **Recovery** — If a paired profile loses access to OS key storage or is copied to another path, disconnect locally and pair again. If the owner is lost, create a new group from local data. A separate encrypted container backup can also recover settings, including identity seeds. Keep that backup and password safe. There is no operator recovery or owner transfer.
- **Delete server data** — The owner can delete the group and invitation. Local settings remain. The relay retains the group ID to block recreation and short-lived request IDs for replay protection. Stop and discard a dedicated test database to remove all pilot metadata.

## Security and implementation review

The [client](../additions/browser/components/cloakfox/CloakfoxSyncClient.sys.mjs) uses a stable random record ID per shared container. [Firefox integration](../additions/browser/components/cloakfox/CloakfoxSync.sys.mjs) stores the mapping, last revision, pending shares and merge bases in an encrypted profile-local SQLite row. OSKeyStore protects its encryption key. Profile snapshots omit the database. Firefox's ordinary settings and site data retain their usual storage formats.

The [crypto module](../additions/browser/components/cloakfox/CloakfoxSyncCrypto.sys.mjs) uses [jose](https://github.com/panva/jose) with Web Crypto. ES256 signatures cover requests, membership and snapshots. [Multi-recipient JWE](https://www.rfc-editor.org/rfc/rfc7516.html) wraps a fresh content key per snapshot for current members with ECDH-ES+A256KW and encrypts with A256GCM. The owner approves the requesting public keys after the word comparison. Each device retains its own private keys.

The [relay](../scripts/sync/relay.mjs) accepts signed JSON POSTs only on HTTP loopback at 127.0.0.1 port 47831. It verifies membership, request timestamps and one-use nonces. It serializes conditional writes and keeps only the current encrypted group snapshot. It can see public keys, group membership, category names, revisions, traffic patterns, invitation information and the requesting nickname during pairing. Do not forward this port or expose it through a proxy.

**Remaining release gates**

- The pilot assumes a trusted local machine. The libraries implement the cryptographic primitives. The invitation flow, membership protocol and recovery integration are application code requiring independent review. A compromised endpoint can read data. A malicious relay can deny service or isolate clients on different views. Remembered revisions detect simple rollback but cannot establish freshness for a new client.
- Local SQLite and Firefox's settings stores have separate transactions. Reconciliation retries interrupted writes. A crash between creating a Firefox container and saving its mapping can leave an unlinked local container. Check for it and link it manually before creating another.
- Full snapshots, a single owner, local HTTP and manual server retention are pilot choices. Cross-machine deployment requires authenticated HTTPS, deployment and abuse controls, a retention policy, recovery testing and an independent security review.

## Verify

Run the isolated tests with `node --test tests/sync/local.test.mjs`. With the local relay running, Selenium and geckodriver installed, set `CLOAKFOX_BIN` to the development executable and run `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 python3 tests/sync/probe_local.py`. It launches temporary profiles and deletes its test group on success.

Bundled dependencies include [jose](../scripts/sync/JOSE-LICENSE.md), [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) and [jsQR](../scripts/sync/JSQR-LICENSE).
