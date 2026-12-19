import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import vm from "node:vm";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const runNative = promisify(execFile);

// Execute the shipping module against real temporary files. Only platform
// helpers (plist/signing/Finder) are replaced; cache and replacement logic run.
async function harness(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "appearance-cache-")));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const source = path.join(root, "Cloakfox.app"), profile = path.join(root, "profile"), local = path.join(root, "cache");
  const put = async (name, value) => {
    const target = path.join(source, name);
    await fs.mkdir(path.dirname(target), { recursive: true }); await fs.writeFile(target, value);
  };
  await fs.mkdir(profile); await fs.mkdir(local);
  await put("Contents/Info.plist", JSON.stringify({ CFBundleName: "Cloakfox", CFBundleExecutable: "cloakfox", CFBundleIdentifier: "org.mozilla.cloakfox" }));
  await put("Contents/MacOS/cloakfox", "binary");
  await put("Contents/Resources/browser/appearance/firefox.icns", "icon");
  await put("Contents/Resources/payload", "original");
  const prefs = new Map([["cloakfox.appearance.name_mode", "firefox"]]);
  let profileName = "Interview";
  const permissions = {
    PERMISSION_STATE_AUTHORIZED: 3, PERMISSION_STATE_DENIED: 2, state: 2,
    getScreenCapturePermissionState(state) { state.value = this.state; },
  };
  let active = source, copies = 0, failSign = false, failInstall = false, revealed;
  const guides = [], settings = [], errors = [], loaded = [];
  const observers = new Map();
  const digest = async name => crypto.createHash("sha256").update(await fs.readFile(name)).digest("hex");
  const sealPath = app => path.join(app, "Contents/_CodeSignature/CodeResources");
  async function manifest(app) {
    const values = [];
    const walk = async dir => {
      for (const name of (await fs.readdir(dir)).sort()) {
        const p = path.join(dir, name);
        if (p === sealPath(app)) continue;
        if ((await fs.stat(p)).isDirectory()) await walk(p);
        else values.push([path.relative(app, p), await digest(p)]);
      }
    };
    await walk(app); return JSON.stringify(values);
  }
  const sign = async app => {
    await fs.mkdir(path.dirname(sealPath(app)), { recursive: true });
    await fs.writeFile(sealPath(app), await manifest(app));
  };
  await sign(source);
  const IOUtils = {
    exists: async p => !!(await fs.stat(p).catch(() => null)),
    readJSON: async p => JSON.parse(await fs.readFile(p, "utf8")),
    writeJSON: (p, v) => fs.writeFile(p, JSON.stringify(v)),
    readUTF8: p => fs.readFile(p, "utf8"), writeUTF8: (p, v) => fs.writeFile(p, v),
    computeHexDigest: digest,
    stat: async p => ({ type: (await fs.stat(p)).isDirectory() ? "directory" : "regular" }),
    getChildren: async p => (await fs.readdir(p)).map(n => path.join(p, n)),
    makeDirectory: (p, options = {}) => fs.mkdir(p, { recursive: !!options.ignoreExisting }),
    copy: (a, b) => fs.copyFile(a, b),
    remove: (p, options = {}) => fs.rm(p, { recursive: !!options.recursive, force: !!options.ignoreAbsent }),
    move: async (a, b, options = {}) => {
      if (failInstall && a.endsWith(".app") && b.endsWith("/Firefox.app")) {
        failInstall = false; throw new Error("installation failed");
      }
      if (options.noOverwrite && await IOUtils.exists(b)) throw new Error("destination exists");
      await fs.rename(a, b);
    },
  };
  const context = vm.createContext({
    IOUtils, AppConstants: { platform: "macosx" }, TextEncoder, TextDecoder,
    PathUtils: { join: path.join, parent: path.dirname, filename: path.basename, isAbsolute: path.isAbsolute,
      profileDir: profile, localProfileDir: local },
    Services: {
      obs: {
        addObserver(fn, name) { observers.set(name, fn); },
        removeObserver(fn, name) { assert.equal(observers.get(name), fn); observers.delete(name); },
      },
      dirsvc: { get: () => ({ parent: { parent: { parent: { path: active } } } }) },
      uuid: { generateUUID: () => crypto.randomUUID() }, appinfo: { version: "146.0.1" },
      prefs: { getStringPref: (name, fallback) => prefs.get(name) ?? fallback,
        getBoolPref: (name, fallback) => prefs.get(name) ?? fallback },
    },
    Cu: {reportError(error) { errors.push(error); }},
    ChromeUtils: { importESModule: uri => uri.endsWith("/ctypes.sys.mjs")
      ? { ctypes: { default_abi: 1, int32_t: 2, void_t: 3, open(library) {
        loaded.push(library);
        if (permissions.unavailable) throw new Error("Missing library");
        return { declare(symbol, abi, result, param) {
          assert.deepEqual([symbol, abi, result, param], ["CloakfoxShowScreenRecordingGuide", 1, 2, undefined]);
          return (...args) => { assert.equal(args.length, 0); guides.push({library}); return 1; };
        } };
      } } }
      : ({ SelectableProfileService: {
      init: async () => {}, get currentProfile() { return { name: profileName }; },
    } }) },
    Ci: { nsIFile: {}, nsICryptoHash: {} },
    Cc: {
      "@mozilla.org/ospermissionrequest;1": { getService: () => permissions },
      "@mozilla.org/file/local;1": { createInstance: () => ({ initWithPath(p) { this.path = p; }, exists() { return fsSync.existsSync(this.path); }, isSymlink() { return fsSync.lstatSync(this.path).isSymbolicLink(); }, reveal() { revealed = this.path; } }) },
      "@mozilla.org/security/hash;1": { createInstance: () => ({
        SHA256: 1, init() { this.hash = crypto.createHash("sha256"); },
        update(bytes) { this.hash.update(bytes); }, finish() { return this.hash.digest("base64"); },
      }) },
    },
    platformRun: async (command, args, input) => {
      if (command === "/usr/bin/open") {
        settings.push(...args);
        return "";
      }
      if (command === "/usr/bin/plutil") {
        if (input !== undefined) { await fs.writeFile(args[3], input); return ""; }
        return fs.readFile(args.at(-1), "utf8");
      }
      if (command === "/bin/cp") { copies++; await fs.cp(args.at(-2), args.at(-1), { recursive: true }); }
      else if (command === "/usr/bin/codesign") {
        const app = args.at(-1);
        if (args.includes("--sign")) {
          if (failSign) throw new Error("signing failed");
          await sign(app);
        } else if (await fs.readFile(sealPath(app), "utf8") !== await manifest(app)) throw new Error("invalid signature");
      } else if (command === "/bin/chmod") {
        await runNative(command, args);
      } else {
        assert.equal(command, "/usr/bin/xattr");
        if (process.platform === "darwin") await runNative(command, args);
      }
      return "";
    },
  });
  const code = await fs.readFile(new URL("../../additions/browser/components/cloakfox/CloakfoxAppearance.sys.mjs", import.meta.url), "utf8");
  vm.runInContext(code.replace(/^import .*;\n/gm, "").replace(/^export /gm, "") +
    "\nrun = platformRun; globalThis.api = {prepareAppearance, getAppearance, revealAppearance, openScreenRecordingSettings, initCloakfoxAppearance, brandText};", context);
  return { api: context.api, source, profile, local, put, signSource: () => sign(source),
    prefs, guides, settings, errors, permissions, loaded, observers, setProfileName(value) { profileName = value; },
    setActive(value) { active = value; }, setLocal(value) { context.PathUtils.localProfileDir = value; }, setFailSign(value) { failSign = value; },
    failInstall() { failInstall = true; }, get copies() { return copies; }, get revealed() { return revealed; } };
}

