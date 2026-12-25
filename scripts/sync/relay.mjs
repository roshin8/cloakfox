// SPDX-License-Identifier: MPL-2.0
// Local development only. No CLI option binds to a network interface.
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  check,
  digest,
  rosterFor,
  validID,
  validateDevice,
  verify,
} from "../../additions/browser/components/cloakfox/CloakfoxSyncCrypto.sys.mjs";

export function relay(file, now = Date.now) {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS groups(id TEXT PRIMARY KEY, body TEXT);
    CREATE TABLE IF NOT EXISTS seen(id TEXT PRIMARY KEY, until INTEGER);`);
  const load = db.prepare("SELECT body FROM groups WHERE id=?");
  const save = db.prepare("INSERT OR REPLACE INTO groups VALUES(?,?)");
  let calls = 0,
    reset = 0;
  async function processRequest({ pub, token }) {
    await validateDevice(pub);
    const { action, group, nonce, time, args } = await verify(pub, "request", token);
    const ts = now();
    check(
      validID(group) && validID(nonce) && Number.isSafeInteger(time) && Math.abs(ts - time) < 60000,
    );
    db.prepare("DELETE FROM seen WHERE until<=?").run(ts);
    check(db.prepare("INSERT OR IGNORE INTO seen VALUES (?,?)").run(nonce, time + 60000).changes);
    const row = load.get(group);
    const owner = group === pub.id;
    const state = row?.body ? JSON.parse(row.body) : { departed: [] };
    let roster = state.snapshot && (await rosterFor(state.owner, state.snapshot.membership));
    const member =
      roster?.members.some((m) => m.id === pub.id) && !state.departed.some((d) => d.id === pub.id);
    if (state.invite?.expires <= ts) {
      delete state.invite;
      save.run(group, JSON.stringify(state));
    }
    const invite = state.invite;
    if (action === "create") {
      check(
        !row &&
          owner &&
          db.prepare("SELECT COUNT(*) AS n FROM groups WHERE body IS NOT NULL").get().n < 128,
      );
      state.owner = pub;
    } else if (action === "join") {
      check(
        !member &&
          invite &&
          invite.expires > ts &&
          !invite.candidate &&
          invite.hash === (await digest(args.secret)),
      );
      invite.candidate = pub;
      invite.name = String(args.name).slice(0, 48);
    } else if (!member) {
      return { error: "Access unavailable. Check approval or group membership." };
    } else if (action === "read") {
      return {
        snapshot: state.snapshot,
        ...(owner ? { departed: state.departed, pending: invite?.expires > ts ? invite : null } : {}),
      };
    } else if (action === "invite") {
      check(owner && validID(args.hash) && roster.members.length < 8);
      state.invite = { hash: args.hash, expires: ts + 300000 };
    } else if (action === "cancel") {
      check(owner);
      delete state.invite;
    } else if (action === "leave") {
      check(!owner);
      check(args.epoch === roster.epoch);
      state.departed.push({ id: pub.id, proof: token });
    } else if (action === "delete") {
      check(owner);
      // Retain only a group tombstone so delayed creates cannot revive the group.
      save.run(group, null);
      return { ok: true };
    } else check(action === "write");

    if (action === "write" || action === "create") {
      const { proof, ...body } = args.snapshot;
      check(body.writer === pub.id && (await verify(pub, "snapshot", proof)) === (await digest(body)));
      if (body.revision !== (state.snapshot?.revision ?? 0) + 1)
        return { error: "Revision changed. Sync again." };
      if (body.membership !== state.snapshot?.membership) {
        check(owner);
        const next = await rosterFor(state.owner, body.membership);
        check(next.epoch === (roster?.epoch ?? 0) + 1);
        const added = next.members.slice(1).filter((m) => !roster?.members.some((x) => x.id === m.id));
        if (added.length) {
          check(added.length === 1 && invite?.expires > ts && invite.candidate?.id === added[0].id);
          delete state.invite;
        }
        roster = next;
        check(!next.members.some((m) => state.departed.some((d) => d.id === m.id)));
        state.departed = [];
      }
      check(!state.departed.length);
      check(
        body.encrypted.recipients.map((r) => r.header.kid).join() ===
          roster.members.map((m) => m.id).join(),
      );
      state.snapshot = args.snapshot;
    }
    save.run(group, JSON.stringify(state));
    return { ok: true };
  }

  // Serialize read/verify/commit, including asynchronous signature checks.
  let queue = Promise.resolve();
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    try {
      if (now() >= reset) {
        calls = 0;
        reset = now() + 60000;
      }
      check(
        ++calls <= 300 &&
          req.method === "POST" &&
          req.url === "/sync" &&
          req.headers.host === "127.0.0.1:" + server.address().port &&
          !req.headers.origin &&
          req.headers["content-type"] === "application/json",
      );
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        check(bytes <= 1048576);
        chunks.push(chunk);
      }
      const request = JSON.parse(Buffer.concat(chunks));
      const task = queue.then(() => processRequest(request));
      queue = task.catch(() => {});
      res.end(JSON.stringify(await task));
    } catch {
      res
        .writeHead(400)
        .end(JSON.stringify({ error: "Request rejected. Check the invitation or device." }));
    }
  });
  server.requestTimeout = 10000;
  server.maxConnections = 16;
  server.on("close", () => db.close());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.umask(0o077);
  relay(process.argv[2] || "cloakfox-relay.sqlite").listen(47831, "127.0.0.1", () => {
    console.log("Cloakfox test relay listening on http://127.0.0.1:47831");
  });
}
