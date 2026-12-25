// SPDX-License-Identifier: MPL-2.0
import { Client, endpoint } from "./CloakfoxSyncClient.sys.mjs";
import { CompactEncrypt, compactDecrypt } from "./SyncJOSE.sys.mjs";
import { check, digest, pack, unpack } from "./CloakfoxSyncCrypto.sys.mjs";
import { Sqlite } from "resource://gre/modules/Sqlite.sys.mjs";
import { OSKeyStore } from "resource://gre/modules/OSKeyStore.sys.mjs";
import { setTimeout, clearTimeout } from "resource://gre/modules/Timer.sys.mjs";
import { ContextualIdentityService as cis } from "moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs";
import * as workflows from "./CloakfoxContainerWorkflows.sys.mjs";
import { getRegion, setRegion, validateRegion } from "./CloakfoxRegions.sys.mjs";
import { validateStartPages } from "./CloakfoxTemplates.sys.mjs";

const filename = "cloakfox-sync.sqlite";
const pref = (id) => "cloakfox.container." + id + ".start_pages";
let wrapped,
  localKey,
  client,
  timer,
  started = false,
  queue = Promise.resolve(),
  delay = 0;
let message = "",
  lastSaved = "";
const same = (one, two) => JSON.stringify(one) === JSON.stringify(two);

async function storage(fn) {
  const db = await Sqlite.openConnection({ path: filename });
  try {
    await db.execute("PRAGMA secure_delete=ON");
    await db.execute("CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, body TEXT)");
    return await fn(db);
  } finally {
    await db.close();
  }
}

async function prepare() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  wrapped = await OSKeyStore.encrypt(
    pack({ bytes: Array.from(bytes), path: await digest(PathUtils.profileDir) }),
  );
  localKey = bytes;
}

async function save(state) {
  if (!wrapped) await prepare();
  const serialized = JSON.stringify(state);
  if (serialized === lastSaved) return;
  const ciphertext = await new CompactEncrypt(new TextEncoder().encode(serialized))
    .setProtectedHeader({ alg: "dir", enc: "A256GCM", typ: "cloakfox-sync-local-v1" })
    .encrypt(localKey);
  const body = JSON.stringify({ wrapped, ciphertext });
  await storage((db) => db.execute("INSERT OR REPLACE INTO settings VALUES(1,:body)", { body }));
  lastSaved = serialized;
}

async function load() {
  if (client) return;
  let state = {};
  if (await IOUtils.exists(PathUtils.join(PathUtils.profileDir, filename))) {
    const rows = await storage((db) => db.execute("SELECT body FROM settings WHERE id=1"));
    if (rows.length) {
      const stored = JSON.parse(rows[0].getResultByName("body"));
      const secret = unpack(await OSKeyStore.decrypt(stored.wrapped, "cloakfox-sync"));
      check(secret.path === (await digest(PathUtils.profileDir)), "This profile copy must pair again.");
      wrapped = stored.wrapped;
      localKey = new Uint8Array(secret.bytes);
      const result = await compactDecrypt(stored.ciphertext, localKey, {
        keyManagementAlgorithms: ["dir"],
        contentEncryptionAlgorithms: ["A256GCM"],
      });
      check(result.protectedHeader.typ === "cloakfox-sync-local-v1");
      lastSaved = new TextDecoder().decode(result.plaintext);
      state = JSON.parse(lastSaved);
    }
  }
  client = new Client(state, io);
}

function available() {
  const temp = new Set(workflows.getTemporaryContainers());
  return cis
    .getPublicIdentities()
    .filter((c) => c.userContextId > 0 && !temp.has(c.userContextId))
    .map((c) => ({
      id: c.userContextId,
      name: c.name || cis.getUserContextLabel(c.userContextId),
      icon: c.icon,
      color: c.color,
    }));
}

function validate(r) {
  check(cis.containerColors.includes(r.color) && cis.containerIcons.includes(r.icon));
  if (r.region != null) {
    check(Object.keys(r.region).every((k) => ["locale", "languages", "timezone"].includes(k)));
    validateRegion(r.region);
  }
  if ("pages" in r) check(same(r.pages, validateStartPages(r.pages)));
  if ("rules" in r) {
    check(
      Array.isArray(r.rules) &&
        r.rules.length <= 500 &&
        r.rules.every((host) => host === workflows.normalizeRuleHost(host)),
    );
  }
}

function read(id, categories) {
  const identity = available().find((c) => c.id === id);
  if (!identity) return null;
  const { name, color, icon } = identity;
  const r = { name, color, icon };
  if (categories.includes("region")) {
    const region = getRegion(id);
    r.region = region
      ? { locale: region.locale, languages: region.languages, timezone: region.timezone }
      : null;
  }
  if (categories.includes("pages"))
    r.pages = validateStartPages(JSON.parse(Services.prefs.getStringPref(pref(id), "[]")));
  if (categories.includes("rules"))
    r.rules = workflows
      .getSiteRules()
      .filter((x) => x.userContextId === id)
      .map((x) => x.site)
      .sort();
  validate(r);
  return r;
}