test("session restore leaves the native Settings helper unloaded", async t => {
  const h = await harness(t);
  h.api.initCloakfoxAppearance();
  await h.observers.get("sessionstore-windows-restored")();
  assert.equal(h.observers.size, 0);
  assert.deepEqual([h.errors, h.settings, h.guides, h.loaded], [[], [], [], []]);
});

test("the branding shortcut can start a fresh visit regardless of permission state", async t => {
  const h = await harness(t);
  const library = path.join(h.source, "Contents/Resources/browser/permission-flow/libCloakfoxPermissionFlow.dylib");
  for (const state of [h.permissions.PERMISSION_STATE_AUTHORIZED, 0, h.permissions.PERMISSION_STATE_DENIED]) {
    h.permissions.state = state;
    await h.api.openScreenRecordingSettings();
  }
  assert.deepEqual(h.loaded, [library]);
  assert.deepEqual(h.guides, [{library}, {library}, {library}]);
  assert.deepEqual([h.errors, h.settings], [[], []]);
  assert.equal(h.revealed, undefined);
});

test("a pending profile rename does not change which installed native guide is loaded", async t => {
  const h = await harness(t);
  const target = await h.api.prepareAppearance(true);
  h.setActive(target.app);
  h.prefs.set("cloakfox.appearance.name_mode", "profile");
  await h.api.openScreenRecordingSettings();
  assert.equal(h.guides[0].library, path.join(target.app,
    "Contents/Resources/browser/permission-flow/libCloakfoxPermissionFlow.dylib"));
  assert.equal(h.revealed, undefined);
});

test("missing native guide falls back to the running app and the Screen Recording pane", async t => {
  const h = await harness(t);
  h.prefs.set("cloakfox.appearance.name_mode", "profile");
  const target = await h.api.prepareAppearance(true);
  h.setActive(target.app);
  h.permissions.unavailable = true;
  await h.api.openScreenRecordingSettings();
  assert.equal(h.errors.length, 1);
  assert.equal(h.revealed, target.app);
  assert.deepEqual(h.settings, ["x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"]);
});

