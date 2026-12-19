/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Descriptions refer to reported browser values. They are separate from the
// stored keys so clearer labels never migrate or regenerate an identity.
export const FIELD_DETAILS = {
  "mediaDevices:webcams": ["Maximum visible cameras", "Limits how many cameras a website can list for this container. A value of 1 allows at most one entry. This limit does not grant device access. Reload the page after changing it."],
  "mediaDevices:speakers": ["Maximum visible speakers", "Limits how many speakers a website can list for this container. A value of 1 allows at most one entry. This limit does not grant device access. Reload the page after changing it."],
  "mediaDevices:micros": ["Maximum visible microphones", "Limits how many microphones a website can list for this container. A value of 1 allows at most one entry. This limit does not grant device access. Reload the page after changing it."],
  "mediaDevices:enabled": ["Generic device labels", "When enabled, websites can see generic names for media devices in this container. The names you configure are shared across containers. This setting does not grant camera or microphone access."],
  "navigator.platform": ["Reported platform", "The operating-system family websites read from navigator.platform. For example, MacIntel identifies a Mac and Win32 identifies Windows. This changes the reported value for this container."],
  "navigator.userAgent": ["Browser identification", "The browser and operating-system identification string websites read through JavaScript. Websites may use it to choose browser-specific features. Choose a coherent browser preset when changing related identity fields."],
  "navigator.appVersion": ["Browser version description", "The legacy browser-version description available to website scripts. Websites sometimes compare this with the User-Agent and platform. An inconsistent combination can affect compatibility."],
  "navigator.oscpu": ["Operating system and processor", "The operating-system and processor description exposed through Firefox's navigator.oscpu property. This reports the persona's value for the selected container."],
  "navigator.hardwareConcurrency": ["Reported CPU cores", "The number of logical processor cores reported to websites. A value of 8 reports eight available cores. Websites may use this number to choose how many background workers to start."],
  "navigator:maxTouchPoints": ["Reported touch support", "The maximum number of simultaneous touch contacts reported to websites. Zero reports no touchscreen. Five reports support for five contacts and may cause a site to offer touch controls."],
  "navigator.language": ["Browser language", "The preferred language website scripts read from navigator.language, such as en-US. Websites can use it to choose language and regional formatting."],
  "headers.Accept-Language": ["Preferred languages header", "The ordered language preferences sent with website requests, such as en-US,en;q=0.9. Servers may use them to select a translated page. Keep them consistent with the reported browser language."],
  "headers.Accept-Encoding": ["Accept-Encoding header", "The response compression formats advertised in website requests, such as gzip, br and zstd. Advertising a format the browser cannot decode can prevent pages from loading."],
  "headers.User-Agent": ["Browser identification header", "The browser identification string sent to servers in HTTP requests. It should agree with the JavaScript User-Agent so the server and page select compatible browser features."],
  "screen.width": ["Reported screen width", "The full width of this container’s screen in CSS pixels. Resizing the window changes the space for the page and leaves this width unchanged."],
  "screen.height": ["Reported screen height", "The full height of this container’s screen in CSS pixels. A page can be shorter because the system menu, tabs and toolbars take up space."],
  "screen.availWidth": ["Available screen width", "The display width reported as available to applications, in CSS pixels. Operating-system elements such as a dock can make this smaller than the full screen width."],
  "screen.availHeight": ["Available screen height", "The display height reported as available to applications, in CSS pixels. A menu bar or taskbar can make this smaller than the full screen height."],
  "screen.availLeft": ["Available area left edge", "The reported horizontal start of the screen area available to applications, in CSS pixels. It is often zero and can differ on a multi-monitor desktop."],
  "screen.availTop": ["Available area top edge", "The reported vertical start of the screen area available to applications, in CSS pixels. A menu bar can move this below zero's position at the top of the display."],
  "window.outerWidth": ["Window width", "The saved browser width in CSS pixels, including its frame. With letterboxing on, this limits the page width and websites see the fitted width."],
  "window.outerHeight": ["Window height", "The saved browser height in CSS pixels, including tabs and toolbars. With letterboxing on, this limits the page height and websites see the fitted height."],
  "window.innerWidth": ["Page viewport width", "Strict and Balanced round down to a standard width within this limit, in CSS pixels. Fill window uses the available width."],
  "window.innerHeight": ["Page viewport height", "Strict and Balanced round down to a standard height within this limit, in CSS pixels. Fill window uses all the space below the toolbar."],
  "window.devicePixelRatio": ["Reported pixel density", "The reported number of device pixels per CSS pixel. A value of 1 describes standard density and 2 describes double density. Websites use this when selecting images and sizing canvases."],
  "window.screenX": ["Window left position", "The reported horizontal position of the browser window on the desktop, in CSS pixels. Multi-monitor layouts can have negative positions."],
  "window.screenY": ["Window top position", "The reported vertical position of the browser window on the desktop, in CSS pixels. Websites may compare it with the reported screen dimensions."],
  "screen:orientation:type": ["Reported screen orientation", "The orientation reported to websites. Landscape describes a wider display and portrait describes a taller display. Primary and secondary distinguish the direction of rotation."],
  "webGl:vendor": ["WebGL vendor", "The graphics-vendor name reported through WebGL, such as Apple or Intel. This changes the reported identity. Actual rendering capabilities depend on the graphics backend and active privacy policy."],
  "webGl:renderer": ["WebGL renderer", "The graphics-renderer description reported through WebGL. Keep it consistent with the graphics vendor and persona because applications can also inspect graphics capabilities."],
  "AudioContext:sampleRate": ["Reported audio sample rate", "The AudioContext sample rate reported to websites, in samples per second. Common values are 44100 Hz and 48000 Hz. Audio applications may use this when preparing sound buffers."],
  "AudioContext:maxChannelCount": ["Reported audio channel limit", "The maximum output-channel count reported to audio applications. Two describes stereo and six describes a typical 5.1 configuration."],
  "AudioContext:outputLatency": ["Audio output latency", "The audio-output latency reported to websites, in seconds. For example, 0.02 means 20 milliseconds. Applications may use it to synchronize sound with video."],
  "locale:language": ["Formatting language", "The language websites use to format dates and numbers. For example, en means English. The region setting determines whether dates follow US or UK conventions."],
  "locale:region": ["Formatting region", "The region part of the reported locale, such as US or GB. It helps determine regional conventions such as date, number and currency formatting."],
  "locale:script": ["Writing system", "The writing-system part of the reported locale, such as Latn for Latin or Cyrl for Cyrillic. Some languages use several scripts."],
  "geolocation:latitude": ["Latitude", "The latitude returned to websites that receive location permission, in degrees from -90 to 90. Positive values are north of the equator. Firefox still applies its location-permission checks."],
  "geolocation:longitude": ["Longitude", "The longitude returned to websites that receive location permission, in degrees from -180 to 180. Positive values are east of Greenwich. Use coordinates that match the intended location."],
  "geolocation:accuracy": ["Location accuracy", "The radius of uncertainty reported with the permitted location, in meters. A value of 100 describes a position accurate to approximately a 100-meter radius."],
  "webrtc:ipv4": ["WebRTC IPv4 address", "The configured IPv4 address used by WebRTC address masking. It changes address presentation. Actual network routing is controlled separately by the connection and proxy settings."],
  "webrtc:ipv6": ["WebRTC IPv6 address", "The configured IPv6 address used by WebRTC address masking. A reported address does not change the route taken by a call or replace a proxy."],
  "codecs:spoof": ["Mask codec support", "On makes canPlayType() report “maybe” for common formats such as MP4 and WebM, “probably” when a codecs parameter is present for these formats, and an empty string for other formats. Off lets Firefox check actual support. A site may choose a format that cannot play."],
  "mediaCapabilities:spoof": ["Mask media capabilities", "On reports supported, smooth and powerEfficient as true for valid MediaCapabilities encoding and decoding queries. Off uses Firefox’s own checks. A site may select video that plays poorly or uses more battery than expected."],
  "mediaFeature:resolution": ["CSS resolution", "The display density reported through CSS resolution checks, in device pixels per CSS pixel. A value of 1 reports standard density and 2 reports double density. Websites use this to select images and layouts."],
  "mediaFeature:invertedColors": ["Report inverted colors", "On reports that the display uses inverted colors. Off reports normal colors. Websites may adapt images or colors based on this reported preference."],
  "mediaFeature:prefersReducedMotion": ["Prefer reduced motion", "On tells websites that reduced motion is preferred. Off reports no reduced-motion preference. Websites may disable animations or transitions in response."],
  "mediaFeature:prefersReducedTransparency": ["Prefer less transparency", "On tells websites that reduced transparency is preferred. Off reports no reduced-transparency preference. Websites may replace translucent panels with opaque backgrounds."],
  "voices:blockIfNotDefined": ["Limit speech voices", "By default, sites see a short list of names backed by local English voices. The voice you hear may differ from its display name. Turn this on to block system voices. Without a configured voice list, read-aloud may then be unavailable. Restart the browser after changing this setting."],
  "voices:fakeCompletion": ["Simulate speech playback", "For a configured fake voice, Cloakfox sends speech-start and speech-end events without producing that voice's audio. This gives a website a simulated successful speech result. The separate simulated speech speed controls the reported elapsed time."],
  "voices:fakeCompletion:charsPerSecond": ["Simulated speech speed", "The number of text characters per second used to calculate simulated speech duration. At the normal speech rate, 12 reports about 10 seconds for 120 characters. This affects the simulated result for configured fake voices."],
  "permissions:spoof": ["Mask permission status", "On reports prompt when websites query covered permissions, meaning permission would need to be requested. Camera and microphone statuses remain native. Off restores normal permission-status reporting. This setting does not grant permissions."],
  "indexedDB:databases:hidden": ["Hide database lists", "On makes indexedDB.databases() return an empty list, []. Existing databases remain stored and can still be opened by name. Off restores the normal database list for that website."],
  "document:lastModified:hidden": ["Hide fallback timestamp", "When a server gives a modification date, websites always see that date. Otherwise, Off (the default) lets document.lastModified return the current date and time, which can reveal your clock or time zone.\n\nOn returns an empty string (\"\"). Some sites expect a date and may fail to load or submit forms. Other time APIs still work."],
  "navigator:vibrate:disabled": ["Disable vibration", "On makes navigator.vibrate() return false. Off allows Firefox's normal vibration behavior, which still depends on device support and browser restrictions. This mainly matters on devices with vibration hardware."],
  "navigator:webgpu:disabled": ["Hide WebGPU", "On makes navigator.gpu unavailable to websites. Off restores native WebGPU availability when supported by Firefox and the device. Applications that need WebGPU for graphics or GPU computing can stop working while it is hidden."],
};

