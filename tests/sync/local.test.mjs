import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { relay } from "../../scripts/sync/relay.mjs";
import {
  Client,
  merge,
  validateData,
} from "../../additions/browser/components/cloakfox/CloakfoxSyncClient.sys.mjs";
import {
  open,
  unpack,
  pack,
} from "../../additions/browser/components/cloakfox/CloakfoxSyncCrypto.sys.mjs";

const record = { name: "Work secret", color: "blue", icon: "briefcase" };
async function pilot(t) {
  const server = relay(":memory:");
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const send = async (message) =>
    (
      await fetch("http://127.0.0.1:" + server.address().port + "/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(message),
      })
    ).json();
  function profile(id) {
    const rows = new Map([[id, { ...record }]]);
    return new Client(
      {},
      {
        rows,
        send,
        save: async () => {},
        validate: () => {},
        read: (id) => structuredClone(rows.get(id)),
        create: (remote) => {
          rows.set(99, { ...remote });
          return 99;
        },
        apply: (id, local, out) => rows.set(id, { ...out }),
      },
    );
  }
  const a = profile(4),
    b = profile(9);
  await a.setup("First", "", [], [4]);
  const code = await a.invite();
  await b.setup("Second", code);
  await a.sync();
  assert.equal(a.pending.words, b.s.waiting);
  return { a, b, profile, code, send };
}

test("pair, merge, conflict, restart, revoke and delete", async (t) => {
  const { a, b, profile, code } = await pilot(t);
  await assert.rejects(b.sync());
  await assert.rejects(profile(3).setup("Replay", code));
  await a.sync({ approve: b.s.device.pub.id });
  await b.sync();
  const key = b.review[0].key;
  const before = await b.request("read");
  assert(!JSON.stringify(before).includes(record.name));
  await b.sync({ key, link: 9, revision: b.s.last.revision });
  a.io.rows.get(4).color = "green";
  b.io.rows.get(9).name = "Personal";
  await a.sync();
  await b.sync();
  await a.sync();
  assert.equal(a.io.rows.get(4).name, "Personal");
  assert.equal(b.io.rows.get(9).color, "green");
  assert.equal(b.io.rows.size, 1);
  await assert.rejects(open(b.s.device, b.s.owner, before.snapshot, b.s.last));
  a.io.rows.get(4).name = "one";
  b.io.rows.get(9).name = "two";
  await a.sync();
  await b.sync();
  assert.equal(b.review[0].conflicts[0].key, "name");
  await b.sync({ key, revision: b.s.last.revision, choices: { name: "remote" } });
  assert.equal(b.io.rows.get(9).name, "one");
  const resumed = new Client(structuredClone(a.s), a.io);
  await resumed.sync({ remove: b.s.device.pub.id });
  await assert.rejects(b.sync());
  const { snapshot } = await resumed.request("read");
  await assert.rejects(open(b.s.device, b.s.owner, snapshot));
  assert.equal(snapshot.encrypted.recipients.length, 1);
  await resumed.request("delete");
  await assert.rejects(resumed.sync());
  assert.equal(resumed.io.rows.size, 1);
});

test("expiry, cancelled invites, tampering and request replay", async (t) => {
  const { a, profile, code, send } = await pilot(t);
  await a.request("cancel");
  await assert.rejects(profile(1).setup("New", code));
  await assert.rejects(profile(2).setup("Expired", pack({ ...unpack(code), expires: 0 })), /expired/);
  let request;
  a.io.send = (r) => {
    request = r;
    return send(r);
  };
  const { snapshot } = await a.request("read");
  assert((await send(request)).error);
  snapshot.encrypted.ciphertext += "A";
  await assert.rejects(open(a.s.device, a.s.owner, snapshot));
});

test("unlinks preserve local containers", async (t) => {
  const { a, b } = await pilot(t);
  await a.sync({ approve: b.s.device.pub.id });
  await b.sync();
  const key = b.review[0].key;
  await b.sync({ key, link: "new", revision: b.s.last.revision });
  await a.sync({ unlink: key });
  await b.sync();
  assert(b.io.rows.has(99));
  assert(!b.s.links[key]);
});

test("sensitive fields fail closed and routing changes require approval", () => {
  const key = "a".repeat(43);
  for (const field of ["seeds", "credentials", "cookies", "proxy", "geolocation"]) {
    assert.throws(() =>
      validateData(
        { version: 1, categories: [], names: {}, records: { [key]: { ...record, [field]: {} } } },
        () => {},
      ),
    );
  }
  const local = { ...record, rules: [] };
  assert.equal(merge(local, local, { ...record, rules: ["a.example"] }).conflicts.length, 1);
});

test("a departing profile loses access before the owner rotates the group", async (t) => {
  const { a, b } = await pilot(t);
  await a.sync({ approve: b.s.device.pub.id });
  await b.sync();
  await b.request("leave", { epoch: b.s.last.epoch });
  await assert.rejects(b.sync());
  await a.sync();
  assert.deepEqual(a.s.members, [a.s.device.pub.id]);
});

