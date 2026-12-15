/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

export const MAX_TASK_CHARS = 48_000;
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

export function platformAssistantLocation(href) {
  const url = new URL(href);
  const site = url.origin === "https://app.coderpad.io" ? "CoderPad" :
    ["https://www.hackerrank.com", "https://hackerrank.com"].includes(url.origin) ? "HackerRank" : null;
  return site ? { site, scope: url.origin + url.pathname + url.search } : null;
}

const ASSISTANT_LABEL = /^(?:shared ai assist|ai assist|ai assistant|ai tutor)$/i;
const TASK_LABEL = /^(?:problem statement|question|task instructions|instructions)$/i;
const MESSAGE = "[data-message-author-role], [data-author-role], [data-role='assistant'], [data-role='user']";
const CONVERSATION = "[role='log'], [aria-label='Conversation' i], [aria-label='Chat history' i], [aria-label='Messages' i]";

function visibleText(node) {
  return node?.getClientRects().length ? (node.innerText ?? "").trim() : "";
}

function labeledRegions(doc, label) {
  return [...doc.querySelectorAll("[aria-label], [aria-labelledby], [role='tab'][aria-controls]")].flatMap(node => {
    const title = node.getAttribute("aria-label") ??
      node.getAttribute("aria-labelledby")?.split(/\s+/).map(id => doc.getElementById(id)?.textContent).join(" ") ??
      node.textContent;
    if (!label.test(title?.trim() ?? "")) return [];
    const region = doc.getElementById(node.getAttribute("aria-controls")) ?? node;
    return region.getClientRects().length ? [region] : [];
  });
}

function readTurns(root, visible) {
  return [...root.querySelectorAll(MESSAGE)].filter(visible).flatMap(node => {
    const role = node.getAttribute("data-message-author-role") ?? node.getAttribute("data-author-role") ??
      node.getAttribute("data-role");
    const text = visibleText(node).slice(0, 4_000);
    return (role === "assistant" || role === "user") && text ? [{ role, text }] : [];
  }).slice(-8);
}

// HackerRank's interview agent has a session list and composer instead of
// an AI Assist tab. Keep the editor preview and other sessions out of scope.
function interviewAgent(doc) {
  if (!/^https:\/\/(?:www\.)?hackerrank\.com\/pair\/[^/]+\/questions\//.test(doc.documentURI)) return null;
  const visible = node => node.getClientRects().length &&
    !node.closest('[hidden], [aria-hidden="true"], [inert]') &&
    (node.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) ?? true);
  const composers = [...doc.querySelectorAll(
    '[aria-label="Message the agent" i], [placeholder="Message the agent" i], [aria-placeholder="Message the agent" i]'
  )].filter(visible);
  if (composers.length !== 1) return null;
  for (let node = composers[0].parentElement; node && node !== doc.body; node = node.parentElement) {
    if (node.querySelector('.monaco-editor, [aria-label="Right pane tabs" i], [aria-label="Sessions list" i]')) break;
    const messages = readTurns(node, visible);
    if (messages.some(turn => turn.role === "assistant")) {
      return { messages, task: "", transcript: "", busy: !!node.querySelector('[aria-busy="true"]') };
    }
    // Plan cards may have no role attributes. Only accept a rendered card
    // with the agent's controls and a heading, never the whole workspace.
    const buttons = [...node.querySelectorAll('button, [role="button"]')].filter(visible);
    const label = button => button.getAttribute("aria-label") || visibleText(button);
    // Plain replies end in a Copy response control. Read its own answer
    // container without invoking the action or touching the clipboard.
    const last = buttons.findLast(button => /^(Copy response|View Plan)$/i.test(label(button)));
    if (last && /^Copy response$/i.test(label(last))) {
      for (let box = last.parentElement; box && box !== node; box = box.parentElement) {
        if (box.contains(composers[0]) || box.querySelector(
          'textarea, [contenteditable="true"], [role="tablist"], [data-role="user"], [data-message-author-role="user"], [aria-label^="Question:" i]'
        )) break;
        if (buttons.some(b => b !== last && box.contains(b) && /^(Copy response|View Plan)$/i.test(label(b)))) break;
        const text = visibleText(box)
          .replace(/\s*Copy response\s*$/i, "")
          .replace(/(?:^|\n)\s*(?:\d+h\s*)?(?:\d+m\s*)?\d+(?:\.\d+)?s\s*[·•|]?\s*$/i, "")
          .replace(/^(?:Thought|Worked) for [^\n]+\n+/i, "").trim();
        if (!text || /^(?:Thought|Worked) for [^\n]+$/i.test(text)) continue;
        return { messages: [{ role: "assistant", text: text.slice(0, 4000) }],
          task: "", transcript: "", busy: !!box.querySelector('[aria-busy="true"]') };
      }
      return null;
    }
    const plan = last;
    if (!plan) continue;
    for (let card = plan.parentElement; card && card !== node; card = card.parentElement) {
      if (card.contains(composers[0]) || card.querySelector('textarea, [contenteditable="true"], [role="tablist"]')) break;
      if (!buttons.some(button => card.contains(button) && label(button) === "Build")) continue;
      const heading = [...card.querySelectorAll('h1,h2,h3,[role="heading"]')].find(visible);
      const title = visibleText(heading);
      const body = visibleText(card);
      const start = title ? body.indexOf(title) : -1;
      if (start >= 0) return {
        messages: [{ role: "assistant", text: body.slice(start, start + 4000) }],
        task: "", transcript: "", busy: !!card.querySelector('[aria-busy="true"]'),
      };
    }
  }
  return null;
}