test("unchanged source reuses one signed app and its owning profile", async t => {
  const h = await harness(t);
  const [a, b] = await Promise.all([h.api.prepareAppearance(true), h.api.prepareAppearance(true)]);
  assert.deepEqual(a, b); assert.equal(h.copies, 1);
  const seal = path.join(a.app, "Contents/_CodeSignature/CodeResources");
  const before = await fs.stat(seal);
  assert.deepEqual(await h.api.prepareAppearance(true), a);
  assert.equal((await fs.stat(seal)).mtimeMs, before.mtimeMs); assert.equal(h.copies, 1);
  assert.equal(a.app, path.join(h.local, "cloakfox-appearance/Firefox.app"));
  assert.equal(await fs.readFile(path.join(a.app, "Contents/Resources/cloakfox-profile.ini"), "utf8"),
    `[CloakfoxProfile]\nRoot=${h.profile}\nLocal=${h.local}\n`);
  h.setActive(a.app); await h.api.revealAppearance(); assert.equal(h.revealed, a.app);
});

test("read-only bundled notices do not block appearance cleanup or alter the source", async t => {
  const h = await harness(t);
  const notice = "Contents/Resources/canonical-gpu/notices/buildtools/reclient/LICENSE";
  await h.put(notice, "bundled license");
  await fs.chmod(path.join(h.source, notice), 0o444);
  await h.signSource();
  const target = await h.api.prepareAppearance(true);
  assert.equal(await fs.readFile(path.join(target.app, notice), "utf8"), "bundled license");
  assert.ok((await fs.stat(path.join(target.app, notice))).mode & 0o200);
  assert.equal((await fs.stat(path.join(h.source, notice))).mode & 0o777, 0o444);
});

test("profile naming uses the current profile and the actual app filename", async t => {
  const h = await harness(t);
  h.prefs.delete("cloakfox.appearance.name_mode");
  h.setProfileName("Work & Research");
  const target = await h.api.prepareAppearance(true);
  assert.equal(path.basename(target.app), "Work & Research.app");
  const info = JSON.parse(await fs.readFile(path.join(target.app, "Contents/Info.plist"), "utf8"));
  assert.equal(info.CFBundleName, "Work & Research");
  assert.equal(info.CFBundleDisplayName, "Work & Research");
  h.setActive(target.app);
  assert.equal((await h.api.getAppearance()).name, "Work & Research");
});

test("a custom desktop name builds a new copy without rewriting the running app", async t => {
  const h = await harness(t);
  const original = await h.api.prepareAppearance(true);
  const seal = await fs.readFile(path.join(original.app, "Contents/_CodeSignature/CodeResources"), "utf8");
  h.setActive(original.app);
  h.prefs.set("cloakfox.appearance.name_mode", "custom");
  h.prefs.set("cloakfox.appearance.custom_name", "My Browser");
  const target = await h.api.prepareAppearance(true);
  assert.equal(path.basename(target.app), "My Browser.app");
  assert.equal(await fs.readFile(path.join(original.app, "Contents/_CodeSignature/CodeResources"), "utf8"), seal);
  assert.equal(JSON.parse(await fs.readFile(path.join(target.app, "Contents/Info.plist"), "utf8")).CFBundleDisplayName, "My Browser");
});

test("invalid custom desktop names cannot escape the private cache", async t => {
  const h = await harness(t);
  h.prefs.set("cloakfox.appearance.name_mode", "custom");
  for (const value of ["", "   ", "../Firefox", "A/B", "A:B", "A\\B", "A\nB", ".", "..", "a".repeat(65), "😀".repeat(64)]) {
    h.prefs.set("cloakfox.appearance.custom_name", value);
    await assert.rejects(h.api.prepareAppearance(true), /name/i);
  }
  assert.equal(h.copies, 0);
});

test("case-only name changes cannot replace the running app on macOS", async t => {
  const h = await harness(t);
  const target = await h.api.prepareAppearance(true);
  const plist = path.join(target.app, "Contents/Info.plist");
  const before = await fs.readFile(plist, "utf8");
  h.setActive(target.app);
  h.prefs.set("cloakfox.appearance.name_mode", "custom");
  h.prefs.set("cloakfox.appearance.custom_name", "firefox");
  await assert.rejects(h.api.prepareAppearance(true), /Restart in Cloakfox/);
  assert.equal(await fs.readFile(plist, "utf8"), before);
  assert.equal(h.copies, 1);
});

