// SPDX-License-Identifier: MPL-2.0
import {
  check,
  digest,
  validID,
  newDevice,
  validateDevice,
  randomID,
  open,
  seal,
  sign,
  verify,
  pack,
  unpack,
} from "./CloakfoxSyncCrypto.sys.mjs";

export const endpoint = "http://127.0.0.1:47831/sync";
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const fields = ["name", "color", "icon", "region", "pages", "rules"];
const nameOK = (name) => typeof name === "string" && name.trim().length && name.length <= 128;
const optional = ["region", "pages", "rules"];

export function validateData(data, validate) {
  check(
    Object.keys(data).sort().join() === "categories,names,records,version" &&
      !Array.isArray(data.records) &&
      !Array.isArray(data.names),
  );
  check(
    data.version === 1 &&
      Array.isArray(data.categories) &&
      data.categories.every((k) => optional.includes(k)),
  );
  check(data.records && Object.keys(data.records).length <= 500 && data.names);
  for (const [id, name] of Object.entries(data.names)) check(validID(id) && nameOK(name));
  for (const [key, record] of Object.entries(data.records)) {
    check(validID(key));
    if (record === null) continue; // Never recycle a deleted record ID.
    check(nameOK(record.name) && typeof record.color === "string" && typeof record.icon === "string");
    check(
      Object.keys(record).every((k) => fields.includes(k)) &&
        optional.every((k) => Object.hasOwn(record, k) === data.categories.includes(k)),
    );
    check(!record.region?.geolocation);
    if (record.region) check(Object.keys(record.region).sort().join() === "languages,locale,timezone");
    validate(record);
  }
  check(JSON.stringify(data).length <= 300000, "Group exceeds the pilot size limit");
}

export function merge(base, local, remote, choices = {}) {
  const out = { ...remote },
    conflicts = [];
  for (const key of fields) {
    if (!Object.hasOwn(remote, key) || same(local[key], remote[key])) continue;
    if (same(remote[key], base[key]) || choices[key] === "local") out[key] = local[key];
    else if (
      choices[key] !== "remote" &&
      (!same(local[key], base[key]) || ["rules", "pages"].includes(key))
    ) {
      conflicts.push({ key, local: local[key], remote: remote[key] });
    }
  }
  return { out, conflicts };
}

const words =
  "amber ash bay birch blue brook cedar clay cloud coral dawn dune elm fern fire fog frost gold green hill ice lake leaf lime maple mist moon oak pine rain reed rose sand sky snow star stone sun surf teal tide tree wave wind wood wren".split(
    " ",
  );
async function comparison(group, hash, id) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode([group, hash, id].join("/")),
  );
  return Array.from(new Uint8Array(bytes).slice(0, 8), (n) => words[n % words.length]).join(" ");
}

export class Client {
  constructor(state, io) {
    this.s = state;
    this.io = io;
    this.review = [];
    this.pending = null;
  }

  async request(action, args = {}) {
    const { device, owner } = this.s;
    const token = await sign(device, "request", {
      action,
      args,
      group: owner.id,
      nonce: randomID(),
      time: Date.now(),
    });
    const reply = await this.io.send({ pub: device.pub, token });
    check(!reply.error, reply.error);
    return reply;
  }

  async setup(name, code, categories = [], selected = []) {
    check(!this.s.device && nameOK(name) && name.length <= 48, "Choose a profile name");
    const device = await newDevice();
    check(!code || code.length <= 2048, "Invitation too long");
    const invite = code ? unpack(code.trim()) : null;
    const owner = invite ? invite.owner : device.pub;
    await validateDevice(owner);
    this.s = { device, owner, name, links: {}, ignored: [], paused: false };
    await this.io.prepare?.(device);
    if (invite) {
      check(validID(invite.secret) && invite.expires > Date.now(), "Invitation expired");
      this.s.waiting = await comparison(owner.id, await digest(invite.secret), device.pub.id);
      this.s.until = invite.expires;
      await this.request("join", { secret: invite.secret, name });
    } else {
      const data = { version: 1, categories, records: {}, names: { [owner.id]: name } };
      for (const id of selected) this.add(data, id);
      this.s.categories = categories;
      this.s.names = data.names;
      await this.write(data, { epoch: 1, group: owner.id, members: [owner], categories }, "create");
    }
    await this.io.save(this.s);
  }

  add(data, id) {
    check(!Object.values(this.s.links).some((link) => link.id === id));
    const record = this.io.read(id, data.categories);
    check(record, "Choose a permanent container");
    const key = randomID();
    data.records[key] = record;
    this.s.links[key] = { id, base: record, pending: true };
  }

  async invite() {
    const secret = randomID(),
      hash = await digest(secret);
    const expires = Date.now() + 300000;
    await this.request("invite", { hash });
    this.s.invitation = { hash, expires };
    await this.io.save(this.s);
    return pack({ owner: this.s.owner, secret, expires });
  }

  remember(snapshot, roster) {
    const { revision, membership, proof } = snapshot;
    this.s.last = { revision, membership, proof, epoch: roster.epoch };
    this.s.members = roster.members.map((m) => m.id);
  }