test("simultaneous writers retry without overwriting the winner", async (t) => {
  const { a, b } = await pilot(t);
  await a.sync({ approve: b.s.device.pub.id });
  await b.sync();
  await b.sync({ key: b.review[0].key, link: 9, revision: b.s.last.revision });
  b.io.rows.get(9).name = "offline";
  a.io.rows.get(4).color = "red";
  const send = b.io.send;
  let once = true;
  b.io.send = async (req) => {
    const response = await send(req);
    if (once) {
      once = false;
      await a.sync();
    }
    return response;
  };
  await assert.rejects(b.sync(), /Revision changed/);
  await b.sync();
  await a.sync();
  assert.deepEqual(a.io.rows.get(4), { ...record, name: "offline", color: "red" });
});

test("server restart and interrupted local application preserve mappings", async (t) => {
  const { mkdtemp, rm, readFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const dir = await mkdtemp(tmpdir() + "/cfx-test-");
  const file = dir + "/relay.db";
  let server = relay(file);
  t.after(async () => {
    server.close();
    await once(server, "close");
    await rm(dir, { recursive: true });
  });
  const listen = async () => {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
  };
  await listen();
  const io = {
    send: async (body) =>
      (
        await fetch("http://127.0.0.1:" + server.address().port + "/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        })
      ).json(),
    read: () => ({ ...record }),
    validate: () => {},
    save: async () => {},
  };
  const a = new Client({}, io);
  await a.setup("Private owner", "", [], [4]);
  server.close();
  await once(server, "close");
  const raw = await readFile(file);
  for (const secret of [record.name, "Private owner", a.s.device.sign.d, a.s.device.box.d])
    assert(!raw.includes(secret));
  server = relay(file);
  await listen();
  let state,
    created = 0,
    local = { ...record };
  const peer = {
    ...io,
    read: () => ({ ...local }),
    save: async (s) => {
      state = structuredClone(s);
    },
    create: () => {
      created++;
      return 51;
    },
    apply: () => {
      throw new Error("interrupted");
    },
  };
  const b = new Client({}, peer);
  await b.setup("peer", await a.invite());
  await a.sync({ approve: b.s.device.pub.id });
  await b.sync();
  await b.sync({ key: b.review[0].key, link: "new", revision: b.s.last.revision });
  io.read = () => ({ ...record, color: "orange" });
  await a.sync();
  await assert.rejects(b.sync(), /interrupted/);
  peer.apply = (_id, _old, out) => {
    local = out;
  };
  await new Client(state, peer).sync();
  assert.equal(created, 1);
  assert.equal(local.color, "orange");
});

test("a relay cannot authorize another member or silently remove one", async (t) => {
  const { a, b } = await pilot(t);
  await a.sync({ approve: b.s.device.pub.id });
  const send = a.io.send;
  a.io.send = async (req) => ({
    ...(await send(req)),
    departed: [{ id: b.s.device.pub.id, proof: "invalid" }],
  });
  await assert.rejects(a.sync());
  await b.sync();
  assert.equal(b.s.members.length, 2);
});

test("lost rotation response can be recovered without restoring the old membership", async (t) => {
  const { a, b } = await pilot(t);
  await a.sync({ approve: b.s.device.pub.id });
  const checkpoint = structuredClone(a.s);
  const send = a.io.send;
  a.io.send = async (req) => {
    const result = await send(req);
    if (result.ok) throw new Error("response lost");
    return result;
  };
  await assert.rejects(a.sync({ remove: b.s.device.pub.id }), /response lost/);
  const recovered = new Client(checkpoint, { ...a.io, send });
  await recovered.sync();
  assert.equal(recovered.s.members.length, 1);
  await assert.rejects(b.sync());
});

test("unknown schemas and malformed records are rejected", () => {
  const base = { version: 1, categories: [], records: {}, names: {} };
  for (const bad of [
    { version: 2 },
    { categories: ["seeds"] },
    { credentials: "leak" },
    { records: [] },
  ]) {
    assert.throws(() => validateData({ ...base, ...bad }, () => {}));
  }
});

test("network interruption and offline deletion do not erase local copies", async (t) => {
  const { a, b } = await pilot(t);
  await a.sync({ approve: b.s.device.pub.id });
  await b.sync();
  await b.sync({ key: b.review[0].key, link: 9, revision: b.s.last.revision });
  const send = b.io.send;
  b.io.send = async () => {
    throw new Error("offline");
  };
  b.io.rows.get(9).name = "keep me";
  await assert.rejects(b.sync(), /offline/);
  a.io.rows.delete(4);
  await a.sync();
  b.io.send = send;
  await b.sync();
  assert.equal(b.io.rows.get(9).name, "keep me");
  assert.deepEqual(b.s.links, {});
});

test("an older conflict screen cannot override a subsequent local edit", async (t) => {
  const { a, b } = await pilot(t);
  await a.sync({ approve: b.s.device.pub.id });
  await b.sync();
  const key = b.review[0].key;
  await b.sync({ key, link: 9, revision: b.s.last.revision });
  a.io.rows.get(4).name = "remote";
  b.io.rows.get(9).name = "edited";
  await a.sync();
  await b.sync();
  b.io.rows.get(9).name = "updated";
  await assert.rejects(
    b.sync({ key, revision: b.s.last.revision, choices: { name: "remote" } }),
    /changed/,
  );
  assert.equal(b.io.rows.get(9).name, "updated");
});
