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
  <a href="#how-it-works">How it works</a> ·
  <a href="#fingerprint-spoofing">Fingerprint signals</a> ·
  <a href="#privacy-controls">Privacy controls</a> ·
  <a href="#build-from-source">Build</a> ·
  <a href="#faq">FAQ</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/identity-dark.png">
  <img src="docs/screenshots/identity-light.png" width="100%" alt="Cloakfox identity generator with the Research container selected, showing browser family, version, and operating system controls">
</picture>

> [!IMPORTANT]
> This development build is based on [Firefox 159.0 beta 1](upstream.sh). It trails Firefox stable and receives no automatic browser security updates. Check **Diagnostics & build** for protection status and Safe Browsing list availability. [Release requirements](docs/release/authenticated-updates.md)

## Quick start

To open a site in its own container every time, start with a named container such as **Research**.

1. **Create Research** in the bundled Firefox Multi-Account Containers extension.
2. **Open `about:cloakfox`** and select **Research** under **Editing container**. This selects the settings to edit. Your current tab stays where it is.
3. **Review Persona & identity.** The *persona* is the set of details websites can read about your browser and device, including the operating system, screen, and graphics card.
4. **Assign a site.** In **Containers & backups**, enable automatic routing. Enter the exact hostname, choose **Research** under **Open in**, then select **Save site rule**.
5. **Open the site in a fresh tab.** Check the container label. Use **Diagnostics & build** to compare what the tab reports with your saved settings.

A rule for `docs.example.org` leaves `mail.example.org` alone. Rules cover independent top-level HTTP and HTTPS visits. Private windows, popups, and named targets can behave differently.

## Containerization

You can sign in to the same website with two accounts in one window. Give each account its own container. Both containers still share the profile’s history, bookmarks, and saved passwords.

| Use this | When you want | What happens |
| --- | --- | --- |
| **Named container** | Two accounts on the same site | Each keeps separate cookies, site storage, identity settings, and connection rules. |
| **Temporary container** | A session you can discard | Closing its last tab triggers cleanup. Startup also clears leftover temporary containers and their tabs. |
| **Persona template** | Several containers with similar settings | Each copy starts with empty storage and its own identity. It can reuse a saved proxy without copying credentials. |
| **Workspace** | Separate history, saved passwords, bookmarks, and extensions | Firefox opens a separate browser profile. |

<details>
<summary><strong>See the site rule for Research</strong></summary>

![A saved rule opens docs.example.org in Research. The same panel offers temporary containers.](docs/screenshots/containers-light.png)

</details>

**Changing the persona keeps existing cookies.** To clear cookies and site storage, use **Persona & identity → Reset & data**. Forgetting a container also closes its tabs and removes them from session restore.

## How it works

Suppose you’ve assigned `docs.example.org` to **Research**. When you open the site in a new tab, Cloakfox selects the container, checks how it can connect, and uses its settings to answer the page’s questions.

```mermaid
flowchart TB
    site(["docs.example.org"]) -->|Site rule| tab["Research container"]
    tab --> device["Saved persona<br/>and your overrides"]
    tab --> measure["Random seed<br/>and top-level site"]
    tab --> route["Connection rules"]
    device --> fixed["Device details<br/>Screen, OS and GPU"]
    measure --> scoped["Per-site adjustments<br/>Canvas, audio and text"]
    route --> allowed["Browser route or<br/>required proxy"]
    route --> blocked["Blocked or<br/>proxy unavailable"]
    fixed --> page(["What the page reads"])
    scoped --> page
    allowed --> server(["Website server"])
    blocked --> stop(["Request stops"])

    classDef identity fill:#e4f0ff,stroke:#3971b6,color:#123865
    classDef perSite fill:#dff6ef,stroke:#237a68,color:#114c42
    classDef network fill:#ede6ff,stroke:#8057b5,color:#43277a
    classDef denied fill:#ffebe9,stroke:#c05550,color:#802522
    class device,fixed identity
    class measure,scoped perSite
    class route,allowed,server network
    class blocked,stop denied
```

**Device details stay consistent across sites.** Research reports the same screen size wherever you browse. **Some measurements vary by site.** When a page reads pixels from a drawing, Cloakfox uses a **random seed** to make a small, repeatable adjustment. It generates the seed automatically and stores it in your profile. The page receives only the adjusted pixels.

### What changes between tabs?

Start at `https://docs.example.org` in **Research** in a regular window. Keep the drawing and settings the same.

