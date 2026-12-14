/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { loadInterviewQuestion, interviewQuestion, questionLabel, editorScope, ideLocation, platformAssistantLocation, readEditor, readPlatformAssistant } from "resource:///actors/CloakfoxIdeMirrorSource.sys.mjs";

export class CloakfoxIdeMirrorChild extends JSWindowActorChild {
  #timer = null;
  #questionKey = null;
  #question = "";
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
    this.#questionKey = null;
    this.#question = "";
    this.#candidate = null;
    this.#files.clear();
    this.#lastRequest = null;
  }

  async #tick() {
    if (this.#checking || this.document?.visibilityState !== "visible") return;
    this.#checking = true;
    try {
      const href = this.document.documentURI;
      const location = ideLocation(href);
      const assistantLocation = platformAssistantLocation(href);
      if (!assistantLocation) return;
      const question = questionLabel(this.document);
      const state = await this.sendQuery("State", { question, href });
      if (this.#timer === null || state?.inactive) return;
      if (this.document.documentURI !== href) return;
      const key = state?.token ? JSON.stringify([state.token, assistantLocation.scope, question]) : null;
      if (key !== this.#questionKey) {
        this.#questionKey = key;
        this.#question = "";
      }
      if (key) {
        const text = interviewQuestion(this.document, question);
        if (text) this.#question = text;
      }
      const scope = state?.token && location && editorScope(this.document, location);
      const generation = scope ? `${state.token}:${scope}` : null;
      if (generation !== this.#generation) {
        this.#generation = generation;
        this.#candidate = null;
        this.#files.clear();
      }
      if (state?.kind === "assistant" && state.requestId && state.requestId !== this.#lastRequest) {
        const panel = readPlatformAssistant(this.document);
        const file = readEditor(this.document, this.contentWindow.wrappedJSObject, assistantLocation.site);
        if (!this.#question && key) {
          const text = await loadInterviewQuestion(this.document, question, ms =>
            new Promise(resolve => this.contentWindow.setTimeout(resolve, ms)));
          if (this.#timer === null || this.document.documentURI !== href ||
              this.#questionKey !== key || this.document.visibilityState !== "visible") return;
          if (text) this.#question = text;
        }
        const assistant = this.#question
          ? { messages: [], transcript: "", busy: false, ...panel, task: this.#question }
          : panel;
        const accepted = await this.sendQuery("Snapshot", {
          requestId: state.requestId,
          token: state.token,
          scope: assistantLocation.scope,
          assistant,
          activePath: file?.path ?? "",
          files: file ? [file, ...[...this.#files.values()].reverse().filter(item => item.path !== file.path)] : [],
        });
        if (accepted) this.#lastRequest = state.requestId;
        return;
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
