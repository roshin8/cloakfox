import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ideLocation, readEditor, readPlatformAssistant } from "../../additions/browser/components/cloakfox/actors/CloakfoxIdeMirrorSource.sys.mjs";

async function loadActor(name) {
  const location = new URL("../../additions/browser/components/cloakfox/actors/", import.meta.url);
  const source = (await readFile(new URL(`${name}.sys.mjs`, location), "utf8"))
    .replace("resource:///actors/CloakfoxIdeMirrorSource.sys.mjs", new URL("CloakfoxIdeMirrorSource.sys.mjs", location).href);
  return import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
}

function editorFixture(initialPath, initialText) {
  let path = initialPath;
  let text = initialText;
  const tab = { getAttribute: name => name === "aria-label" ? path : null };
  const pane = {
    getClientRects: () => [true], contains: () => true,
    querySelectorAll: () => text.split("\n").map(line => ({ textContent: line })),
  };
  return {
    document: { querySelectorAll: selector => {
      if (selector === ".monaco-editor") return [pane];
      if (selector === "button") return [{ getAttribute: () => null, textContent: "Python Project" }];
      return path ? [tab] : [];
    } },
    publicMonaco: { editor: { getEditors: () => [{ getDomNode: () => pane, getModel: () => ({ getValue: () => text }) }] } },
    update(nextPath, nextText) { path = nextPath; text = nextText; },
  };
}

test("scope is limited to the public CoderPad sandbox and HackerRank practice challenges", () => {
  assert.equal(ideLocation("https://app.coderpad.io/sandbox").site, "CoderPad");
  assert.equal(ideLocation("https://www.hackerrank.com/challenges/solve-me-first/problem").site, "HackerRank");
  assert.equal(ideLocation("https://app.coderpad.io/interview-id"), null);
  assert.equal(ideLocation("https://www.hackerrank.com/pair/interview-id"), null);
  assert.equal(ideLocation("https://example.com/sandbox"), null);
});

test("public editor value is complete and rendered lines are labeled excerpts", () => {
  const editor = editorFixture("src/main.py", "from echo import Echo\nEcho()");
  assert.deepEqual(readEditor(editor.document, { monaco: editor.publicMonaco }, "CoderPad"), {
    path: "src/main.py", text: "from echo import Echo\nEcho()", complete: true,
  });
  editor.update(null, "return left + right;");
  assert.deepEqual(readEditor(editor.document, {}, "HackerRank"), {
    path: "solution", text: "return left + right;", complete: false,
  });
});

test("the AI snapshot reads the shared panel and skips hidden or private replies", () => {
  const node = (attributes, innerText = "", visible = true) => ({
    innerText, textContent: innerText,
    getAttribute: name => attributes[name] ?? null,
    getClientRects: () => visible ? [true] : [],
    matches: selector => Boolean(attributes.role && selector.includes(`[role='${attributes.role}']`)),
    querySelectorAll: () => [],
    querySelector: () => null,
    contains: () => false,
  });
  const prompt = node({ "data-message-author-role": "user" }, "Plan a cache.");
  const answer = node({ "data-message-author-role": "assistant" }, "Start by defining expiration.");
  const hidden = node({ "data-message-author-role": "assistant" }, "Hidden reply", false);
  const log = node({ role: "log" });
  log.querySelectorAll = () => [prompt, answer, hidden];
  const shared = node({ role: "tabpanel", "aria-label": "Shared AI Assist" });
  shared.querySelector = selector => selector.startsWith("[role='log']") ? log : null;
  const privatePanel = node({ role: "tabpanel", "aria-label": "Private AI Assist" }, "Private reply");
  const task = node({ role: "region", "aria-label": "Problem statement" }, "Implement a cache with a TTL.");
  const document = {
    querySelectorAll: () => [shared, privatePanel, task],
    querySelector: () => null,
    getElementById: () => null,
  };
  assert.deepEqual(readPlatformAssistant(document), {
    messages: [
      { role: "user", text: "Plan a cache." },
      { role: "assistant", text: "Start by defining expiration." },
    ],
    task: "Implement a cache with a TTL.",
    transcript: "",
    busy: false,
  });
  document.querySelectorAll = () => [privatePanel, task];
  assert.equal(readPlatformAssistant(document), null);
});