function apply(id, old, r) {
  validate(r);
  if (!same(old.rules, r.rules)) {
    check(workflows.isSiteRoutingEnabled(), "Enable site routing first or keep local rules.");
    const existing = workflows.getSiteRules();
    check(
      !existing.some((x) => x.userContextId !== id && r.rules.includes(x.site)),
      "A site already belongs to another container.",
    );
  }
  if (!same(old.region, r.region)) {
    const geo = getRegion(id)?.geolocation;
    check(!geo || r.region, "A local location is set. Review Region before removing it.");
    setRegion(id, r.region ? { ...r.region, geolocation: geo ?? null } : null);
  }
  if (!same(old.pages, r.pages)) Services.prefs.setStringPref(pref(id), JSON.stringify(r.pages));
  if (["name", "color", "icon"].some((k) => old[k] !== r[k]))
    check(cis.update(id, r.name, r.icon, r.color));
  if (!same(old.rules, r.rules)) {
    for (const host of r.rules) if (!old.rules.includes(host)) workflows.setSiteRule(host, id);
    for (const host of old.rules) if (!r.rules.includes(host)) workflows.removeSiteRule(host);
  }
  Services.prefs.savePrefFile(null);
}

async function send(payload) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    check(response.ok, "Relay rejected this request. Check the invitation or device.");
    const length = Number(response.headers.get("Content-Length"));
    check(
      length > 0 && length <= 1048576 && !response.headers.has("Content-Encoding"),
      "Invalid relay response",
    );
    const result = await response.json();
    if (result.error)
      throw new Error("Sync unavailable. Check membership, approval or concurrent changes.");
    return result;
  } finally {
    clearTimeout(timeout);
  }
}

const io = {
  send,
  save,
  prepare,
  validate,
  read,
  apply,
  create: (r) => cis.create(r.name, r.icon, r.color).userContextId,
};
function schedule(ms) {
  clearTimeout(timer);
  if (!client?.s.device || client.s.paused || (client.s.waiting && client.s.until < Date.now())) return;
  timer = setTimeout(() => run("sync").catch(() => {}), ms);
}

function status() {
  const s = client.s;
  return {
    active: !!s.device,
    owner: s.owner?.id === s.device?.pub.id,
    me: s.device?.pub.id,
    pendingEdits: Object.values(s.links ?? {}).filter(
      (link) => link.pending || !same(link.base, read(link.id, s.categories ?? [])),
    ).length,
    available: available(),
    paused: s.paused,
    waiting: s.waiting,
    until: s.until,
    group: s.owner?.id,
    members: s.members,
    names: s.names,
    categories: s.categories,
    synced: s.synced,
    revision: s.last?.revision,
    linked: Object.entries(s.links ?? {}).map(([key, l]) => ({ key, id: l.id, name: l.base.name })),
    pending: client.pending,
    review: client.review,
    message,
  };
}

async function action(kind, args) {
  if (kind === "forget") {
    await storage((db) => db.execute("DELETE FROM settings"));
    lastSaved = "";
    wrapped = null;
    localKey?.fill(0);
    localKey = null;
    client = new Client({}, io);
    message = "";
    clearTimeout(timer);
    return status();
  }
  await load();
  if (kind === "status") return status();
  if (client.s.invitation?.expires < Date.now()) {
    delete client.s.invitation;
    client.pending = null;
  }
  let invitation;
  if (kind === "create" || kind === "join") {
    check(kind === "create" || !!args.code, "Enter a sync code");
    await client.setup(args.name, kind === "join" ? args.code : "", args.categories, args.selected);
  } else if (kind === "pause") {
    client.s.paused = !client.s.paused;
    await save(client.s);
  } else if (kind === "invite") invitation = await client.invite();
  else if (kind === "cancel") {
    await client.request("cancel");
    delete client.s.invitation;
    client.pending = null;
    await save(client.s);
  } else if (kind === "delete" || kind === "leave") {
    await client.request(kind, { epoch: client.s.last.epoch });
    return action("forget");
  } else {
    check(kind === "sync");
    await client.sync(args);
  }
  delay = 0;
  message = "";
  schedule(client.s.waiting || client.s.invitation ? 4000 : 45000 + Math.random() * 15000);
  return { ...status(), invitation };
}

export function run(kind, args = {}) {
  const task = queue.then(async () => {
    try {
      return await action(kind, args);
    } catch (error) {
      message =
        error.name === "NetworkError" || error.name === "TimeoutError"
          ? "Cannot reach the local relay. Check its status."
          : error.message;
      if (kind === "create" || kind === "join") {
        client = null;
        wrapped = null;
      }
      delay = Math.min(300000, Math.max(5000, delay * 2));
      schedule(delay);
      throw new Error(message);
    }
  });
  queue = task.catch(() => {});
  return task;
}

export async function startSync() {
  if (started) return;
  started = true;
  const changed = () => schedule(2500);
  for (const topic of [
    "contextual-identity-created",
    "contextual-identity-updated",
    "contextual-identity-deleted",
    "network:offline-status-changed",
  ])
    Services.obs.addObserver(changed, topic);
  Services.prefs.addObserver("cloakfox.container.", {
    observe(_s, _t, key) {
      if (/\.(region|start_pages)$/.test(key)) changed();
    },
  });
  await run("status");
  schedule(5000);
}
