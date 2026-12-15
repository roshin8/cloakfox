/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { chatSource, ideLocation, MAX_FILE_CHARS, MAX_TASK_CHARS, platformAssistantLocation } from "resource:///actors/CloakfoxIdeMirrorSource.sys.mjs";

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export class CloakfoxIdeMirrorParent extends JSWindowActorParent {
  #published = "";
  #until = 0;
  #sourceId = "";

  async receiveMessage({ name, data }) {
    if (Services.appinfo.OS !== "Darwin" || !["State", "Snapshot"].includes(name)) return null;
    const browser = this.browsingContext.top.embedderElement;
    const window = browser?.documentGlobal;
    const selected = () => window?.gBrowser?.selectedBrowser === browser &&
      Services.wm.getMostRecentWindow("navigator:browser") === window;
    if (!browser || !selected()) { this.#until = 0; return { inactive: true }; }
    if (!platformAssistantLocation(browser.currentURI.spec)) return null;
    const home = Services.dirsvc.get("Home", Ci.nsIFile).path;
    const configuredDirectory = Services.env.get("MEETING_COPILOT_BROWSER_IDE_DIR");
    const directory = configuredDirectory.startsWith("/") ? configuredDirectory :
      PathUtils.join(home, "Library", "Application Support", "Meeting Copilot Browser IDE");
    try {
      const session = await IOUtils.readJSON(PathUtils.join(directory, "session.json"));
      if (!UUID.test(session.token) || !Number.isSafeInteger(session.expiresAt) || session.expiresAt <= Date.now()) return null;
      if (name === "State" && data && selected()) {
        if (data.href !== browser.currentURI.spec) return null;
        const source = chatSource(browser.currentURI.spec, data.question);
        if (source) {
          const editorState = source.site === "CoderPad" &&
            ["project", "scanning", "source", "excerpt", "recent", "no-file", "no-pane", "no-text"].includes(data.editorState)
            ? data.editorState : undefined;
          const stamp = JSON.stringify([session.token, source.scope, source.title, editorState]);
          if (stamp !== this.#published || Date.now() >= this.#until) {
            const hash = Cc["@mozilla.org/security/hash;1"].createInstance(Ci.nsICryptoHash);
            hash.init(hash.SHA256);
            const bytes = new TextEncoder().encode(source.scope);
            hash.update(bytes, bytes.length);
            this.#sourceId = Array.from(hash.finish(false), c => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
            const dest = PathUtils.join(directory, "source.json");
            await IOUtils.writeJSON(dest, {
              token: session.token, id: this.#sourceId, site: source.site, title: source.title, at: Date.now(), editorState,
            }, { tmpPath: dest + "." + this.#sourceId + ".tmp" });
            this.#published = stamp;
            this.#until = Date.now() + 750;
          }
        } else this.#sourceId = "";
      }
      const request = await IOUtils.readJSON(PathUtils.join(directory, `request-${session.token}.json`)).catch(() => null);
      const requestId = request?.token === session.token && UUID.test(request.id) &&
        Number.isSafeInteger(request.expiresAt) && request.expiresAt > Date.now() ? request.id : null;
      if (requestId && request.sourceId !== undefined && request.sourceId !== this.#sourceId) return null;
      const isAssistant = requestId && request.kind === "assistant";
      const project = !!(isAssistant && request.project === true && request.sourceId && request.sourceId === this.#sourceId);
      const locate = isAssistant ? platformAssistantLocation : ideLocation;
      const location = locate(browser.currentURI.spec);
      if (!location && name === "State" && this.#sourceId)
        return { token: session.token, requestId: null };
      if (!location) return null;
      if (name === "State") return { token: session.token, requestId, ...(isAssistant ? { kind: "assistant", project } : {}) };
      if (!requestId || data?.requestId !== requestId || data.token !== session.token ||
          !Array.isArray(data.files) || (isAssistant && data.scope !== location.scope) ||
          !selected() || locate(browser.currentURI.spec)?.scope !== location.scope) return null;
      let characters = 0;
      const files = [];
      for (const file of data.files.slice(0, project ? 60 : 10)) {
        if (typeof file?.path !== "string" || file.path.length > 240 ||
            typeof file.text !== "string" || file.text.length > MAX_FILE_CHARS ||
            typeof file.complete !== "boolean" || characters + file.text.length > 120_000) continue;
        characters += file.text.length;
        files.push({ path: file.path, text: file.text, complete: file.complete });
      }
      const target = PathUtils.join(directory, `response-${requestId}.json`);
      const temporary = await IOUtils.createUniqueFile(directory, "editor-response.tmp", 0o600);
      try {
        const assistant = isAssistant && data.assistant ? {
          task: typeof data.assistant.task === "string" ? data.assistant.task.slice(0, MAX_TASK_CHARS) : "",
          transcript: typeof data.assistant.transcript === "string" ? data.assistant.transcript.slice(0, 7_000) : "",
          busy: data.assistant.busy === true,
          messages: Array.isArray(data.assistant.messages) ? data.assistant.messages.slice(-8).flatMap(message =>
            ["assistant", "user"].includes(message?.role) && typeof message.text === "string"
              ? [{ role: message.role, text: message.text.slice(0, 4_000) }] : []) : [],
        } : null;
        await IOUtils.writeJSON(temporary, {
          id: requestId, token: session.token, sourceId: this.#sourceId, activePath: String(data.activePath).slice(0, 240), site: location.site, files,
          ...(project ? { project: { total: Number(data.total) } } : {}),
          ...(isAssistant ? { assistant } : {}),
        });
        if (request.expiresAt <= Date.now() || !selected() || locate(browser.currentURI.spec)?.scope !== location.scope) return null;
        await IOUtils.move(temporary, target, { noOverwrite: true });
        return true;
      } finally { await IOUtils.remove(temporary, { ignoreAbsent: true }); }
    } catch (_) { /* The receiving app may be disabled, disconnected or already answered. */ }
    return null;
  }
}
