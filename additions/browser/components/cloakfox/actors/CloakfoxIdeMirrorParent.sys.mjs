/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { ideLocation, MAX_FILE_CHARS } from "resource:///actors/CloakfoxIdeMirrorSource.sys.mjs";

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export class CloakfoxIdeMirrorParent extends JSWindowActorParent {
  async receiveMessage({ name, data }) {
    if (Services.appinfo.OS !== "Darwin" || !["State", "Snapshot"].includes(name)) return null;
    const browser = this.browsingContext.top.embedderElement;
    const window = browser?.ownerGlobal;
    const selected = () => window?.gBrowser?.selectedBrowser === browser &&
      Services.wm.getMostRecentWindow("navigator:browser") === window;
    if (!browser || !selected()) return { inactive: true };
    const location = ideLocation(browser.currentURI.spec);
    if (!location) return null;
    const home = Services.dirsvc.get("Home", Ci.nsIFile).path;
    const directory = PathUtils.join(home, "Library", "Application Support", "Meeting Copilot Browser IDE");
    try {
      const session = await IOUtils.readJSON(PathUtils.join(directory, "session.json"));
      if (!UUID.test(session.token) || !Number.isSafeInteger(session.expiresAt) || session.expiresAt <= Date.now()) return null;
      const request = await IOUtils.readJSON(PathUtils.join(directory, `request-${session.token}.json`)).catch(() => null);
      const requestId = request?.token === session.token && UUID.test(request.id) &&
        Number.isSafeInteger(request.expiresAt) && request.expiresAt > Date.now() ? request.id : null;
      if (name === "State") return { token: session.token, requestId };
      if (!requestId || data?.requestId !== requestId || data.token !== session.token ||
          !Array.isArray(data.files) || !selected() || ideLocation(browser.currentURI.spec)?.scope !== location.scope) return null;
      let characters = 0;
      const files = [];
      for (const file of data.files.slice(0, 10)) {
        if (typeof file?.path !== "string" || file.path.length > 240 ||
            typeof file.text !== "string" || file.text.length > MAX_FILE_CHARS ||
            typeof file.complete !== "boolean" || characters + file.text.length > 120_000) continue;
        characters += file.text.length;
        files.push({ path: file.path, text: file.text, complete: file.complete });
      }
      const target = PathUtils.join(directory, `response-${requestId}.json`);
      const temporary = await IOUtils.createUniqueFile(directory, "editor-response.tmp", 0o600);
      try {
        await IOUtils.writeJSON(temporary, {
          id: requestId, token: session.token, activePath: String(data.activePath).slice(0, 240), site: location.site, files,
        });
        if (request.expiresAt <= Date.now() || !selected() || ideLocation(browser.currentURI.spec)?.scope !== location.scope) return null;
        await IOUtils.move(temporary, target, { noOverwrite: true });
        return true;
      } finally { await IOUtils.remove(temporary, { ignoreAbsent: true }); }
    } catch (_) { /* The receiving app may be disabled, disconnected or already answered. */ }
    return null;
  }
}