test("the browser captures before Ask AI and returns refreshed multi-file context on request", async () => {
  globalThis.JSWindowActorChild = class {};
  const { CloakfoxIdeMirrorChild } = await loadActor("CloakfoxIdeMirrorChild");
  const actor = new CloakfoxIdeMirrorChild();
  const editor = editorFixture("src/main.py", "from echo import Echo");
  editor.document.documentURI = "https://app.coderpad.io/sandbox";
  editor.document.visibilityState = "visible";
  actor.document = editor.document;
  let interval;
  actor.contentWindow = {
    wrappedJSObject: { monaco: editor.publicMonaco },
    setInterval(callback) { interval = callback; return 1; },
    clearInterval() {},
  };
  const state = { token: "enabled", requestId: null };
  const snapshots = [];
  actor.sendQuery = async (name, data) => {
    if (name === "State") return state;
    snapshots.push(data);
    return true;
  };
  const tick = async () => { interval(); await new Promise(resolve => setImmediate(resolve)); };
  actor.handleEvent({ type: "pageshow" });
  await new Promise(resolve => setImmediate(resolve));
  await tick();
  editor.update("src/echo.py", "class Echo: pass");
  await tick();
  await tick();
  assert.equal(snapshots.length, 0);
  editor.update("src/echo.py", "class Echo: ... # unsaved change");
  state.requestId = "first-question";
  await tick();
  await tick();
  assert.deepEqual(snapshots.map(snapshot => snapshot.files.map(file => file.text)), [
    ["class Echo: ... # unsaved change", "from echo import Echo"],
  ]);
  actor.didDestroy();
});

test("the parent accepts the selected Firefox browser element through documentGlobal", async () => {
  const browserWindow = { gBrowser: {} };
  const browser = {
    documentGlobal: browserWindow,
    currentURI: { spec: "https://www.hackerrank.com/challenges/solve-me-first/problem" },
  };
  browserWindow.gBrowser.selectedBrowser = browser;
  const token = "12345678-1234-1234-1234-123456789abc";
  let sessionReads = 0;
  globalThis.JSWindowActorParent = class {};
  globalThis.Services = {
    appinfo: { OS: "Darwin" },
    dirsvc: { get: () => ({ path: "/test/home" }) },
    env: { get: () => "" },
    wm: { getMostRecentWindow: () => browserWindow },
  };
  globalThis.Ci = { nsIFile: {} };
  globalThis.PathUtils = { join: (...parts) => parts.join("/") };
  globalThis.IOUtils = {
    async readJSON(path) {
      if (!path.endsWith("/session.json")) throw new Error("No request");
      sessionReads++;
      return { token, expiresAt: Date.now() + 1000 };
    },
  };
  const { CloakfoxIdeMirrorParent } = await loadActor("CloakfoxIdeMirrorParent");
  const actor = new CloakfoxIdeMirrorParent();
  actor.browsingContext = { top: { embedderElement: browser } };

  assert.deepEqual(await actor.receiveMessage({ name: "State" }), { token, requestId: null });
  browserWindow.gBrowser.selectedBrowser = {};
  assert.deepEqual(await actor.receiveMessage({ name: "State" }), { inactive: true });
  assert.equal(sessionReads, 1);
});