// Use the top layer so the card's clipping and scroll containers cannot cut
// off help. Keep the editor next to the icon uncovered whenever possible.
function attachTooltip(info, tooltip, refresh) {
  const win = info.ownerDocument.defaultView;
  let hideTimer;
  function keepOpen() {
    win.clearTimeout(hideTimer);
  }
  function hide() {
    keepOpen();
    if (tooltip.matches(":popover-open")) tooltip.hidePopover();
  }
  function leave() {
    // Let the pointer cross the gap to select or scroll the explanation.
    keepOpen();
    hideTimer = win.setTimeout(hide, 150);
  }
  function show() {
    keepOpen();
    if (tooltip.matches(":popover-open")) return;
    refresh();
    const icon = info.getBoundingClientRect();
    tooltip.showPopover();
    const { width, height } = tooltip.getBoundingClientRect();
    const inset = 10;
    const gap = 4;
    const above = icon.top - gap - height;
    const below = icon.bottom + gap;
    const top = above >= inset ? above : below;
    // A long explanation can be taller than the space on either side
    // vertically. Keep it off the trigger when there is room to its left.
    const left = above < inset && below + height > win.innerHeight - inset &&
      icon.left >= width + gap + inset ? icon.left - gap - width : icon.right + gap;
    tooltip.style.left = Math.max(inset, Math.min(left, win.innerWidth - width - inset)) + "px";
    tooltip.style.top = Math.max(inset, Math.min(top, win.innerHeight - height - inset)) + "px";
    win.addEventListener("scroll", hide);
    win.addEventListener("resize", hide);
  }

  info.addEventListener("pointerenter", event => {
    if (event.pointerType !== "touch") show();
  });
  info.addEventListener("pointerleave", event => {
    if (event.pointerType !== "touch") leave();
  });
  info.addEventListener("focus", show);
  info.addEventListener("blur", hide);
  info.addEventListener("click", show);
  tooltip.addEventListener("pointerenter", keepOpen);
  tooltip.addEventListener("pointerleave", leave);
  tooltip.addEventListener("beforetoggle", event => {
    if (event.newState === "closed") {
      keepOpen();
      win.removeEventListener("scroll", hide);
      win.removeEventListener("resize", hide);
    }
  });
}