| Where you open the drawing next | Reported device | Canvas adjustment |
| --- | --- | --- |
| Another Research tab on the same page | Research | Same |
| `https://shop.example.org` in Research | Research | Same site, same adjustment |
| `https://example.net` in Research | Research | Calculated separately for that site |
| The original page in Work | Work | Calculated using Work’s seed |

**Why do the two subdomains match?** Firefox groups HTTPS pages under `example.org` together for these measurements. The site rules you use to open tabs are more specific and match each hostname separately.

<details>
<summary><strong>Inside Firefox — how the four protections work</strong></summary>

**A visit to docs.example.org, step by step**

```mermaid
sequenceDiagram
    participant Tab as New tab
    participant FF as Firefox
    participant C as Container settings
    participant Server as Website server

    Tab->>FF: Open docs.example.org
    FF->>C: Match the hostname
    C-->>FF: Open in Research
    FF->>C: Load Research settings
    C-->>FF: Persona, overrides and route
    alt Blocked or required proxy unavailable
        FF-->>Tab: Stop without a direct retry
    else Connection allowed
        FF->>Server: Send request via the selected route
        Server-->>FF: Return the page
        FF-->>Tab: Load the page in Research
        Tab->>FF: What is the screen size?
        FF-->>Tab: Research’s saved dimensions
        Tab->>FF: Read pixels from a canvas
        Note right of FF: Adjust the pixels for<br/>this container and site
        FF-->>Tab: Return adjusted pixels
    end
```

**1. How a tab gets its settings**

For an eligible navigation, [site rules](additions/browser/components/cloakfox/CloakfoxContainerWorkflows.sys.mjs) match the exact hostname. Firefox assigns the tab a container ID (`userContextId`) that selects its cookies, storage, and settings. The [persona generator](additions/browser/components/cloakfox/CloakfoxPersonas.sys.mjs) chooses related device details together. New identities default to [fpgen](additions/browser/components/cloakfox/CloakfoxFPGenSampler.sys.mjs). Existing BrowserForge identities keep their source. [SeedSync](additions/browser/components/cloakfox/CloakfoxSeedSync.sys.mjs) applies your overrides last. If you set a screen width, that value takes precedence over the generated width.

**2. Why the same drawing can give different results**

[Gecko](patches/order.txt) uses the container’s 32-byte random seed (`fingerprint:secret`) as a private key. The [site calculation](additions/browser/components/cloakfox/CloakfoxSiteSeed.sys.mjs) combines the top-level site, measurement type, and a seed for that measurement using HMAC-SHA256. Canvas and audio get separate adjustments. Even if Work and Research report identical screen sizes, each uses its own seed to calculate the adjustment for the same site.

**3. What frames, workers, and private windows share**

Firefox passes the top-level site context to embedded frames and workers. A widget embedded on two unrelated sites therefore gets a separate adjustment on each. In [private browsing](docs/firefox-159/private-session-isolation.md), Firefox adds a temporary key for each container. Private windows in that container share the key until the last private window closes. The next private session gets a fresh key while the saved persona stays in place.

**4. What happens if a required proxy fails**

The [network policy](additions/browser/components/cloakfox/CloakfoxNetworkPolicy.sys.mjs) checks the request’s container ID. A required proxy has no direct fallback. If Firefox cannot load the saved proxy, Cloakfox cancels the request. If the proxy is unreachable, the connection fails. This mode also disables WebRTC. Browser background services continue to use the browser’s own network settings.

[Firefox actors](additions/browser/components/cloakfox/actors/) handle selected page features such as keyboard timestamps. [Cloakfox Shield](additions/browser/extensions/cloakfox-shield/) connects the management popup to Firefox.

</details>

<details>
<summary><strong>When the seed changes and what backups preserve</strong></summary>

[Rotating the identity](additions/browser/components/cloakfox/CloakfoxIdentityActions.sys.mjs) generates a new seed. Creating a container from a template also gives it a fresh seed. Restoring a backup preserves the original seed under a new container ID.

**Containers & backups** exports password-encrypted settings for named containers, including seeds, region, privacy policies, opening pages, site rules, and proxy references. Keep the file and password separate.

Backups exclude temporary containers, cookies, history, bookmarks, passwords, and proxy credentials. A missing proxy reference blocks the restored route until you fix it.

</details>

## Fingerprint spoofing

A **browser fingerprint** is the combination of details a site can use to recognize your browser. Cloakfox changes what sites can read in several ways. A login, a shared public IP, or patterns of activity can still link visits.

