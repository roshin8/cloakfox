<p align="center">
  <img src="additions/browser/branding/cloakfox/content/about-logo@2x.png" width="112" alt="">
</p>

<h1 align="center">Cloakfox</h1>

<p align="center">
  <strong>A Firefox fork with a separate browser identity for each container.</strong><br>
  Keep work, personal accounts, and temporary sessions in one window.
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#containerization">Containerization</a> ·
  <a href="#privacy-controls">Privacy controls</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#build-from-source">Build</a> ·
  <a href="#faq">FAQ</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/identity-dark.png">
  <img src="docs/screenshots/identity-light.png" width="100%" alt="Cloakfox identity generator with the Research container selected, showing browser family, version, and operating system controls">
</picture>

Firefox containers let you sign in to the same website with two accounts. Cloakfox adds control over **what each container reports to websites** and **how its traffic connects**. For example, you can send work tabs through a required proxy, keep personal tabs on your usual connection, and open a temporary container for a one-time task.

> [!IMPORTANT]
> This is a development build based on [Firefox 159.0](upstream.sh). It trails Firefox stable and does not receive automatic browser security updates. Check **Diagnostics & build** for protection status, including whether Safe Browsing lists are available and current. See [release requirements](docs/release/authenticated-updates.md).

## Quick start

With Cloakfox running, enter **`about:cloakfox`** in the address bar.

1. **Pick a container.** Use **Editing container** in the sidebar. To create one first, open the bundled Multi-Account Containers extension and give it a name such as **Research**.
2. **Review its identity.** Open **Persona & identity**. The active persona summarizes the browser version, operating system, screen, and graphics information that sites can see.
3. **Assign a website.** Under **Containers & backups**, enable automatic routing, enter an exact hostname, choose **Research** under **Open in**, and select **Save site rule**.
4. **Check the result.** Open that address in a fresh tab. Look for the container label, then use **Diagnostics & build** to compare the tab and its worker with the saved settings.

Use **Find a setting** to search across categories. Hover over an information icon for an explanation. The small code label under a setting shows its configuration key.

## Containerization

![A saved rule opens docs.example.org in Research. The same panel offers temporary containers.](docs/screenshots/containers-light.png)

### Choose what to separate

| Use this | When you want | What happens |
| --- | --- | --- |
| **Named container** | Two accounts on the same site | Each gets its own cookies, site storage, identity settings, and connection policy. Both can stay open in one window. |
| **Temporary container** | A session you can discard | Closing its last tab triggers cleanup. Startup also clears leftover temporary containers and their tabs. |
| **Persona template** | Several containers with similar settings | Each new container starts with empty storage and a fresh identity secret. Templates can reference saved proxies without copying credentials. |
| **Workspace** | Separate history, saved passwords, bookmarks, and extensions | Firefox opens a separate browser profile. |

**Site rules match exact hostnames.** A rule for `docs.example.org` leaves `example.org` and `mail.example.org` alone. Rules apply to independent top-level HTTP and HTTPS navigations. Private windows, background requests, and tabs linked through a popup or named target can behave differently.

**Changing an identity leaves cookies in place.** To remove cookies and site storage, use **Persona & identity → Reset & data**. Forgetting a container closes its tabs and removes its session-restore entries. Shared profile history, bookmarks, and passwords remain.

### Back up your settings

**Containers & backups** exports password-encrypted settings for named containers. The backup includes identity secrets, region settings, privacy policies, opening pages, site rules, and proxy references. It excludes temporary containers, cookies, browsing history, bookmarks, passwords, and proxy credentials.

Import creates new container IDs and preserves the saved identity secrets. A missing proxy reference leaves the restored route blocked. Use a **template** instead when you want a fresh identity. Keep your backup password separately.

## Privacy controls

| Settings page | What you can do |
| --- | --- |
| **Persona & identity** | Generate an identity, choose a matching profile, compare similar personas, or inspect individual browser and font settings. |
| **Display & graphics** | Set a container’s screen resolution, pixel density, orientation, and WebGL settings. Choose a window sizing mode for the profile. |
| **Language & region** | Coordinate request headers, browser languages, formatting, timezone, and optional coordinates. Sites still need location permission. |
| **Audio & media** | Manage camera, microphone, and speaker exposure, codec support, and local speech voices. |
| **Privacy & permissions** | Choose a protection preset, add expiring site exceptions for rendering or audio, and review or revoke permission grants. |
| **DNS & tracking** | Configure encrypted DNS and fallback behavior across the profile. Manage tracking-link cleanup and bounce tracking protection. |
| **Diagnostics & build** | Run local consistency checks, distinguish measured differences from heuristics, and review available repairs. |

### Connections and proxies

Choose a route under **Connections & proxies** for each container. Use the browser’s network settings, require a proxy, or block connections. A required proxy prevents direct fallback and disables WebRTC. Other routes offer separate call controls. Relay-only calls require the site to provide a TURN server.

<details>
<summary><strong>View connection settings</strong></summary>

![Container connections with page routing, proxy address, WebRTC calls, and optional public IP lookup](docs/screenshots/connections-dark.png)

Saved proxies support HTTP, HTTPS, and SOCKS5. Credentials live in Firefox’s password manager. Public IP lookup is optional and off by default. A lookup contacts an external service and can take a different route from the website you visit.

</details>

**IP conflict management** can warn when another container visited the same hostname with a matching public IP lookup. Automatic checks are off by default. Enabling them contacts an external lookup service and stores recent matches locally. A match is a warning, since the destination may see a different address.