export function createFieldName(document, key, label, value) {
  const name = document.createElement("div");
  name.className = "k field-name";
  name.title = key;
  const caption = document.createElement("span");
  caption.className = "field-caption";
  caption.textContent = label;
  name.append(caption, technicalKey(document, key));
  const details = FIELD_DETAILS[key];
  if (details) addHelp(name, key, label, details[1], () => value);
  return name;
}

function technicalKey(document, key) {
  const technical = document.createElement("code");
  // Long keys can break at a separator without changing copied text.
  for (const part of key.split(/(?<=[.:])/)) {
    if (technical.hasChildNodes()) technical.append(document.createElement("wbr"));
    technical.append(part);
  }
  technical.className = "field-key";
  return technical;
}

function addHelp(host, id, label, description, readValue) {
  const document = host.ownerDocument;
  const tooltip = document.createElement("div");
  tooltip.id = `field-help-${encodeURIComponent(id)}`;
  tooltip.className = "field-tooltip";
  tooltip.title = "";
  tooltip.setAttribute("popover", "auto");
  tooltip.setAttribute("role", "tooltip");
  tooltip.append(description);
  const current = document.createElement("div");
  current.className = "field-current";
  const heading = document.createElement("strong");
  heading.textContent = /^window\.(inner|outer)(Width|Height)$/.test(id)
    ? "Configured value" : "Current value";
  const value = document.createTextNode("");
  current.append(heading, " ", value);
  if (readValue) tooltip.append(current);

  const info = document.createElement("button");
  info.type = "button";
  info.className = "field-info";
  info.title = "";
  info.setAttribute("aria-label", `About ${label}`);
  info.setAttribute("aria-describedby", tooltip.id);
  attachTooltip(info, tooltip, () => {
    if (readValue) value.data = readValue();
  });
  host.append(info, tooltip);
  return tooltip;
}