test("HackerRank interview plans stay separate from the editor and composer", () => {
  const element = (innerText, parentElement = null) => ({
    innerText, parentElement, getClientRects: () => [1], closest: () => null,
    getAttribute: () => null, querySelector: () => null, querySelectorAll: () => [],
  });
  const pane = element("session title and unsent draft");
  const composer = element("unsent draft", pane);
  const card = element("Plan\nView Plan\nBuild\nExample API\nValidate the input.", pane);
  const heading = element("Example API", card);
  const buttons = [element("View Plan", card), element("Build", card)];
  card.contains = node => node.parentElement === card;
  card.querySelectorAll = selector => selector.includes("h2") ? [heading] : [];
  pane.querySelectorAll = selector => selector.startsWith("button") ? buttons : [];
  const doc = {
    documentURI: "https://www.hackerrank.com/pair/example/questions/1",
    querySelectorAll: selector => selector.includes("Message the agent") ? [composer] : [],
  };
  assert.deepEqual(readPlatformAssistant(doc).messages, [
    { role: "assistant", text: "Example API\nValidate the input." },
  ]);
  pane.querySelector = () => element("Right pane tabs");
  assert.equal(readPlatformAssistant(doc), null);
  pane.querySelector = () => null;
  composer.getClientRects = () => [];
  assert.equal(readPlatformAssistant(doc), null);
  composer.getClientRects = () => [1];
  doc.documentURI = "https://www.hackerrank.com/dashboard";
  assert.equal(readPlatformAssistant(doc), null);
});

test("chat source follows interview and question, ignoring invitation and display parameters", async () => {
  const { chatSource } = await import("../../additions/browser/components/cloakfox/actors/CloakfoxIdeMirrorSource.sys.mjs");
  const hr = "https://www.hackerrank.com/pair/one/questions/1";
  const first = chatSource(hr + "?b=secret", "Stock Trades API");
  assert.equal(first.title, "Stock Trades API");
  assert.ok(!JSON.stringify(first).includes("secret"));
  assert.equal(first.scope, chatSource(hr + "/?b=another#preview").scope);
  assert.notEqual(first.scope, chatSource(hr.replace("one", "two")).scope);
  assert.notEqual(first.scope, chatSource(hr.replace("/1", "/2")).scope);
  const pad = "https://app.coderpad.io/example";
  assert.notEqual(first.scope, chatSource(pad).scope);
  assert.notEqual(chatSource(pad + "?questionId=1").scope, chatSource(pad + "?questionId=2").scope);
  assert.equal(chatSource("https://www.hackerrank.com/dashboard"), null);
  assert.equal(chatSource("https://example.org/pair/one/questions/1"), null);
});

test("standalone interview document includes examples and rejects hidden or unrelated questions", async () => {
  const { interviewQuestion } = await import("../../additions/browser/components/cloakfox/actors/CloakfoxIdeMirrorSource.sys.mjs");
  const node = { innerText: "Stock trades\n" + "example ".repeat(1000) + "final response 405",
    getAttribute: () => "Question: Stock trades", closest: () => null,
    querySelector: () => null, getClientRects: () => [1] };
  const doc = {documentURI:"https://www.hackerrank.com/pair/example/questions/1", querySelectorAll: () => [node]};
  assert.equal(interviewQuestion(doc, "Stock trades"), node.innerText);
  assert.equal(interviewQuestion(doc, "Different task"), "");
  node.getClientRects = () => [];
  assert.equal(interviewQuestion(doc, "Stock trades"), "");
});

test("closed examples keep code and omit unrelated controls without toggling the disclosure", async () => {
  const { questionContent } = await import("../../additions/browser/components/cloakfox/actors/CloakfoxIdeMirrorSource.sys.mjs");
  const el = (localName, ...children) => ({
    localName, nodeType: 1, matches: selector => selector.split(",").includes(localName),
    childNodes: children.map(child => typeof child === "string" ? {nodeType:3, nodeValue:child} : child),
  });
  const details = el("details", el("summary", "Examples"), el("pre", '{\n  "id": 1\n}'), el("p", "Last example 405"), el("button", "Copy"), el("script", "private"));
  const text = questionContent(el("section",el("h1","Task"),details));
  assert.match(text, /Task[\s\S]+Examples[\s\S]+  "id": 1[\s\S]+Last example 405/);
  assert.doesNotMatch(text, /Copy|private/);
  assert.equal(details.open, undefined);
});