// A closed HTML disclosure has a rendered summary but no rendered body.
// Walk only the selected question's document, preserving lists and code
// without changing the page, clicking controls or copying other UI.
export function questionContent(root) {
  const chunks = [];
  const block = /^(?:article|section|div|p|li|ul|ol|h[1-6]|pre|br|tr|summary|details|blockquote)$/;
  function visit(node, pre = false) {
    if (node.nodeType === 3) {
      chunks.push(pre ? node.nodeValue : node.nodeValue.replace(/\s+/g, " "));
      return;
    }
    if (node.nodeType !== 1 || node.matches(
      'script,style,template,noscript,iframe,svg,form,input,textarea,button,select,[hidden],[inert],[aria-hidden="true"],[contenteditable="true"],[data-private]'
    ) || node.style?.display === "none" || node.style?.visibility === "hidden") return;
    const tag = node.localName;
    if (block.test(tag)) chunks.push("\n");
    if (tag === "img" && node.alt) chunks.push(node.alt);
    if (tag === "li") chunks.push("- ");
    for (const child of node.childNodes) visit(child, pre || tag === "pre");
    if (tag === "td" || tag === "th") chunks.push("\t");
    if (block.test(tag)) chunks.push("\n");
  }
  for (const child of root.childNodes) visit(child);
  return chunks.join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

// The interview question is a separate document, often displayed instead
// of the agent. Read the rendered document, including scrollable examples.
export function interviewQuestion(doc, title) {
  if (!/^https:\/\/(?:www\.)?hackerrank\.com\/pair\/[^/]+\/questions\//.test(doc.documentURI)) return "";
  const normalize = value => value.replace(/\s+/g, " ").trim().toLowerCase();
  const expected = normalize(title || "");
  const candidates = [...doc.querySelectorAll('[aria-label^="Question:" i]')].filter(node => {
    const label = normalize(node.getAttribute("aria-label").slice(9));
    return label && (!expected || label === expected) &&
      !node.closest('[hidden], [aria-hidden="true"], [inert]') &&
      !node.querySelector('textarea, [contenteditable="true"], .monaco-editor') &&
      node.getClientRects().length;
  });
  if (candidates.length !== 1) return "";
  const root = candidates[0];
  const body = root.querySelector("details") ? questionContent(root) : visibleText(root);
  if (normalize(body) === expected) return "";
  const suffix = "\n[Question exceeds capture limit. Remaining text omitted.]";
  return body.length > MAX_TASK_CHARS ? body.slice(0, MAX_TASK_CHARS - suffix.length) + suffix : body;
}

/** Read rendered chat and task text from explicitly labeled parts of the active page. */
export function readPlatformAssistant(doc) {
  const panels = labeledRegions(doc, ASSISTANT_LABEL);
  const candidates = [...new Set(panels)].filter(node =>
    node.matches("[role='tabpanel'], [role='region'], [role='log'], aside, section") ||
    node.querySelector(`${CONVERSATION}, ${MESSAGE}`));
  const panel = candidates.find(node => candidates.every(other => node === other || node.contains(other)));
  if (!panel) return candidates.length ? null : interviewAgent(doc);
  const transcript = panel.matches(CONVERSATION) ? panel : panel.querySelector(CONVERSATION);
  const messages = readTurns(transcript ?? panel, node => !node.closest?.('[aria-hidden="true"], [inert]'));
  const task = labeledRegions(doc, TASK_LABEL)
    .filter(node => !panel.contains(node) && node.matches("[role='tabpanel'], [role='region'], main, article, section"))
    .map(node => visibleText(node)).find(Boolean) ??
    visibleText(doc.querySelector(".challenge_problem_statement"));
  return {
    messages,
    transcript: messages.length ? "" : visibleText(transcript).slice(-7_000),
    task: task.slice(0, MAX_TASK_CHARS),
    busy: panel.matches("[aria-busy='true']") || Boolean(panel.querySelector("[aria-busy='true']")),
  };
}

export function editorScope(doc, location) {
  if (location.site !== "CoderPad") return location.scope;
  const labels = new Set([...doc.querySelectorAll("button")].map(button =>
    (button.getAttribute("aria-label") || button.textContent).trim()).filter(label =>
    /^[\w #+.-]{1,50} Project$/.test(label)));
  return labels.size === 1 ? `${location.scope}:${[...labels][0]}` : null;
}

function isDependencyPath(path) {
  return typeof path === "string" && /(?:^|[\\/])(?:node_modules(?:[\\/]|$)|package-lock\.json$)/i.test(path);
}

function filePath(tab) {
  if (!tab) return null;
  // The accessible tab name can include the icon button's hidden "Close file.tsx".
  const labels = [tab.getAttribute("data-path"), tab.getAttribute("aria-label"),
    tab.getAttribute("title"), tab.textContent];
  for (const close of tab.querySelectorAll?.('button, [role="button"]') ?? []) {
    labels.push(close.getAttribute("aria-label"), close.getAttribute("title"));
  }
  // A shortened tab label can hide a dependency directory named in the tooltip.
  const dependency = labels.find(isDependencyPath);
  if (dependency) return dependency;
  for (const label of labels) {
    const path = label?.trim().replace(/^Close\s+/i, "").replace(/^(.+?)\s*Close\s+\1$/i, "$1").trim();
    if (path && path.length <= 240 && SOURCE_PATH.test(path) &&
        !path.split("/").some(part => /^(?:credentials|secrets?|id_rsa)(?:\.|$)/i.test(part))) return path;
  }
  return null;
}

const OPEN_FILES = '[role="tablist"][aria-label="Open files" i]';
const CODE_PANE = ".monaco-editor, .cm-editor, .CodeMirror, .ace_editor";
export function openFilePaths(doc) {
  const tabs = doc.querySelector?.(OPEN_FILES);
  if (!tabs) return [];
  const paths = [...tabs.querySelectorAll('[role="tab"]')].map(filePath).filter(Boolean);
  return paths.filter(path => !isDependencyPath(path) && paths.indexOf(path) === paths.lastIndexOf(path));
}

/** A code pane and the AI composer can both be Monaco instances. Only search
 * the nearest container shared with the selected file strip. */
function visibleEditors(root, selector) {
  // CoderPad's .monaco-editor wrapper encloses another .monaco-editor.
  // Count the actual leaf editor once, but keep split panes ambiguous.
  const nodes = [...root.querySelectorAll(selector)].filter(node => node.getClientRects().length);
  return nodes.filter(node => !nodes.some(child => child !== node && node.contains(child)));
}

function filePane(tabs) {
  for (let root = tabs.parentElement; root && root !== tabs.ownerDocument.body; root = root.parentElement) {
    if (root.querySelector('[aria-label="Message the agent" i], [aria-label="Sessions list" i]')) break;
    const panes = visibleEditors(root, CODE_PANE);
    if (panes.length) return panes.length === 1 ? panes[0] : null;
    if (root.matches('[role="tabpanel"]')) break;
  }
  return null;
}

/** Read a public editor buffer when the page exposes it. DOM lines are excerpts. */
export function readEditor(doc, page, site, status = {}) {
  const tabs = site === "CoderPad" && doc.querySelector?.(OPEN_FILES);
  const selected = [...(tabs || doc).querySelectorAll('[role="tab"][aria-selected="true"]')];
  const paths = [...new Set(selected.map(filePath).filter(Boolean))];
  status.state = "no-file";
  if (paths.length > 1 || (site === "CoderPad" && !paths.length)) return null;
  const path = paths[0] ?? "solution";
  if (site === "CoderPad" && isDependencyPath(path)) return null;
  if (tabs && (!openFilePaths(doc).includes(path) ||
      tabs.parentElement?.querySelector('[aria-label="Preview" i][aria-pressed="true"]'))) return null;
  status.state = "no-pane";
  let pane;
  if (tabs) pane = filePane(tabs);
  else {
    const visible = visibleEditors(doc, ".monaco-editor");
    pane = visible.find(node => node.contains(doc.activeElement)) ?? (visible.length === 1 ? visible[0] : null);
  }
  if (!pane) return null;
  status.state = "no-text";
  try {
    const editors = page.monaco?.editor?.getEditors?.() ?? [];
    const editor = editors.find(instance => instance.getDomNode() === pane);
    let model = editor?.getModel();
    if (!model && tabs) {
      const models = (page.monaco?.editor?.getModels?.() ?? []).filter(candidate => {
        const name = candidate.uri?.path;
        return candidate.uri?.scheme === "file" && (name === path || name?.endsWith("/" + path));
      });
      if (models.length === 1) model = models[0];
    }
    if (site === "CoderPad" && isDependencyPath(model?.uri?.path)) return null;
    const modelPath = model?.uri?.path?.split("/").at(-1);
    if (paths.length && model?.uri?.scheme === "file" && modelPath !== path.split("/").at(-1)) return null;
    const value = model?.getValue();
    if (typeof value === "string") {
      return { path, text: value.slice(0, MAX_FILE_CHARS), complete: value.length <= MAX_FILE_CHARS };
    }
  } catch (_) { /* Public Monaco exports vary across embeds. */ }

  const lines = [...pane.querySelectorAll(".view-lines .view-line, .cm-content > .cm-line, .CodeMirror-code > div pre, .ace_text-layer .ace_line")];
  const text = lines.map(line => line.textContent.replaceAll("\u00a0", " ")).join("\n");
  return lines.length ? { path, text: text.slice(0, MAX_FILE_CHARS), complete: false } : null;
}

// Resolve Monaco through its mounted editor wrapper when the host bundles
// Monaco as a module instead of publishing window.monaco. Stay within the
// mounted widget and use its public editor / model API.
function* widgetBindings(node, depth) {
  const element = node?.wrappedJSObject;
  if (!element) return;
  const key = Object.keys(element).find(k => k.startsWith("__reactFiber$"));
  let binding = key && element[key];
  for (let i = 0; binding && i < depth; i++, binding = binding.return) {
    yield binding;
  }
}

function projectPath(value) {
  if (typeof value !== "string") return null;
  const path = value.replace(/^\//, "");
  if (!path || isDependencyPath(path) || path.length > 240 || !SOURCE_PATH.test(path.replace(/^\.plans\//, "plans/")) ||
      /(?:^|\/)(?:dist|build|coverage|vendor|credentials|secrets?|id_rsa)(?:[./]|$)/i.test(path) ||
      /\.(?:lock|pem|key|png|jpg|gif|map|woff2?|pdf|zip|wasm)$/i.test(path)) return null;
  return path;
}

function sourceFile(path, value) {
  if (!projectPath(path) || typeof value !== "string" || value.includes("\0")) return null;
  return { path, text: value.slice(0, MAX_FILE_CHARS), complete: value.length <= MAX_FILE_CHARS };
}

function codeModel(pane, page) {
  const apis = [page.monaco?.editor];
  let value, model;
  const node = pane?.closest?.(".react-monaco-editor-react");
  for (const binding of widgetBindings(node, 16)) {
    const instance = binding.stateNode;
    const props = binding.memoizedProps;
    if (typeof props?.value === "string" && props.value) value ??= props.value;
    if (instance?.monaco?.editor) apis.push(instance.monaco.editor);
    const editors = [instance?.editor, props?.editor, props?.editorRef?.current];
    let hook = binding.memoizedState;
    for (let i = 0; hook && i < 24; i++, hook = hook.next) {
      const ref = hook.memoizedState?.current;
      if (ref?.getModel) editors.push(ref);
      if (ref?.editor?.getModels) apis.push(ref.editor);
    }
    for (const editor of editors) {
      if (typeof editor?.getDomNode === "function" && editor.getDomNode() === pane.wrappedJSObject)
        model = editor.getModel();
    }
  }
  for (const api of apis) {
    const editor = api?.getEditors?.().find(e => e.getDomNode() === pane?.wrappedJSObject);
    if (editor) return { model: editor.getModel(), api };
  }
  return { api: apis.find(api => api?.getModels), value, model };
}

export function hasProjectTree(doc) {
  return !!doc.querySelector?.(".file-pane .file[data-file-id]");
}

function explorerItems(doc) {
  return [...doc.querySelectorAll(".file-pane .file[data-file-id]")].filter(el =>
    el.getClientRects().length && el.querySelector(".file-name") &&
    !el.closest('[role="log"], [aria-hidden="true"]'));
}

function treeFile(item) {
  const name = item.querySelector(".file-name").textContent.trim();
  const matches = path => path && (path === name || path.endsWith("/" + name));
  const label = item.getAttribute("data-path") || item.getAttribute("title");
  if (isDependencyPath(label) || isDependencyPath(name)) return {};
  let path = projectPath(label);
  try {
    // CoderPad renders a base64 relative path as the row's file identifier.
    const decoded = item.ownerDocument.defaultView.atob(item.getAttribute("data-file-id"));
    if (matches(decoded)) return { path: projectPath(decoded) };
  } catch (_) { /* A non-path ID leaves only the rendered filename. */ }
  if (!matches(path)) path = projectPath(name);
  if (!path) return {};
  return { path };
}

function projectEntries(doc) {
  // Apply the cap after filtering so expanded dependencies cannot crowd out source rows.
  const entries = [];
  for (const item of explorerItems(doc)) {
    const { path } = treeFile(item);
    if (path) entries.push({ path });
    if (entries.length === 100) break;
  }
  return entries;
}

function mountedFile(doc, page, current) {
  const tabs = doc.querySelector(OPEN_FILES);
  const pane = tabs && filePane(tabs);
  if (!pane || !current) return null;
  try {
    const { model, value } = codeModel(pane, page);
    if (isDependencyPath(model?.uri?.path)) return null;
    if (model && (!model.uri?.path || model.uri.path.endsWith("/" + current.path.split("/").at(-1))))
      return sourceFile(current.path, model.getValue());
    if (current.text.trim() && typeof value === "string" &&
        value.replace(/\s/g, "").includes(current.text.replace(/\s/g, "")))
      return sourceFile(current.path, value);
  } catch (_) { /* Unsupported Monaco version. */ }
  return current;
}

export function projectFiles(doc, page, current, entries = projectEntries(doc)) {
  const tabs = doc.querySelector(OPEN_FILES);
  const pane = tabs && filePane(tabs);
  const paths = new Set(openFilePaths(doc).filter(projectPath));
  const files = new Map();
  const put = file => {
    if (!file || !projectPath(file.path)) return;
    if (!files.has(file.path) || file.complete) files.set(file.path, file);
  };
  put(current);
  for (const { path } of entries) {
    if (![...paths].some(p => p.endsWith("/" + path))) paths.add(path);
  }
  let model, api, value;
  try { ({ model, api, value } = codeModel(pane, page)); } catch (_) {}
  if (current?.text && typeof value === "string" &&
      value.replace(/\s/g, "").includes(current.text.replace(/\s/g, "")))
    put(sourceFile(current.path, value));
  const models = (api?.getModels?.() ?? []).filter(candidate => !isDependencyPath(candidate.uri?.path));
  const active = current?.path;
  if (model && active && !isDependencyPath(model.uri?.path) && (!model.uri?.path || model.uri.path.endsWith("/" + active.split("/").at(-1))))
    put(sourceFile(active, model.getValue()));
  for (const path of paths) {
    const matches = models.filter(m => m.uri?.path === path || m.uri?.path?.endsWith("/" + path));
    if (matches.length === 1) put(sourceFile(path, matches[0].getValue()));
  }
  return { files: [...files.values()], total: paths.size };
}

// A project pad mounts one editor at a time. Visit each source row in the
// normal preview tab only on an explicit project request. Never edit, save,
// focus a composer, access the clipboard or dispatch keyboard shortcuts.
export async function collectProject(doc, page, current, wait, stillRequested) {
  const href = doc.documentURI, question = questionLabel(doc);
  const entries = projectEntries(doc);
  const project = projectFiles(doc, page, current, entries);
  const files = new Map(project.files.map(file => [file.path, file]));
  // A tab may expose just a basename until it becomes active.
  for (const [path, file] of [...files]) {
    if (path.includes("/")) continue;
    const candidates = entries.filter(e => e.path === path || e.path.endsWith("/" + path));
    if (candidates.length !== 1 || candidates[0].path === path) continue;
    files.delete(path);
    files.set(candidates[0].path, { ...file, path: candidates[0].path });
  }
  project.total = new Set([...entries.map(e => e.path), ...files.keys()]).size;
  const targets = entries.filter(e => !files.get(e.path)?.complete &&
    entries.filter(other => other.path === e.path).length === 1);
  // A Markdown preview hides its editor. Switch the selected file to Edit
  // only long enough to read its model, then restore the original view.
  const viewButton = label => {
    const toolbar = doc.querySelector(OPEN_FILES)?.parentElement;
    const buttons = toolbar?.querySelectorAll('button[aria-pressed]') ?? [];
    return [...buttons].find(button => button.getClientRects().length &&
      (button.getAttribute("aria-label") || button.textContent).trim() === label);
  };
  const selectedPath = () => filePath(doc.querySelector(OPEN_FILES)?.querySelector('[role="tab"][aria-selected="true"]'));
  const original = selectedPath();
  const matches = (selected, path) => selected === path ||
    selected && path.endsWith("/" + selected) && entries.filter(e => e.path.endsWith("/" + selected)).length === 1;
  const rowFor = path => explorerItems(doc).find(item => treeFile(item).path === path);
  const preview = item => item?.querySelector(".file-name")?.click();
  const start = Date.now();
  let interrupted = false, last, checked = start;
  const same = () => !interrupted && doc.visibilityState === "visible" &&
    doc.documentURI === href && questionLabel(doc) === question;
  const stop = event => { if (event.isTrusted) interrupted = true; };
  const events = ["pointerdown", "keydown", "wheel", "touchstart"];
  for (const type of events) doc.addEventListener(type, stop, true);
  try {
    for (const { path } of targets) {
      if (!same() || Date.now() - start > 15500 || files.size >= 60) break;
      if (Date.now() - checked > 550) {
        if (!await stillRequested() || !same()) break;
        checked = Date.now();
      }
      const row = rowFor(path);
      if (!row) continue;
      if (!matches(selectedPath(), path)) {
        preview(row);
        last = path;
      }
      let sample, changedView = false;
      for (let n = 0; n < 14; n++) {
        await wait(n === 0 ? 100 : 55);
        if (!same()) break;
        if (!matches(selectedPath(), path)) continue;
        if (!changedView && /\.(mdx?|svg)$/i.test(path) &&
            viewButton("Preview")?.getAttribute("aria-pressed") === "true" && viewButton("Edit")) {
          viewButton("Edit").click();
          changedView = true;
          continue;
        }
        const active = readEditor(doc, page, "CoderPad");
        if (!active || !matches(active.path, path)) continue;
        const source = active.complete ? active : mountedFile(doc, page, active);
        if (!source || !source.text.trim()) continue;
        if (sample && sample.text === source.text && sample.complete === source.complete && (source.complete || n > 6)) {
          files.set(path, { ...source, path });
          break;
        }
        sample = source;
      }
      if (changedView && same() && matches(selectedPath(), path)) viewButton("Preview")?.click();
    }
  } finally {
    for (const type of events) doc.removeEventListener(type, stop, true);
    if (same() && last && original && matches(selectedPath(), last)) {
      const tab = [...(doc.querySelector(OPEN_FILES)?.querySelectorAll('[role="tab"]') ?? [])]
        .find(node => filePath(node) === original);
      if (tab) tab.click();
      else {
        const entry = entries.find(e => matches(original, e.path));
        if (entry) preview(rowFor(entry.path));
      }
    }
  }
  if (!same()) return null;
  return { ...project, files: [...files.values()] };
}

// Session identity deliberately excludes invitation tokens, fragments and
// presentation settings. Only a digest of the scope leaves the browser.
export function chatSource(href, question = "") {
  const location = platformAssistantLocation(href);
  if (!location) return null;
  const url = new URL(href);
  const path = url.pathname.replace(/\/+$/, "");
  const pair = path.match(/^\/pair\/([^/]+)(?:\/questions\/([^/]+))?/);
  const practice = path.match(/^\/challenges\/([^/]+)\/problem$/);
  const pad = location.site === "CoderPad";
  if (!pad && !pair && !practice) return null;
  if (pad && (!path || /^\/(login|signup|dashboard|settings|account|auth)(\/|$)/.test(path))) return null;
  const number = pair?.[2] || url.searchParams.get("questionId") || url.searchParams.get("question_id") ||
    url.searchParams.get("question") || url.searchParams.get("exerciseId");
  const label = String(question).replace(/\s+/g, " ").trim().slice(0, 100);
  const identity = pair ? "/pair/" + pair[1] : path;
  const title = label || practice?.[1].replace(/-/g, " ") ||
    (number ? "Question " + number.slice(0, 24) : path === "/sandbox" ? "Sandbox" : "Interview");
  return { site: location.site, title, scope: JSON.stringify([location.site, identity, number || (practice ? "" : label)]) };
}

export function questionLabel(doc) {
  const current = doc.querySelector?.('[aria-label^="Current question:" i], [aria-label^="Current exercise:" i]');
  if (current) return current.getAttribute("aria-label").replace(/^Current (question|exercise):\s*/i, "")
    .replace(/\.\s*Change (question|exercise)\.?$/i, "");
  const button = [...doc.querySelectorAll("button")].find(node => /^question\s*:/i.test(node.textContent?.trim()) && node.getClientRects().length);
  return button?.innerText.trim().replace(/^question\s*:\s*/i, "") || "";
}

// Some interview layouts unmount the document while showing a chat. Use
// only the question navigation and a uniquely identifiable return target.
export async function loadInterviewQuestion(doc, title, wait) {
  const href = doc.documentURI;
  if (!/^https:\/\/(?:www\.)?hackerrank\.com\/pair\/[^/]+\/questions\//.test(href) ||
      doc.visibilityState !== "visible" || !title) return "";
  const buttons = selector => [...doc.querySelectorAll(selector)].filter(el =>
    el.getClientRects().length && !el.disabled && !el.closest('[hidden],[inert],[aria-hidden="true"],form') &&
    (el.checkVisibility?.({visibilityProperty:true, opacityProperty:true}) ?? true));
  const label = node => (node.getAttribute("aria-label") || node.innerText || "").trim();
  const questions = buttons('[aria-label="Question documents" i] button').filter(el => /^question$/i.test(label(el)));
  const sessions = () => buttons('[aria-label="Sessions list" i] button');
  const choices = sessions();
  let selected = choices.length === 1 ? choices : choices.filter(el =>
    el.matches('[aria-current="true"],[aria-selected="true"],[aria-pressed="true"],[data-state="active"]'));
  // Some versions repeat the active session name in the pane header
  // without setting aria-current on the corresponding navigation item.
  if (!selected.length && choices.length > 1 && doc.body && doc.createTreeWalker) {
    const headings = new Set();
    const walker = doc.createTreeWalker(doc.body, 4); // SHOW_TEXT
    const names = new Set(choices.map(label));
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const value = text.nodeValue.trim();
      if (!names.has(value)) continue;
      const el = text.parentElement;
      if (!el || !el.getClientRects().length || el.closest(
        '[aria-label="Sessions list" i],button,[role="button"],[hidden],[inert],[aria-hidden="true"],textarea,[contenteditable],pre,code,.monaco-editor'
      )) continue;
      if (el.textContent.trim() === value) headings.add(value);
    }
    selected = choices.filter(el => headings.has(label(el)));
  }
  if (questions.length !== 1 || selected.length !== 1 ||
      !doc.querySelector('[aria-label="Message the agent" i], [placeholder="Message the agent" i]')) return "";
  const previous = label(selected[0]);
  if (!previous || choices.filter(el => label(el) === previous).length !== 1) return "";
  const same = () => doc.documentURI === href && questionLabel(doc) === title;
  let interrupted = false;
  const stop = event => { if (event.isTrusted) interrupted = true; };
  for (const type of ["pointerdown","keydown"]) doc.addEventListener(type, stop, true);
  try {
    questions[0].click();
    for (let i = 0; i < 10 && !interrupted && same(); i++) {
      await wait(60);
      if (!same() || interrupted) return "";
      const text = interviewQuestion(doc, title);
      if (text) return text;
    }
    return "";
  } finally {
    for (const type of ["pointerdown","keydown"]) doc.removeEventListener(type, stop, true);
    if (!interrupted && same()) {
      const matches = sessions().filter(el => label(el) === previous);
      if (matches.length === 1) matches[0].click();
    }
  }
}