| Protection | What it does | Example |
| --- | --- | --- |
| ![Persona][persona] | Reports a saved value across sites | Screen size, GPU name |
| ![Per site][site] | Adjusts measurements for each site and container | Canvas pixels, audio samples |
| ![Limited][limited] | Restricts access or reduces precision by default | Device lists, timers |
| ![Optional][optional] | Lets you choose what to report | Location after permission |
| ![Experimental][experimental] | Offers opt-in features with known limits | Network protocol profiles |

Explore all 31 signals below. The tables assume a new container with **Standard** protection. Each signal links to its implementation or tests.

<details>
<summary><strong>Browser and display · 6 signals</strong></summary>

| Signal | Protection | What a site sees | Why it matters |
| --- | --- | --- | --- |
| [Browser and OS](additions/browser/components/cloakfox/CloakfoxPersonas.sys.mjs) | ![Persona][persona] | A coordinated User-Agent, platform, `appVersion`, and `oscpu`. | Scripts can compare these values with request headers. |
| [CPU and touch](additions/browser/components/cloakfox/content/settings-field-help.mjs) | ![Persona][persona] | A logical processor count and maximum touch points for the selected device. | Both narrow down the hardware family. |
| [Screen](patches/screen-spoofing.patch) | ![Persona][persona] | Virtual dimensions, available area, pixel density, and orientation. | A display’s size and scaling can distinguish devices. |
| [Window size](patches/cloakfox-window-modes.patch) | ![Limited][limited] | Balanced fits a standard page size when possible. Fill window exposes exact dimensions. | Resizing a window can reveal a distinctive viewport. |
| [CSS media queries](tests/fingerprint/probe_css_media_privacy.py) | ![Persona][persona] | Display and input traits such as color gamut, resolution, hover, and pointer type. | Stylesheets can query the same device traits as scripts. |
| [System colors](settings/cloakfox.cfg) | ![Limited][limited] | Standard colors in place of the desktop accent color. | A custom theme can identify the same desktop across sites. |

</details>

<details>
<summary><strong>Canvas, graphics, and fonts · 7 signals</strong></summary>

| Signal | Protection | What a site sees | Why it matters |
| --- | --- | --- | --- |
| [Canvas 2D](tests/fingerprint/probe_canvas_consistency.py) | ![Per site][site] | Adjusted pixels in `getImageData()`, PNG exports, and offscreen canvases. Alpha stays intact. | Drawing the same image can reveal small differences in rendering. |
| [WebGL and WebGL2](tests/fingerprint/probe_webgl_consistency.py) | ![Persona][persona] | GPU vendor, renderer, extensions, and limits for the graphics profile. | The combination reveals more than a GPU name alone. |
| [GPU readback](tests/fingerprint/probe_webgl_image_readback.py) | ![Limited][limited] | Restrictions on precise reads. An optional mode allows masked image reads in supported formats. | A page can otherwise inspect the pixels rendered by the physical GPU. |
| [WebGPU](tests/fingerprint/probe_webgpu_null_safety.py) | ![Limited][limited] | `navigator.gpu` is hidden in pages and workers unless you turn off **Hide WebGPU**. | Adapter details can identify the graphics hardware. |
| [Local fonts](patches/font-list-spoofing.patch) | ![Persona][persona] | A controlled font list and substitute fonts. Sites can still load web fonts. | Installed fonts can reveal an OS and installed applications. |
| [Text and layout](tests/fingerprint/probe_dom_geometry_consistency.py) | ![Per site][site] | Adjusted text widths, DOM rectangles, range bounds, and SVG measurements. | Small spacing differences can distinguish font renderers. |
| [Rendering profiles](tests/fingerprint/probe_webgl_backend_profile.py) | ![Experimental][experimental] | Additional controls over how canvases and GPU workloads render. | Some hardware differences persist even with matching reported values. |

**Graphics options and regression tests**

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

<details>
<summary><strong>Audio, media, and speech · 5 signals</strong></summary>

| Signal | Protection | What a site sees | Why it matters |
| --- | --- | --- | --- |
| [Audio hardware](patches/audio-context-spoofing.patch) | ![Persona][persona] | Configured sample rate, output latency, and maximum channel count. | These describe the audio device and driver. |
| [Audio samples](tests/fingerprint/probe_audioworklet_privacy.py) | ![Per site][site] | Small, content-dependent adjustments to buffer reads, analyser results, and AudioWorklet inputs. | Signal processing can vary across CPUs. Coarse statistics such as loudness remain measurable. |
| [Cameras and audio devices](patches/cloakfox-media-device-privacy.patch) | ![Limited][limited] | Capped device counts and controlled camera, microphone, and speaker labels. | Names can expose hardware models. Capture still requires permission. |
| [Media codecs](additions/browser/components/cloakfox/content/settings-field-help.mjs) | ![Persona][persona] | Configured support, smoothness, and power efficiency reports. | These queries can reveal installed codecs. Playback still needs a decoder. |
| [Speech voices](patches/cloakfox-speech-local-voices.patch) | ![Persona][persona] | Platform-specific names backed by available local English voices. | The voice list can reveal the OS. Playback uses a real voice whose name may differ. |

