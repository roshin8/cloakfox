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
  <a href="#how-it-works">How it works</a> ·
  <a href="#fingerprint-spoofing">Fingerprint spoofing</a> ·
  <a href="#privacy-controls">Privacy controls</a> ·
  <a href="#build-from-source">Build</a> ·
  <a href="#faq">FAQ</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/identity-dark.png">
  <img src="docs/screenshots/identity-light.png" width="100%" alt="Cloakfox identity generator with the Research container selected, showing browser family, version, and operating system controls">
</picture>

Firefox containers let you sign in to the same website with two accounts. Cloakfox adds control over **[what each container reports to websites](#fingerprint-spoofing)** and **how its traffic connects**. For example, you can send work tabs through a required proxy, keep personal tabs on your usual connection, and open a temporary container for a one-time task.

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

## How it works

A **persona** is the set of browser and device characteristics a container reports. Cloakfox saves that identity locally. When a tab opens, Firefox supplies the container and site context that determines which settings apply.

```mermaid
flowchart TB
    tab(["Open a tab or follow a site rule"]) --> container["Firefox container"]
    container --> identity["Saved persona<br/>and field overrides"]
    container --> secret["Container secret"]
    container --> route["Connection policy"]
    site["Top-level site"] --> key
    secret --> key["Site-specific keys<br/>for each measurement"]
    privateSession["Private session key"] -. "private windows only" .-> key

    subgraph engine["Inside Firefox"]
        config["Gecko configuration<br/>and privileged actors"]
        reads["Protected measurements<br/>Canvas, audio, text and layout"]
        network["Network stack<br/>Headers, proxy and WebRTC"]
    end

    identity --> config
    key --> reads
    route --> network
    identity -- "request headers" --> network
    config --> page(["Page, frames and workers"])
    reads --> page
    network --> server(["Website server"])

    classDef context fill:#e4f0ff,stroke:#3971b6,color:#123865
    classDef local fill:#dff6ef,stroke:#237a68,color:#114c42
    classDef native fill:#fff0dc,stroke:#b96a24,color:#693509
    classDef output fill:#ede6ff,stroke:#8057b5,color:#43277a
    class tab,container,site,privateSession context
    class identity,secret,key,route local
    class config,reads,network native
    class page,server output
    style engine fill:none,stroke:#8a96a6,stroke-dasharray:5 4
```

1. **Choose the container.** Firefox assigns a container ID (`userContextId`) to the tab. The same ID selects its site storage, saved identity, and [connection policy](additions/browser/components/cloakfox/CloakfoxNetworkPolicy.sys.mjs).
2. **Build the persona.** For a new identity, the [local generator](additions/browser/components/cloakfox/CloakfoxPersonas.sys.mjs) chooses related browser, OS, screen, and GPU values together. New identities default to [fpgen](additions/browser/components/cloakfox/CloakfoxFPGenSampler.sys.mjs). Existing BrowserForge identities keep their source. [SeedSync](additions/browser/components/cloakfox/CloakfoxSeedSync.sys.mjs) applies your field overrides last, so you can change a timezone without generating a new identity.
3. **Scope the measurements.** Cloakfox uses HMAC-SHA256 to derive separate keys from the container secret, top-level site, and measurement type. Firefox passes the site context to embedded frames and workers. Private windows add [in-memory key material](docs/firefox-159/private-session-isolation.md) that expires when the last private window closes.
4. **Answer browser requests.** [Gecko patches](patches/order.txt) handle native API reads and network behavior. [Privileged Firefox actors](additions/browser/components/cloakfox/actors/) handle selected page features such as keyboard timestamps. [Cloakfox Shield](additions/browser/extensions/cloakfox-shield/) provides the management popup and configuration bridge.

### What changes between tabs?

Suppose you open `https://docs.example.org` in **Research**. Here’s what happens to the same canvas measurement as you browse.

| Next action | Reported browser and screen | Key for the measurement |
| --- | --- | --- |
| Reload the page | Same persona | Same key |
| Visit `https://shop.example.org` in Research | Same persona | Same key, since the scheme and registrable domain match |
| Visit `https://example.net` in Research | Same persona | Different site key |
| Open the original page in Work | Work’s persona, which may share some values | Different container secret |
| Close every private window and start a new private session | Saved persona remains | Fresh private key material |

A **site rule** uses the exact hostname. A **measurement key** uses Firefox’s broader [top-level site](additions/browser/components/cloakfox/CloakfoxSiteSeed.sys.mjs). That’s why the two subdomains above can share a measurement key even though they need separate routing rules.

Websites can still recognize a login, a shared public IP, or patterns of activity. The consistency inspector checks configuration and browser behavior. It cannot establish anonymity.

## Fingerprint spoofing

A site can ask which GPU you use, measure how your browser draws text, or read samples from an audio graph. Cloakfox handles these signals in three ways. It **reports a configured value**, **adjusts a measurement**, or **limits what the site can read**.

[Browser and display](#browser-and-display) · [Rendering](#canvas-graphics-and-fonts) · [Audio and media](#audio-media-and-speech) · [Region and network](#region-and-network) · [Other signals](#timing-input-and-storage) · [Presets](#protection-presets)

### Browser and display

| Signal | What a website can read | What Cloakfox changes |
| --- | --- | --- |
| Browser and OS | `navigator.userAgent`, `appVersion`, `platform`, `oscpu` | Sets these from the container persona. Generated Firefox versions follow the engine version. Explicit overrides can stay pinned. |
| CPU and touch | `hardwareConcurrency`, `maxTouchPoints` | Reports a logical processor count and touch capability for the selected device profile. |
| Screen | `screen.width`, `height`, available area, orientation, `devicePixelRatio` | Gives each container a virtual display with its own dimensions, orientation, and pixel density. |
| Window | Inner and outer dimensions, screen position, visual viewport | [Window sizing](#screen-resolution-and-window-sizing) controls how closely the visible page follows standard sizes. **Fill window** exposes the actual page dimensions. |
| CSS and display features | `matchMedia()`, CSS media queries, system colors | Controls signals such as pointer and hover support, color gamut, resolution, contrast, and motion preferences. Standard system colors reduce exposure of your desktop accent color. |

### Canvas, graphics, and fonts

| Signal | What Cloakfox changes | Limits and options |
| --- | --- | --- |
| Canvas 2D and OffscreenCanvas | Applies site-specific adjustments when a page reads pixels or exports images through APIs such as `getImageData()`, `toDataURL()`, and `convertToBlob()`. | Transparent black clears and alpha values stay intact. The experimental rendering pipeline is off by default. |
| WebGL and WebGL2 | Controls reported vendor, renderer, extensions, and capability limits. Restricts precise pixel and buffer reads by default. | Optional masked image reads cover supported pixel formats. WebGL2 follows the same enablement preference in regular canvases, offscreen canvases, and workers. |
| WebGPU | New generated personas hide `navigator.gpu` in pages and workers by default. | Turning off **Hide WebGPU** exposes native availability where the browser and device support it. |
| Fonts | Limits which local fonts sites can discover and supplies substitute fonts. | Editing the list cannot install a missing font. Sites may still load their own web fonts. |
| Text and layout | Adjusts measurements from `measureText()`, element and range rectangles, and SVG geometry such as `getBBox()`. | The Compatibility preset disables geometry adjustments for sites that need precise positioning. |

<details>
<summary><strong>Graphics options and regression tests</strong></summary>

Changing a reported renderer changes what a site reads. The physical GPU still performs the work, so rendering differences can remain across machines.

| Preference | Default | Purpose |
| --- | --- | --- |
| `cloakfox.opt.webgl_typed_readback_disabled` | On | Restrict precise GPU readback. |
| `cloakfox.opt.webgl_image_readback_mask` | Off | Allow supported image reads with masking while keeping precise computation restricted. |
| `cloakfox.opt.canvas_render_privacy` | Off | Enable additional canvas rendering protections. |
| `cloakfox.opt.gpu_backend_profiles` | Off | Enable experimental graphics backend profiles. |
| `cloakfox.experimental.canvas_pipeline` | Off | Enable the experimental canvas pipeline. |

[Canvas exports and workers](tests/fingerprint/probe_canvas_consistency.py) · [WebGL readback](tests/fingerprint/probe_webgl_image_readback.py) · [Text and layout](tests/fingerprint/probe_dom_geometry_consistency.py) · [CSS media queries](tests/fingerprint/probe_css_media_privacy.py)

</details>

### Audio, media, and speech

| Signal | What Cloakfox changes |
| --- | --- |
| Audio hardware | Configures the sample rate, maximum channel count, and output latency reported through Web Audio. |
| Audio processing | Applies small, content-dependent changes to audio buffer reads and analyser results. AudioWorklet protection also covers input samples and connected audio parameter data. Coarse properties such as loudness may remain measurable. |
| Cameras, microphones, and speakers | Limits how many devices a site can enumerate and controls the labels it sees. Capture still requires permission. |
| Codecs | Controls support claims from media elements and capability queries, including playback smoothness and power efficiency. Actual playback depends on available decoders. |
| Speech synthesis | Shows a short list of platform-specific names backed by available local English voices. Sites can assign a voice and use native playback. A displayed name may differ from the voice you hear. |

[AudioWorklet design and limits](docs/firefox-159/audioworklet-hardening.md) · [Audio read tests](tests/fingerprint/probe_audio_analyser_consistency.py) · [Speech playback tests](tests/fingerprint/probe_document_speech_webgl.py)

### Region and network

| Signal | What Cloakfox changes |
| --- | --- |
| Language and locale | Coordinates `Accept-Language`, `navigator.language`, `navigator.languages`, and default `Intl` formatting across pages and workers. A site can still request a specific locale. |
| Timezone | Uses the container timezone for JavaScript dates, `Intl`, `document.lastModified`, and XSLT date formatting. A server timestamp uses the offset in effect on that date, including daylight saving time. |
| Geolocation | Supplies configured coordinates and accuracy when a site has permission. Changing coordinates leaves your public IP unchanged. |
| HTTP and WebSockets | Uses container settings for request headers such as `User-Agent` and `Accept-Encoding`. WebSockets retain the actual origin and Firefox’s cookie isolation. |
| WebRTC | Controls reported IPv4 and IPv6 addresses separately from call routing. Use [connection policies](#connections-and-proxies) to restrict actual connections. |
| Transport protocols | Uses Firefox networking by default. An experimental profile changes selected TLS, HTTP/2, HTTP/3, and QUIC behavior for supported identities. [Supported profiles and known gaps](additions/browser/components/cloakfox/CloakfoxNetworkProfiles.sys.mjs) |

### Timing, input, and storage

| Signal | What Cloakfox changes |
| --- | --- |
| Clocks and events | Reduces timing precision and adds small variations to high-resolution timestamps. Keyboard handling adjusts reported event timestamps to reduce exposure of typing rhythm. |
| JavaScript math | Adjusts selected trigonometric and logarithmic results. Changes to constants such as `Math.PI` and additional data-processing functions are off by default. |
| Attached hardware | Reports no connected gamepads and denies MIDI access to covered pages. New generated personas disable vibration by default. |
| Permission queries | Can report `prompt` for covered permission checks. Firefox still enforces actual access decisions. |
| IndexedDB | New generated personas return an empty list from `indexedDB.databases()` by default. A site can still open its own databases by name. |
| Document timestamps | **Hide fallback timestamp** is off by default. Turning it on returns an empty string when no modification date is available. A server-supplied date remains visible. |

### Protection presets

In **Privacy & permissions**, choose a preset for the selected container.

| Preset | Behavior |
| --- | --- |
| **Standard** | Keeps the usual fingerprint protections. |
| **Strict** | Also blocks media-device enumeration and clipboard access. |
| **Compatibility** | Disables geometry adjustments while keeping canvas and audio protections. |

If one site breaks, try an expiring exception for **geometry and text**, **canvas and WebGL readback**, or **audio**. Reload the affected page and recreate existing workers or audio nodes. Changing a policy keeps the container’s identity secret.

The **Strict** privacy preset and **Strict** window sizing are independent. The preset applies to one container. Window sizing applies to every container in the profile.

[Generated persona defaults](additions/browser/components/cloakfox/CloakfoxPersonas.sys.mjs) · [Browser defaults](settings/cloakfox.cfg) · [Field descriptions](additions/browser/components/cloakfox/content/settings-field-help.mjs) · [Test guide](tests/fingerprint/README.md)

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
