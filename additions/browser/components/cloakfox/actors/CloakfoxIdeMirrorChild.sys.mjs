/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { editorScope, ideLocation, readEditor } from "resource:///actors/CloakfoxIdeMirrorSource.sys.mjs";

export class CloakfoxIdeMirrorChild extends JSWindowActorChild {
  #timer = null;
  #checking = false;
  #generation = null;
  #candidate = null;
  #files = new Map();
  #lastRequest = null;

  handleEvent(event) {
    if (event.type === "pageshow" && this.#timer === null) {
      this.#timer = this.contentWindow.setInterval(() => void this.#tick(), 400);
      void this.#tick();
    } else if (event.type === "pagehide") {
      this.didDestroy();
    }
  }

  didDestroy() {
    if (this.#timer !== null) this.contentWindow?.clearInterval(this.#timer);
    this.#timer = null;
    this.#generation = null;
    this.#candidate = null;
    this.#files.clear();
    this.#lastRequest = null;
  }

  async #tick() {
    if (this.#checking || this.document?.visibilityState !== "visible") return;
    this.#checking = true;
    try {
      const location = ideLocation(this.document.documentURI);
      if (!location) return;
      const state = await this.sendQuery("State");
      if (this.#timer === null || state?.inactive) return;
      const scope = state?.token && editorScope(this.document, location);
      const generation = scope ? `${state.token}:${scope}` : null;
      if (generation !== this.#generation) {
        this.#generation = generation;
        this.#candidate = null;
        this.#files.clear();
      }
      if (!generation) return;
      const current = readEditor(this.document, this.contentWindow.wrappedJSObject, location.site);
      if (!current) return;
      // On file switches, wait for a second sample so an asynchronously
      // rerendered editor has a chance to catch up to the selected tab.
      const stable = current.path === this.#candidate?.path;
      this.#candidate = current;
      if (!stable) return;
      this.#files.delete(current.path);
      this.#files.set(current.path, current);
      if (this.#files.size > 10) this.#files.delete(this.#files.keys().next().value);
      if (state.requestId && state.requestId !== this.#lastRequest) {
        const accepted = await this.sendQuery("Snapshot", {
          requestId: state.requestId,
          token: state.token,
          activePath: current.path,
          files: [...this.#files.values()].reverse(),
        });
        if (accepted) this.#lastRequest = state.requestId;
      }
    } catch (_) { /* Detached page or unavailable local integration. */ }
    finally { this.#checking = false; }
  }
}