[AudioWorklet design and limits](docs/firefox-159/audioworklet-hardening.md) · [Audio read tests](tests/fingerprint/probe_audio_analyser_consistency.py) · [Speech playback tests](tests/fingerprint/probe_document_speech_webgl.py)

</details>

<details>
<summary><strong>Region and network · 6 signals</strong></summary>

| Signal | Protection | What a site sees | Why it matters |
| --- | --- | --- | --- |
| [Language and locale](tests/fingerprint/probe_language_scopes.py) | ![Persona][persona] | Coordinated language headers, `navigator.languages`, and default `Intl` formatting in pages and workers. | An embedded frame or worker can also read language preferences. |
| [Timezone](patches/cloakfox-document-timezone.patch) | ![Persona][persona] | Dates, `Intl`, `document.lastModified`, and XSLT use the container timezone. | A winter timestamp needs the offset that applied in winter. |
| [Geolocation](tests/fingerprint/probe_regions.py) | ![Optional][optional] | Configured coordinates and accuracy after the site gets permission. | Changing reported coordinates leaves the public IP unchanged. |
| [HTTP and WebSockets](patches/cloakfox-websocket-headers.patch) | ![Persona][persona] | Container-specific headers such as `User-Agent` and `Accept-Encoding`. WebSockets keep the actual origin. | Servers can compare headers with the browser’s reported identity. |
| [WebRTC](additions/browser/components/cloakfox/CloakfoxNetworkPolicy.sys.mjs) | ![Optional][optional] | Configurable IPv4 and IPv6 presentation and separate call restrictions. | The address a page reads and the route a call takes are separate controls. |
| [Network protocols](additions/browser/components/cloakfox/CloakfoxNetworkProfiles.sys.mjs) | ![Experimental][experimental] | Firefox defaults unless a supported transport profile is selected. | TLS, HTTP/2, HTTP/3, and QUIC behavior can vary across browsers. |

</details>

<details>
<summary><strong>Timing, input, and storage · 7 signals</strong></summary>

| Signal | Protection | What a site sees | Why it matters |
| --- | --- | --- | --- |
| [Clocks](tests/fingerprint/probe_performance_timeline.py) | ![Limited][limited] | Reduced precision and small variations in high-resolution timestamps. | Fine timing can expose performance differences between devices. |
| [Keyboard events](additions/browser/components/cloakfox/actors/CloakfoxKeyboardChild.sys.mjs) | ![Per site][site] | Adjusted timestamps for key events. | The gaps between keystrokes can reveal typing rhythm. |
| [JavaScript math](additions/browser/components/cloakfox/actors/CloakfoxMathChild.sys.mjs) | ![Per site][site] | Small changes to selected trigonometric and logarithmic results. Constants such as `Math.PI` stay unchanged by default. | The last digits can differ across math libraries. |
| [Controllers](additions/browser/components/cloakfox/actors/CloakfoxGamepadChild.sys.mjs) | ![Limited][limited] | No connected gamepads, denied MIDI access, and vibration disabled. | Peripheral names can reveal a particular hardware setup. |
| [Permissions](patches/permissions-spoofing.patch) | ![Limited][limited] | Covered permission queries can return `prompt`. Firefox still enforces real permissions. | Past permission decisions can distinguish a returning browser. |
| [IndexedDB](patches/indexeddb-spoofing.patch) | ![Limited][limited] | An empty list from `indexedDB.databases()`. Sites can open their own databases by name. | This limits enumeration while preserving stored data. |
| [Fallback timestamp](patches/document-lastmodified-spoofing.patch) | ![Optional][optional] | **Hide fallback timestamp** returns an empty string when a server supplies no date. | This removes a clock reading while preserving real modification dates. |

</details>

## Privacy controls

### Protection presets

In **Privacy & permissions**, choose a preset for the selected container.

