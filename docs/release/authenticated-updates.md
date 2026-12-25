# Authenticated update release inputs

Development builds still disable browser updates. None of these tools turns on a network updater in an existing profile. Production activation requires an owner-controlled HTTPS host, two distinct RSA MAR certificates and the corresponding signing key in an NSS database, a Google Safe Browsing provider key, and (macOS) an Apple Developer ID Application identity/Team ID. No production credentials or trust roots are checked in.

`python3 scripts/release_config.py --help` configures an **isolated disposable patched source tree**. It checks certificates and their remaining lifetime, rejects upstream/test certificates already bundled in that tree, requires a mode-0600 provider key file, installs the two public certificates, pins the owner HTTPS host into Firefox's `application.ini`, enables the native updater with mandatory MAR verification, and restricts the updater to the selected MAR channel. The provider key is read by Firefox's native `--with-google-safebrowsing-api-keyfile` option; its content is not put in the command line or receipt. Like all browser API keys it is embedded in the resulting binary and is not a secret from the binary's users. Restrict its API/quota at the provider.

Use the same `--channel release` (default) or `--channel beta` on both release scripts. Build each channel in a fresh tree. The preparer enables automatic downloads by default in the staged release configuration. Explicit user preferences still take precedence. Firefox requests the corresponding feed and accepts only its own MAR identifier (`cloakfox-release` or `cloakfox-beta`). Package the complete MAR with that same identifier. Keep the two feeds separate on the server. A beta published as a GitHub release does not activate either feed.

For macOS supply `--mac-team-id` and `--mac-signing-identity 'Developer ID Application: OWNER (TEAMID)'`. The native configure patch pins the owner Team ID for the browser/updater privileged-helper requirements while retaining Apple Developer ID certificate requirements. Mozilla's Team ID and generic/ad-hoc signing are rejected by the preparer. The owner must codesign the app and nested helpers with that identity and notarize the resulting distribution; the existing development packaging job's ad-hoc signature is **not release signing**. Windows preparation remains blocked until Authenticode ownership is integrated.

After building, create a **complete MAR** with upstream `tools/update-packaging/make_full_update.sh` from the finalized signed application (MAR is not a DMG or tarball). `python3 scripts/release_update.py --help` signs this MAR using the owner NSS key, independently verifies it against the supplied public certificate, rejects a different embedded channel/version, and writes a Firefox-native HTTPS `update.xml` with SHA-512. Use the `nss` verifier backend on Linux and `system` for the standard macOS signmar build. The tool neither uploads nor installs. Host the XML on the exact `/update/6/.../update.xml` route baked into the application; route by build target/channel/version and serve no update for an equal or newer build. Keep monotonic build IDs. Firefox's native updater additionally enforces signed MAR channel/version acceptance. Complete signed/tampered/wrong-key/downgrade and interrupted-update browser probes are release activation requirements, not established results of the local Python tests.

Drafts and [stable releases](../dual-engine/github-actions.md#publishing-a-stable-release) require a published Firefox version in Mozilla’s official product-details feed. CI accepts older versions without warnings. Unknown versions, future release dates and unverifiable feeds still block releases. The daily schedule remains paused.

The standalone `python3 scripts/release_security.py` command remains available for an optional comparison with the latest Firefox release. Its age and version thresholds have no effect on CI or publication. Offline fixtures are for tests only.

The about:cloakfox provider status checks actual classifier database table state, required Google phishing/malware lists and successful provider update age. Missing keys, missing lists, stale downloads and DB failures are separate states. It does not make a test network request or expose the key. `about:url-classifier` remains the detailed provider diagnostic. Real successful provider downloads cannot be certified until the owner provides a working key.

Local evidence: production release-metadata signature verification tests use ephemeral RSA keys; release preparation tests use ephemeral DER certificates and private test-only provider files; list readiness and XML validation use fixtures. Native MAR signing/install and owner code-signing have not run because those tools/credentials are not available in this checkout. The native Team ID function is tested from its actual source. Do not label this build production-update ready.

## Back up a profile before upgrading

On macOS or Linux, find **Root Directory** in `about:profiles` and quit the browser. Choose a private location on encrypted storage with space for a full copy. The snapshot contains cookies, site data, saved credentials and browsing history in their original form. It has no additional encryption. Keep it out of shared or synced folders.

```sh
python3 scripts/profile_snapshot.py backup "/path/to/profile" "$HOME/cloakfox-before-upgrade"
```

To recover, restore a trusted snapshot into a **new** directory. Use the profile manager to select that directory with a compatible browser version. The original profile stays intact.

```sh
python3 scripts/profile_snapshot.py restore "$HOME/cloakfox-before-upgrade" "$HOME/cloakfox-recovered"
```

The command refuses active profiles, links, special files and existing destinations. It copies the profile root only. External caches, browser binaries and OS keychain entries are outside its scope. This is a manual step before an upgrade. Remove the snapshot when you no longer need the data.
