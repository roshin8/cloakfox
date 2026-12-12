import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ideLocation, readEditor } from "../../additions/browser/components/cloakfox/actors/CloakfoxIdeMirrorSource.sys.mjs";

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

test("the browser captures before Ask AI and returns refreshed multi-file context on request", async () => {
  globalThis.JSWindowActorChild = class {};
  const location = new URL("../../additions/browser/components/cloakfox/actors/", import.meta.url);
  const source = (await readFile(new URL("CloakfoxIdeMirrorChild.sys.mjs", location), "utf8"))
    .replace("resource:///actors/CloakfoxIdeMirrorSource.sys.mjs", new URL("CloakfoxIdeMirrorSource.sys.mjs", location).href);
  const { CloakfoxIdeMirrorChild } = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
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