test("sealed and loose payload updates rebuild at the same path", async t => {
  const h = await harness(t), a = await h.api.prepareAppearance(true);
  await h.put("Contents/Resources/payload", "updated signed app"); await h.signSource();
  assert.deepEqual(await h.api.prepareAppearance(true), a); assert.equal(h.copies, 2);
  await h.put("Contents/Resources/payload", "loose development edit");
  assert.deepEqual(await h.api.prepareAppearance(true), a); assert.equal(h.copies, 3);
  assert.equal(await fs.readFile(path.join(a.app, "Contents/Resources/payload"), "utf8"), "loose development edit");
  await h.api.prepareAppearance(true); assert.equal(h.copies, 3);
});

test("failed signing and failed installation retain the working copy", async t => {
  const h = await harness(t), a = await h.api.prepareAppearance(true);
  const marker = path.join(a.app, "Contents/Resources/cloakfox-appearance.json");
  const before = await fs.readFile(marker, "utf8");
  await h.put("Contents/Resources/payload", "update"); await h.signSource();
  h.setFailSign(true); await assert.rejects(h.api.prepareAppearance(true), /signing failed/);
  h.setFailSign(false); h.failInstall(); await assert.rejects(h.api.prepareAppearance(true), /installation failed/);
  assert.equal(await fs.readFile(marker, "utf8"), before);
  assert.deepEqual(await fs.readdir(path.dirname(a.app)), ["Firefox.app"]);
  await h.api.prepareAppearance(true);
  assert.equal(await fs.readFile(path.join(a.app, "Contents/Resources/payload"), "utf8"), "update");
});

test("an active app cannot be replaced; a damaged inactive copy is rebuilt", async t => {
  const h = await harness(t), a = await h.api.prepareAppearance(true);
  await fs.writeFile(path.join(a.app, "Contents/Resources/payload"), "damage");
  h.setActive(a.app); await assert.rejects(h.api.prepareAppearance(true), /Restart in Cloakfox appearance/);
  assert.equal(h.copies, 1);
  h.setActive(h.source); await h.api.prepareAppearance(true); assert.equal(h.copies, 2);
  assert.equal(await fs.readFile(path.join(a.app, "Contents/Resources/payload"), "utf8"), "original");
});


test("Firefox appearance replaces the current SVG popup badge without losing controls", async t => {
  const {api} = await harness(t);
  const popup = await fs.readFile(new URL("../../additions/browser/extensions/cloakfox-shield/popup/popup.html", import.meta.url), "utf8");
  const branded = api.brandText("browser/features/builtin-addons/cloakfox-shield/popup/popup.html", popup);
  assert.match(branded, /<img class="brand-mark" src="\.\.\/icons\/icon-48\.png" alt="">/);
  assert.doesNotMatch(branded, /<span class="brand-mark"/);
  assert.match(branded, /id="cfx-open-settings"/);
  assert.match(branded, /id="cfx-popup-regen"/);
  assert.match(branded, /<span class="brand-name">Firefox<\/span>/);
});


test("appearance refuses a cache directory redirected to installed applications", async t => {
  const h = await harness(t);
  const apps = path.join(path.dirname(h.local), "Applications");
  await fs.mkdir(apps);
  const stock = path.join(apps, "Firefox.app");
  await fs.mkdir(stock); await fs.writeFile(path.join(stock, "stock"), "Mozilla original");
  await fs.symlink(apps, path.join(h.local, "cloakfox-appearance"));
  await assert.rejects(h.api.prepareAppearance(true), /symbolic link/);
  assert.equal(h.copies, 0);
  assert.equal(await fs.readFile(path.join(stock, "stock"), "utf8"), "Mozilla original");
});

test("appearance refuses an existing app without its ownership receipt", async t => {
  const h = await harness(t);
  const target = path.join(h.local, "cloakfox-appearance", "Firefox.app");
  await fs.mkdir(target, {recursive:true});
  await fs.writeFile(path.join(target, "foreign"), "keep me");
  await assert.rejects(h.api.prepareAppearance(true), /unowned appearance/);
  assert.equal(h.copies, 0);
  assert.equal(await fs.readFile(path.join(target, "foreign"), "utf8"), "keep me");
});

test("a display name alone cannot authorize a Mozilla bundle as the source", async t => {
  const h = await harness(t);
  await h.put("Contents/Info.plist", JSON.stringify({CFBundleName:"Cloakfox", CFBundleIdentifier:"org.mozilla.firefox", CFBundleExecutable:"firefox"}));
  await assert.rejects(h.api.prepareAppearance(true), /source must be a Cloakfox/);
  assert.equal(h.copies, 0);
});


test("Applications exclusion follows case-insensitive macOS spelling", async t => {
  const h = await harness(t);
  const apps = path.join(path.dirname(h.local), "applications");
  await fs.mkdir(apps); h.setLocal(apps);
  await assert.rejects(h.api.prepareAppearance(true), /private profile cache/);
  assert.equal(h.copies, 0);
});