// Keep buttons outside native labels. Clicking help must never change a
// setting, and a dependent checkbox can be disabled while its help is useful.
export function addControlHelp(control, key, description, label = control.labels[0]) {
  const document = control.ownerDocument;
  const host = document.createElement("div");
  const flag = label.classList.contains("flag-row");
  const checkbox = control.type === "checkbox";
  host.className = label.classList.contains("k") ? "k field-name" : "option-help";
  label.classList.remove("k");
  label.replaceWith(host);
  host.append(label);

  let text;
  if (flag) {
    host.classList.add("flag-help");
    const title = label.querySelector("strong");
    text = title.textContent;
    title.after(technicalKey(document, key));
  } else if (label.contains(control)) {
    const copy = [...label.childNodes].find(node => node.nodeType === 3 && node.textContent.trim());
    const title = document.createElement("span");
    title.className = "option-title";
    text = copy.textContent.trim();
    copy.replaceWith(title);
    title.append(text, technicalKey(document, key));
    if (checkbox) label.prepend(control);
  } else {
    text = label.textContent.trim();
    label.classList.add("field-caption");
    const keyHost = host.classList.contains("field-name") ? host : label;
    keyHost.append(technicalKey(document, key));
  }

  // Read the live state, including changes from container switches. Never
  // include free-form values, device names or credentials in help or search.
  const readValue = checkbox ? () =>
    (control.checked ? "On" : "Off") + (control.disabled ? " (locked)" : "") : null;
  const tooltip = addHelp(host, control.id || key, text, description, readValue);
  if (checkbox && !control.hasAttribute("aria-describedby")) {
    control.setAttribute("aria-describedby", tooltip.id);
  }
}

