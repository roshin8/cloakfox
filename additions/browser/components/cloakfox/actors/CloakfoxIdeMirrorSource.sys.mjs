/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

export const MAX_FILE_CHARS = 24_000;
const SOURCE_PATH = /^(?:[\w@-][\w .@-]*\/)*(?:[\w@-][\w .@-]*\.[\w-]+|\.cpad)$/;

export function ideLocation(href) {
  const url = new URL(href);
  if (url.origin === "https://app.coderpad.io" && /^\/sandbox\/?$/.test(url.pathname)) {
    return { site: "CoderPad", scope: url.pathname };
  }
  if (["https://www.hackerrank.com", "https://hackerrank.com"].includes(url.origin) &&
      /^\/challenges\/[\w-]+\/problem\/?$/.test(url.pathname)) {
    return { site: "HackerRank", scope: url.pathname };
  }
  return null;
}

export function editorScope(doc, location) {
  if (location.site !== "CoderPad") return location.scope;
  const labels = new Set([...doc.querySelectorAll("button")].map(button =>
    (button.getAttribute("aria-label") || button.textContent).trim()).filter(label =>
    /^[\w #+.-]{1,50} Project$/.test(label)));
  return labels.size === 1 ? `${location.scope}:${[...labels][0]}` : null;
}

function filePath(tab) {
  return [tab.getAttribute("data-path"), tab.getAttribute("aria-label"),
    tab.getAttribute("title"), tab.textContent].map(value => value?.trim()).find(value =>
    value && value.length <= 240 && SOURCE_PATH.test(value) &&
    !value.split("/").some(part => /^(?:credentials|secrets?|id_rsa)(?:\.|$)/i.test(part)));
}

/** Read a public editor buffer when the page exposes it. DOM lines are excerpts. */
export function readEditor(doc, page, site) {
  const visible = [...doc.querySelectorAll(".monaco-editor")].filter(node => node.getClientRects().length);
  const pane = visible.find(node => node.contains(doc.activeElement)) ?? (visible.length === 1 ? visible[0] : null);
  if (!pane) return null;

  const selected = [...doc.querySelectorAll('[role="tab"][aria-selected="true"]')];
  const paths = [...new Set(selected.map(filePath).filter(Boolean))];
  if (paths.length > 1 || (site === "CoderPad" && !paths.length)) return null;
  const path = paths[0] ?? "solution";

  try {
    const editors = page.monaco?.editor?.getEditors?.() ?? [];
    const editor = editors.find(instance => instance.getDomNode() === pane);
    const model = editor?.getModel();
    const modelPath = model?.uri?.path?.split("/").at(-1);
    if (paths.length && model?.uri?.scheme === "file" && modelPath !== path.split("/").at(-1)) return null;
    const value = model?.getValue();
    if (typeof value === "string") {
      return { path, text: value.slice(0, MAX_FILE_CHARS), complete: value.length <= MAX_FILE_CHARS };
    }
  } catch (_) { /* Public Monaco exports vary across embeds. */ }

  const lines = [...pane.querySelectorAll(".view-lines .view-line")];
  const text = lines.map(line => line.textContent.replaceAll("\u00a0", " ")).join("\n");
  return lines.length ? { path, text: text.slice(0, MAX_FILE_CHARS), complete: false } : null;
}