| Preset | Behavior |
| --- | --- |
| **Standard** | Adjusts canvas, audio, text, and layout measurements per site. |
| **Strict** | Also blocks media-device enumeration and clipboard access. |
| **Compatibility** | Disables geometry adjustments while keeping canvas and audio protections. |

If one site breaks, try an expiring exception for **geometry and text**, **canvas and WebGL readback**, or **audio**. Reload the affected page and recreate existing workers or audio nodes. Changing a policy preserves the seed.

The **Strict** privacy preset and **Strict** window sizing are independent. The preset applies to one container. Window sizing applies to every container in the profile.

[Generated persona defaults](additions/browser/components/cloakfox/CloakfoxPersonas.sys.mjs) · [Browser defaults](settings/cloakfox.cfg) · [Field descriptions](additions/browser/components/cloakfox/content/settings-field-help.mjs) · [Test guide](tests/fingerprint/README.md)

<details>
<summary><strong>Settings directory</strong></summary>

Use **Find a setting** in `about:cloakfox`. Hover over an information icon for help. The code under each setting is its configuration key.



| Settings page | What you can do |
| --- | --- |
| **Persona & identity** | Generate an identity, choose a matching profile, compare similar personas, or inspect individual browser and font settings. |
| **Display & graphics** | Set a container’s screen resolution, pixel density, orientation, and WebGL settings. Choose a window sizing mode for the profile. |
| **Language & region** | Coordinate request headers, browser languages, formatting, timezone, and optional coordinates. Sites still need location permission. |
| **Audio & media** | Manage camera, microphone, and speaker exposure, codec support, and local speech voices. |
| **Privacy & permissions** | Choose a protection preset, add expiring site exceptions for rendering or audio, and review or revoke permission grants. |
| **DNS & tracking** | Configure encrypted DNS and fallback behavior across the profile. Manage tracking-link cleanup and bounce tracking protection. |
| **Diagnostics & build** | Run local consistency checks, distinguish measured differences from heuristics, and review available repairs. |

</details>

### Connections and proxies

Choose a route under **Connections & proxies** for each container. Use the browser’s network settings, require a proxy, or block connections. A required proxy prevents direct fallback and disables WebRTC. Other routes offer separate call controls.

<details>
<summary><strong>View connection settings</strong></summary>

![Container connections with page routing, proxy address, WebRTC calls, and optional public IP lookup](docs/screenshots/connections-dark.png)

Saved proxies support HTTP, HTTPS, and SOCKS5. Firefox’s password manager stores credentials. Relay-only calls require a TURN server from the site.

</details>

**IP conflict management** can warn when two containers visit the same hostname with matching public IP lookup results. Automatic checks are off by default. They contact an external service and store recent matches locally. The website may see a different IP.

Background services use the browser’s network settings. Existing downloads may continue after a route change.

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

<details>
<summary><strong>Run the test suites</strong></summary>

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

</details>

## FAQ

<details>
<summary><strong>Does selecting another browser family change the engine?</strong></summary>

The identity generator changes the values the browser reports. This build uses Firefox’s Gecko engine. Selecting another family in the generator leaves the engine unchanged.

</details>

<details>
<summary><strong>Why does a tab still show old settings?</strong></summary>

Reload the tab after editing its identity. Existing workers, cached results, and previously created date formatters may keep earlier values until recreated.

</details>

<details>
<summary><strong>Which app should I add to Screen Recording on macOS?</strong></summary>

Open **Persona & identity → Desktop branding → Open Screen Recording Settings**. The helper shows the app running that profile, including a custom name in Firefox Appearance mode. Starting a drag resets Screen Recording access for profiles sharing that app identity, even if you cancel the drag.

</details>

<details>
<summary><strong>What if macOS cannot verify the developer?</strong></summary>

Check the source of the build before opening it. For a build you trust, review the blocked app in **System Settings → Privacy & Security**. Firefox Appearance uses a private copy in the profile cache. Keep Mozilla Firefox and Cloakfox installed separately.

</details>

## License and credits

Cloakfox is licensed under the [Mozilla Public License 2.0](LICENSE). It builds on [Firefox](https://www.mozilla.org/firefox/) by Mozilla, [Camoufox](https://github.com/daijro/camoufox) by daijro, [ContainerShield](docs/containershield-ip-review/), and [LibreWolf](https://librewolf.net/).

[persona]: docs/readme/badges/persona.svg
[site]: docs/readme/badges/site.svg
[limited]: docs/readme/badges/limited.svg
[optional]: docs/readme/badges/optional.svg
[experimental]: docs/readme/badges/experimental.svg