const OPTIONS = {
  "window-mode": ["cloakfox.display.window_mode", "Strict adds margins to keep pages at standard sizes. Balanced adjusts the browser window to fit the same sizes when possible. Fill window removes margins and exposes the exact page size. This choice applies across the profile."],
  "persona-choice": ["persona_index", "Choose a BrowserForge profile to preview. It takes effect when you apply the selected profile."],
  "persona-source": ["persona_source", "Selects the local model used to generate a new identity. Applying a new identity changes this container only."],
  "persona-version": ["persona_version", "Chooses the browser version for the next identity. Available versions depend on the browser family."],
  "persona-filter": ["persona_os_mode", "Limits the operating systems used for generation and matching profiles."],
  "persona-hardware": ["persona_hardware", "Limits the graphics families available when generating a new identity."],
  "chromium-presentation": ["chromium_presentation", "Chooses how future Chromium sessions open for this container."],
  "font-custom": ["fonts", "Replaces the generated font list for this container. Missing fonts can affect how sites display text."],
  "appearance-name-mode": ["cloakfox.appearance.name_mode", "Chooses the desktop name to use with the Firefox icon after restart."],
  "appearance-custom-name": ["cloakfox.appearance.custom_name", "Sets the desktop name for this profile when Custom is selected."],
  "screen-count": ["cloakfox.compat.screen_management.screen_count", "Sets the number of virtual displays reported to sites in the allowed list."],
  "screen-origins": ["cloakfox.compat.screen_management.origins", "Only these exact HTTPS origins can use the virtual screen layout. Include the scheme and omit paths."],
  "region-preset": ["region", "Fills in language and timezone fields together. Review the fields before saving this container’s region."],
  "region-locale": ["region.locale", "Controls date and number formatting. It can differ from the language you prefer for website content."],
  "region-languages": ["region.languages", "Lists preferred languages in order, starting with the primary browser language."],
  "region-timezone": ["region.timezone", "Sets the timezone for this region. Use a name such as America/Chicago so daylight saving rules apply."],
  "region-latitude": ["region.geolocation.latitude", "Position north or south of the equator in degrees. Sites still need location permission."],
  "region-longitude": ["region.geolocation.longitude", "Position east or west of the prime meridian in degrees. Sites still need location permission."],
  "region-accuracy": ["region.geolocation.accuracy", "Reported uncertainty around the approximate location, in metres. Higher numbers mean less precision."],
  "tz-select": ["timezone", "Overrides the default timezone for this container. When a manual region is active, edit the timezone in Region."],
  "network-mode": ["network_mode", "Chooses how new page connections are routed for this container."],
  "proxy-url": ["proxy_url", "Sets the proxy address for this container. Manage login details separately in the proxy manager."],
  "webrtc-mode": ["webrtc_mode", "Controls how calls can connect. Restrictive routing can prevent calls when no compatible relay is available."],
  "ip-auto": ["cloakfox.ip_conflicts.enabled", "Checks for shared IP addresses when visiting matching sites. This contacts external IP lookup services."],
  "ip-allow": ["allow_shared_ip", "Allows this container to share an IP address with others without triggering a conflict warning."],
  "ip-check-route": ["cloakfox.ip_conflicts.check_route", "Selects internal requests or temporary background tabs for IP checks. Changing this clears cached results."],
  "ip-response": ["cloakfox.ip_conflicts.response", "Choose a warning page or a notification when two containers visit the same host using the same IP."],
  "ip-rule-scope": ["cloakfox.ip_conflicts.rules / ip_rules", "Edit the default rules or the selected container’s own rules."],
  "ip-rule-mode": ["cloakfox.ip_conflicts.rules.mode", "Check all sites except exclusions, or limit checks to included hosts. Manual checks ignore these rules."],
  "ip-include": ["cloakfox.ip_conflicts.rules.include", "Includes these hostnames and their subdomains when checking only listed sites."],
  "ip-exclude": ["cloakfox.ip_conflicts.rules.exclude", "Skips these hostnames and their subdomains even if they also match an inclusion."],
  "privacy-preset": ["privacy_policy.preset", "Chooses the baseline privacy policy for this container. Temporary exceptions can relax it for specific sites."],
  "privacy-site": ["privacy_policy.exceptions[].site", "Identifies the site that needs a temporary exception in this container."],
  "privacy-vector": ["privacy_policy.exceptions[].vectors", "Selects the protection to relax for this site. Other protections stay in effect."],
  "privacy-duration": ["privacy_policy.exceptions[].expiresAt", "Determines when the temporary exception expires and the normal policy resumes."],
  "dns-mode": ["network.trr.mode", "Controls browser-wide DNS resolution. Encrypted-only mode prevents fallback to the system resolver."],
  "dns-resolver": ["network.trr.uri", "The HTTPS address of the DNS provider. The provider sees the names it resolves."],
  "dns-bootstrap": ["network.trr.bootstrapAddr", "A numeric IP address for connecting to the DNS provider before its hostname can be resolved."],
  "tracking-strip": ["privacy.query_stripping.enabled", "Removes recognized tracking parameters from links during normal browsing."],
  "tracking-private": ["privacy.query_stripping.enabled.pbmode", "Removes recognized tracking parameters from links in private windows."],
  "tracking-bounce": ["privacy.bounceTrackingProtection.mode", "Controls whether Firefox detects redirect trackers and clears their stored data. Fully disabling this requires a restart."],
  "container-routing": ["privacy.containers.switchDuringNavigation.enabled", "Opens matching top-level navigations in the container assigned to the exact hostname. Private windows are excluded."],
  "template-name": ["name", "The name to use for the template or new container."],
  "template-opening": ["startPages", "Pages to open when starting a container from this template."],
  "template-proxy": ["proxyRef", "Links to a saved proxy without copying credentials into the template."],
  "template-required": ["proxyRequired", "Blocks network access until a proxy is bound to the new container."],
  "template-temporary": ["temporary", "Deletes temporary container storage when its last tab closes or at the next startup."],
  "template-mode": ["personaOSMode", "Limits operating systems for new identities created from this template."],
  "template-persona": ["personaIndex", "Reuse a particular identity from the list or generate a fresh one for each new container."],
  "template-source": ["personaGeneration.source", "Selects the generation model when the template has no pinned persona."],
  "template-hardware": ["personaGeneration.hardware", "Limits the graphics families available for fresh identities."],
  "template-browser": ["personaGeneration.browser", "Sets the reported browser family for newly generated identities."],
  "template-version": ["personaGeneration.version", "Sets the browser version selection for newly generated identities."],
  "saved-proxy-saved": ["proxy_ref", "Select a proxy to edit or bind to the current container."],
  "saved-proxy-name": ["name", "Identifies this proxy in the saved proxy list."],
  "saved-proxy-url": ["url", "Address of the saved proxy. Enter credentials separately."],
  "saved-proxy-username": ["username", "Optional account name for proxy authentication. Credentials are stored in Firefox Password Manager."],
  "saved-proxy-password": ["password", "Optional password for proxy authentication. Credentials are stored in Firefox Password Manager."],
  "saved-proxy-clear": ["clearCredentials", "Removes the stored login for this proxy when you save changes."],
};