  async write(data, roster, action = "write") {
    validateData(data, this.io.validate);
    const { device, last } = this.s;
    const membership =
      roster.epoch === last?.epoch ? last.membership : await sign(device, "members", roster);
    const snapshot = await seal(device, roster, membership, (last?.revision ?? 0) + 1, data);
    check(JSON.stringify(snapshot).length < 730000, "Encrypted group is too large");
    await this.request(action, { snapshot });
    this.remember(snapshot, roster);
  }

  async sync(command = {}) {
    const s = this.s;
    check(s.device && !s.paused);
    const reply = await this.request("read");
    const { data, roster } = await open(s.device, s.owner, reply.snapshot, s.last);
    validateData(data, this.io.validate);
    check(same(data.categories, roster.categories), "Unexpected shared categories");
    const me = s.device.pub.id,
      isOwner = me === s.owner.id;
    check(same(Object.keys(data.names).sort(), roster.members.map((m) => m.id).sort()));
    const original = JSON.stringify(data);
    this.remember(reply.snapshot, roster);
    delete s.waiting;
    s.categories = data.categories;
    this.pending = null;
    const candidate = reply.pending?.candidate;
    if (
      isOwner &&
      candidate &&
      reply.pending.hash === s.invitation?.hash &&
      s.invitation.expires > Date.now()
    ) {
      await validateDevice(candidate);
      this.pending = {
        id: candidate.id,
        name: reply.pending.name,
        words: await comparison(s.owner.id, s.invitation.hash, candidate.id),
      };
    }
    const removed = new Set();
    if (isOwner)
      for (const token of reply.departed) {
        const pub = roster.members.find((m) => m.id === token.id);
        check(pub && pub.id !== me);
        const request = await verify(pub, "request", token.proof);
        check(
          request.action === "leave" && request.group === me && request.args.epoch === roster.epoch,
        );
        removed.add(pub.id);
      }
    if (command.remove) {
      check(isOwner && command.remove !== me && s.members.includes(command.remove));
      removed.add(command.remove);
    }
    if (command.approve) {
      check(isOwner && this.pending?.id === command.approve, "Invitation changed or expired");
      roster.members.push(candidate);
      data.names[candidate.id] = this.pending.name;
    }
    if (removed.size || command.approve) {
      roster.members = roster.members.filter((m) => !removed.has(m.id));
      for (const id of removed) delete data.names[id];
      roster.epoch++;
      await this.write(data, roster);
      if (command.approve) {
        delete s.invitation;
        this.pending = null;
      }
      await this.io.save(s);
      return this.sync(command.approve || command.remove ? {} : command);
    }
    const revision = s.last.revision;
    if (command.share) {
      this.add(data, command.share);
      await this.io.save(s);
    }
    // A persisted local share may have lost the relay acknowledgement.
    for (const [key, link] of Object.entries(s.links)) {
      if (!Object.hasOwn(data.records, key)) {
        check(link.pending, "Missing group record. Local containers were preserved.");
        data.records[key] = link.base;
      }
    }
    if (command.unlink) {
      check(s.links[command.unlink]);
      data.records[command.unlink] = null;
    }
    const review = [],
      apply = [],
      unlinked = [];
    for (const [key, remote] of Object.entries(data.records)) {
      let link = s.links[key];
      if (!remote) {
        unlinked.push(key);
        continue;
      }
      if (s.ignored.includes(key)) continue;
      const decision = command.key === key ? command : {};
      if (decision.key)
        check(command.revision === revision, "Sync changed. Review the latest version.");
      if (!link) {
        if (decision.skip) {
          s.ignored.push(key);
          continue;
        }
        if (!decision.link) {
          review.push({ key, remote });
          continue;
        }
        check(!Object.values(s.links).some((x) => x.id === decision.link));
        const id = decision.link === "new" ? this.io.create(remote) : decision.link;
        const local = this.io.read(id, data.categories);
        check(local);
        link = s.links[key] = { id, base: local };
        await this.io.save(s);
      }
      const local = this.io.read(link.id, data.categories);
      if (!local) {
        data.records[key] = null;
        unlinked.push(key);
        continue;
      }
      if (decision.choices) {
        const prior = this.review.find((item) => item.key === key);
        check(
          prior?.conflicts?.every((c) => same(c.local, local[c.key])),
          "Local settings changed. Sync and review again.",
        );
      }
      const { out, conflicts } = merge(link.base, local, remote, decision.choices);
      if (conflicts.length) {
        review.push({ key, remote, conflicts });
        continue;
      }
      data.records[key] = out;
      apply.push({ key, local, out });
    }
    if (JSON.stringify(data) !== original) await this.write(data, roster);
    for (const key of unlinked) delete s.links[key];
    this.review = review;
    s.names = data.names;
    // Persist the mapping and revision before touching Firefox. On interruption,
    // reconcile again against the previous base and never recreate a linked ID.
    await this.io.save(s);
    for (const { key, local, out } of apply) {
      const link = s.links[key];
      check(same(local, this.io.read(link.id, data.categories)), "Local changes detected. Sync again.");
      if (!same(local, out)) this.io.apply(link.id, local, out);
      link.base = out;
      delete link.pending;
    }
    s.synced = Date.now();
    await this.io.save(s);
  }
}