Browser background services use the browser’s network settings. Existing downloads may continue after a route change. Container routing only covers the browser traffic it manages.

### Screen resolution and window sizing

A container’s **screen resolution** describes the display it reports. The **viewport** is the area available to a web page inside the browser window. Each container keeps its own screen settings, while the profile uses one sizing mode.

| Mode | What you see |
| --- | --- |
| **Balanced** (default) | The browser resizes normal windows to fit a standard page size when possible. Maximized and fullscreen windows can still have margins. |
| **Strict** | The page stays at a standard size. Margins fill the remaining space. |
| **Fill window** | The page fills the available area. Websites can measure its exact dimensions. |

<details>
<summary><strong>View display settings</strong></summary>

![Display settings for Research showing Balanced window sizing and separate screen width, height, density, and orientation](docs/screenshots/display-light.png)

</details>

## How it works

Cloakfox builds on [Camoufox](https://github.com/daijro/camoufox) and Firefox’s container system. A **persona** is the set of browser and device characteristics a container reports. Different parts of that identity have different lifetimes.

| Scope | Example |
| --- | --- |
| **Container** | The reported operating system, browser version, and screen stay consistent as you move between sites. |
| **Top-level site within a container** | Selected canvas, WebGL, audio, font, and layout measurements use a key derived from the container secret and the top-level site. Related subdomains can share a key. Embedded frames and workers inherit the site context. |
| **Private session** | Private windows use additional in-memory key material per container. Closing the last private window discards it. [Private session design](docs/firefox-159/private-session-isolation.md) |

The [Gecko patches](patches/order.txt) implement native controls. [Privileged Firefox modules and actors](additions/browser/components/cloakfox/) coordinate settings and page-facing behavior. [Cloakfox Shield](additions/browser/extensions/cloakfox-shield/) provides the management popup and configuration bridge.

**Limits of isolation.** Websites can still recognize a login, a shared public IP, or patterns of activity. The consistency inspector checks configuration and browser behavior. It cannot establish anonymity.

### Included extensions

Fresh profiles include Cloakfox Shield, [uBlock Origin](settings/ublock-origin.json), [Firefox Multi-Account Containers and Temporary Containers](settings/container-addons.json). The build verifies the pinned third-party packages. Firefox checks their signatures at installation. You can manage them through `about:addons`.

## Build from source

Start in a fresh checkout with a Firefox build toolchain, Python 3, Rust, cbindgen, Node.js, and npm. The [Firefox 159 toolchain notes](docs/firefox-159/toolchain.md) and [macOS build report](docs/firefox-159/acceptance.md) document the Apple Silicon build.

```sh
make fetch
make setup-minimal
make dir
make extension
make build
make run
```

`make setup-minimal` replaces the local `firefox-src/` directory. Run `make dir` once on a fresh source tree to apply the [ordered patches](patches/order.txt). For subsequent builds, use `make build`. See the [Makefile](Makefile) for bootstrap and packaging targets.

### Tests

```sh
node --test tests/fingerprint/test_*.mjs
python3 -m unittest discover -s tests/release
python3 -m unittest discover -s tests/blocker
python3 -m unittest discover -s tests/network
```

Live browser checks use Selenium, geckodriver, and disposable profiles. The command below grants privileged browser access to the test run only. See the [test guide](tests/fingerprint/README.md) for dependencies and platform requirements.

```sh
MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 CLOAKFOX_BIN=/absolute/path/to/cloakfox \
  python3 tests/fingerprint/run_daily_driver.py --output /tmp/cloakfox-daily-results
```

| Contributor resources | Where to start |
| --- | --- |
| Native configuration and site keys | [Configuration helpers](additions/cloakcfg/) · [Per-container patches](docs/per-context-patches.md) |
| Browser settings and defaults | [Settings UI](additions/browser/components/cloakfox/content/) · [Preferences and policies](settings/) |
| Porting and packaging | [Patch upgrade guide](docs/patch-upgrading-guide.md) · [Build scripts](scripts/) |
| Browser regression checks | [Timezone, speech, and WebGL2](tests/fingerprint/probe_document_speech_webgl.py) · [Cross-architecture comparison](tests/fingerprint/probe_hardware_consistency.py) |

## FAQ

### Does selecting another browser family change the engine?

The identity generator changes the values the browser reports. This build uses Firefox’s Gecko engine. Selecting another family in the generator leaves the engine unchanged.

### Why does a tab still show old settings?

Reload the tab after editing its identity. Existing workers, cached results, and previously created date formatters may keep earlier values until recreated.

### Which app should I add to Screen Recording on macOS?

Open **Persona & identity → Desktop branding → Open Screen Recording Settings**. The helper shows the app running that profile, including a custom name in Firefox Appearance mode. Starting a drag resets Screen Recording access for profiles sharing that app identity, even if you cancel the drag.

### What if macOS cannot verify the developer?

Check the source of the build before opening it. For a build you trust, review the blocked app in **System Settings → Privacy & Security**. Firefox Appearance uses a private copy in the profile cache. Keep Mozilla Firefox and Cloakfox installed separately.

## License and credits

Cloakfox is licensed under the [Mozilla Public License 2.0](LICENSE). It builds on [Firefox](https://www.mozilla.org/firefox/) by Mozilla, [Camoufox](https://github.com/daijro/camoufox) by daijro, [ContainerShield](docs/containershield-ip-review/), and [LibreWolf](https://librewolf.net/).