for (const kind of ["camera", "microphone", "speaker"]) {
  const prefix = `cloakfox.${kind}.website_label_`;
  OPTIONS[kind + "-device-name"] = [prefix + "map", "Sets the name websites see for this device after access is granted."];
  OPTIONS[kind + "-website-label"] = [prefix + "style", "Chooses how devices without individual names are labeled for websites."];
  OPTIONS[kind + "-website-custom"] = [prefix + "custom", "Sets the fallback name for devices without individual names."];
  if (kind !== "speaker") {
    OPTIONS[kind + "-exposure-mode"] = [`mediaDevices:${kind}Devices`, "Choose automatic selection or specify which devices sites can use, up to the configured maximum."];
  }
}

export function initSettingsHelp(document) {
  const family = document.querySelector(".browser-family-picker legend");
  family.classList.add("option-help");
  family.append(technicalKey(document, "persona_browser"));
  addHelp(family, "persona_browser", "Browser family", document.getElementById("cfx-browser-family-help").textContent);

  const generate = document.getElementById("cfx-generation-clear-overrides");
  const explanation = document.getElementById("cfx-generate-help");
  const row = generate.closest(".profile-utility-row");
  row.querySelector("details").remove();
  addHelp(row, generate.id, "Replace manual overrides", explanation, () => generate.checked ? "On" : "Off");

  // Keep the toolbar compact. Its settings show the key below the help text.
  for (const [id, key, title, description] of [
    ["enabled", "cloakfox.enabled", "Cloakfox", "Controls whether Cloakfox protections are enabled for this profile."],
    ["collapse-advanced", "cloakfox.ui.collapse_advanced", "Advanced overrides", "Start with advanced overrides collapsed. You can still expand individual sections."],
    ["layout", "cloakfox.ui.layout", "Layout", "Show one settings panel at a time or all controls together."],
    ["theme", "cloakfox.ui.theme", "Colors", "Chooses light or dark colors for this settings page."],
  ]) {
    const control = document.getElementById("cfx-" + id);
    const label = control.closest("label");
    const target = label.hidden ? label.nextElementSibling : label;
    const host = document.createElement("div");
    host.className = "toolbar-help";
    target.replaceWith(host);
    host.append(target);
    label.removeAttribute("title");
    const tip = addHelp(host, control.id, title, description);
    tip.append(technicalKey(document, key));
  }

  for (const label of document.querySelectorAll("label.flag-row")) {
    const control = label.querySelector("input");
    const key = control.dataset.pref || control.dataset.containerRendering || {
      "cfx-network-follow-identity": "network_follow_identity",
      "cfx-ip-lookup": "cloakfox.webrtc.ip_lookup.enabled",
    }[control.id];
    const copy = label.querySelector("small");
    if (!key || !copy) continue;
    // Move existing copy with its accessible description ID intact.
    addControlHelp(control, key, copy, label);
    if (control.id === "cfx-ip-lookup") {
      const warning = document.createElement("small");
      warning.textContent = "Contacts ipify, icanhazip and ident.me using the browser route.";
      label.querySelector("strong").parentElement.append(warning);
    }
  }
  for (const choice of document.querySelectorAll(".appearance-choice")) {
    const control = choice.querySelector("input");
    const copy = choice.querySelector(".appearance-copy");
    const description = copy.querySelector("p").textContent;
    copy.querySelector(".control-info, .card-help").remove();
    addControlHelp(control, control.dataset.pref, description, copy.querySelector("label"));
  }
  for (const [id, [key, description]] of Object.entries(OPTIONS)) {
    const control = document.getElementById("cfx-" + id);
    if (control?.labels?.length) addControlHelp(control, key, description);
  }
  const scope = document.getElementById("cfx-ip-rule-scope");
  scope?.addEventListener("change", () => {
    const prefix = scope.value === "global" ? "cloakfox.ip_conflicts.rules." : "ip_rules.";
    for (const [id, field] of [["rule-mode", "mode"], ["include", "include"], ["exclude", "exclude"]]) {
      const label = document.getElementById("cfx-ip-" + id).labels[0];
      label.querySelector("code").replaceWith(technicalKey(document, prefix + field));
    }
  });
}