test("lazy question navigation restores the selected chat and skips ambiguous sessions", async () => {
  const { loadInterviewQuestion } = await import("../../additions/browser/components/cloakfox/actors/CloakfoxIdeMirrorSource.sys.mjs");
  let active = "Plan", count = 0;
  const button = innerText => ({innerText, getAttribute: () => null, getClientRects: () => [1],
    closest: () => null, matches: () => false, click() { count++; active = innerText; }});
  const sessions = [button("Plan")];
  const doc = {
    documentURI: "https://www.hackerrank.com/pair/example/questions/1", visibilityState:"visible",
    addEventListener(){}, removeEventListener(){},
    querySelector: () => ({getAttribute: () => "Current question: Stocks. Change question"}),
    querySelectorAll: selector => {
      if (selector.includes("Question documents")) return [button("Question")];
      if (selector.includes("Sessions list")) return sessions;
      if (active !== "Question") return [];
      return [{...button("Stocks requirements"), getAttribute: () => "Question: Stocks", querySelector: () => null}];
    },
  };
  assert.equal(await loadInterviewQuestion(doc,"Stocks",async()=>{}), "Stocks requirements");
  assert.equal(active, "Plan");
  sessions.push(button("Other"));
  assert.equal(await loadInterviewQuestion(doc,"Stocks",async()=>{}), "");
  assert.equal(count, 2);
  doc.body = {};
  doc.createTreeWalker = () => {
    const heading = {nodeValue:"Plan", parentElement:{...button("Plan"), textContent:"Plan"}};
    const nodes = [heading];
    return {nextNode: () => nodes.shift()};
  };
  assert.equal(await loadInterviewQuestion(doc,"Stocks",async()=>{}), "Stocks requirements");
  assert.equal(active, "Plan");
  assert.equal(count, 4);
});

test("latest plain reply supersedes an older plan without mixing the composer or copying text", () => {
  const element = (innerText, parentElement = null) => ({
    innerText, parentElement, getClientRects: () => [1], closest: () => null,
    getAttribute: () => null, querySelector: () => null, querySelectorAll: () => [],
    contains(child) { return child.parentElement === this; },
  });
  const pane = element("old task and draft");
  const composer = element("unsent draft", pane);
  const card = element("POST must return HTTP 201.", pane);
  const footer = element("7s\n·", card);
  const copy = element("Copy response", footer);
  const plan = element("View Plan", pane);
  pane.querySelectorAll = selector => selector.startsWith("button") ? [plan, copy] : [];
  const doc = {
    documentURI: "https://www.hackerrank.com/pair/example/questions/1",
    querySelectorAll: selector => selector.includes("Message the agent") ? [composer] : [],
  };
  assert.deepEqual(readPlatformAssistant(doc).messages, [{role:"assistant",text:"POST must return HTTP 201."}]);
  copy.parentElement = pane;
  assert.equal(readPlatformAssistant(doc), null);
});

test("a project pad pairs the Open files tab with its own editor, excluding the AI composer", () => {
  const tab = { getAttribute: () => null, textContent: "App.tsxClose App.tsx" };
  const code = { getClientRects: () => [true], contains: () => false, querySelectorAll: () => [{ textContent: "const count = 0;" }] };
  const container = { querySelector: () => null, querySelectorAll: () => [code] };
  const tabs = { ownerDocument: {}, parentElement: container, querySelectorAll: () => [tab] };
  const doc = { querySelector: () => tabs, querySelectorAll: () => { throw new Error("avoid unrelated panels"); } };
  assert.deepEqual(readEditor(doc, {}, "CoderPad"), {
    path: "App.tsx", text: "const count = 0;", complete: false,
  });
  tab.textContent = "Header.tsx Close Header.tsx";
  assert.equal(readEditor(doc, {}, "CoderPad").path, "Header.tsx");
  tab.textContent = "credentials.json Close credentials.json";
  assert.equal(readEditor(doc, {}, "CoderPad"), null);
  tab.textContent = "App.tsx";
  const wrapper = { ...code, contains: child => child === code };
  container.querySelectorAll = () => [wrapper, code];
  const monaco = { editor: { getEditors: () => [{ getDomNode: () => code, getModel: () => ({ getValue: () => "full buffer" }) }] } };
  assert.deepEqual(readEditor(doc, { monaco }, "CoderPad"), { path: "App.tsx", text: "full buffer", complete: true });
  container.querySelectorAll = () => [code, { ...code }];
  assert.equal(readEditor(doc, {}, "CoderPad"), null);
  container.querySelectorAll = () => [code];
  container.querySelector = () => ({});
  assert.equal(readEditor(doc, {}, "CoderPad"), null);
});

test("project review collects unique source rows and restores the selected file without typing", async () => {
  const { collectProject } = await import("../../additions/browser/components/cloakfox/actors/CloakfoxIdeMirrorSource.sys.mjs");
  let selected = "src/App.tsx";
  const opened = [];
  const items = [
    ...Array.from({ length: 105 }, (_, i) => "app/node_modules/pkg/lib" + i + ".js"),
    "package-lock.json", "client/package-lock.json", "src/App.tsx", "src/components/Item.tsx",
    "package.json", ".env", "secrets/db.json",
  ].map(path => ({
    getClientRects: () => [1], closest: () => null,
    ownerDocument: { defaultView: { atob } },
    getAttribute: k => k === "data-file-id" ? btoa(path) : null,
    querySelector: () => ({ textContent: path.split("/").at(-1), click() { opened.push(path); selected = path; } }),
  }));
  const tab = { getAttribute: key => key === "aria-label" ? selected : null };
  const pane = { getClientRects: () => [1], querySelectorAll: () => [] };
  const tabs = { ownerDocument: {}, parentElement: { querySelector: () => null, querySelectorAll: () => [pane] },
    querySelector: () => tab, querySelectorAll: () => [tab] };
  const events = {};
  const doc = { visibilityState: "visible", documentURI: "https://app.coderpad.io/example",
    addEventListener: (type, fn) => { events[type] = fn; }, removeEventListener: type => { delete events[type]; },
    querySelector: key => key.includes("Open files") ? tabs : null,
    querySelectorAll: key => key.includes("data-file-id") ? items : [] };
  const page = { monaco: { editor: { getEditors: () => [{ getDomNode: () => pane,
    getModel: () => ({ getValue: () => selected + " source" }) }] } } };
  const current = readEditor(doc, page, "CoderPad");
  const result = await collectProject(doc, page, current, async () => {}, async () => true);
  assert.equal(result.total, 3);
  assert.deepEqual(result.files.map(f => f.text), ["src/App.tsx source", "src/components/Item.tsx source", "package.json source"]);
  assert.deepEqual(opened, ["src/components/Item.tsx", "package.json", "src/App.tsx"]);
  assert.deepEqual(events, {});
  assert.equal(await collectProject(doc, page, current, async () => events.keydown({ isTrusted: true }), async () => true), null);
  assert.equal(selected, "src/components/Item.tsx");
});

test("CoderPad ignores dependency buffers even when selected by the user", () => {
  for (const name of ["package-lock.json", "apps/web/package-lock.json", "node_modules/p/index.js", "src/node_modules/b/package.json"]) {
    const editor = editorFixture(name, "dependency");
    assert.equal(readEditor(editor.document, { monaco: editor.publicMonaco }, "CoderPad"), null);
  }
  const editor = editorFixture("src/package.json", "manifest");
  assert.equal(readEditor(editor.document, { monaco: editor.publicMonaco }, "CoderPad").text, "manifest");
});
