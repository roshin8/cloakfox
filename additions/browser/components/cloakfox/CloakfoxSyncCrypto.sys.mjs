// SPDX-License-Identifier: MPL-2.0
import {
  CompactSign,
  compactVerify,
  GeneralEncrypt,
  generalDecrypt,
  generateKeyPair,
  importJWK,
  exportJWK,
  base64url,
} from "./SyncJOSE.sys.mjs";

const encode = (value) => new TextEncoder().encode(JSON.stringify(value));
const decode = (bytes) => JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
export const randomID = () => base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
export const digest = async (value) =>
  base64url.encode(new Uint8Array(await crypto.subtle.digest("SHA-256", encode(value))));
export function check(ok, message = "Invalid sync data") {
  if (!ok) throw new Error(message);
}
export const validID = (s) => typeof s === "string" && /^[\w-]{43}$/.test(s);
const wrapping = "ECDH-ES+A256KW";
const point = ({ x, y }) => ({ kty: "EC", crv: "P-256", x, y });

export async function newDevice() {
  const sign = await generateKeyPair("ES256", { extractable: true });
  const box = await generateKeyPair(wrapping, { crv: "P-256", extractable: true });
  const pub = {
    sign: point(await exportJWK(sign.publicKey)),
    box: point(await exportJWK(box.publicKey)),
  };
  pub.id = await digest([pub.sign, pub.box]);
  return { pub, sign: await exportJWK(sign.privateKey), box: await exportJWK(box.privateKey) };
}

export async function validateDevice(pub) {
  check(validID(pub.id) && Object.keys(pub).sort().join() === "box,id,sign");
  for (const key of [pub.sign, pub.box]) {
    check(
      key.kty === "EC" &&
        key.crv === "P-256" &&
        validID(key.x) &&
        validID(key.y) &&
        Object.keys(key).sort().join() === "crv,kty,x,y",
    );
  }
  check(pub.id === (await digest([point(pub.sign), point(pub.box)])));
}

export async function sign(device, type, body) {
  return new CompactSign(encode(body))
    .setProtectedHeader({ alg: "ES256", typ: "cfx1-" + type })
    .sign(await importJWK(device.sign, "ES256"));
}

export async function verify(pub, type, token) {
  const result = await compactVerify(token, await importJWK(pub.sign, "ES256"), {
    algorithms: ["ES256"],
  });
  check(result.protectedHeader.typ === "cfx1-" + type);
  return decode(result.payload);
}

export async function rosterFor(device, token) {
  const roster = await verify(device, "members", token);
  check(roster.group === device.id && Number.isSafeInteger(roster.epoch) && roster.epoch > 0);
  check(Array.isArray(roster.members) && roster.members.length >= 1 && roster.members.length <= 8);
  for (const pub of roster.members) await validateDevice(pub);
  check(
    roster.members[0].id === device.id &&
      new Set(roster.members.map((m) => m.id)).size === roster.members.length,
  );
  return roster;
}

// One fresh content key per snapshot. Only current recipients get a wrapped key.
export async function seal(device, roster, membership, revision, data) {
  const encryption = new GeneralEncrypt(encode(data)).setProtectedHeader({
    enc: "A256GCM",
    revision,
    group: roster.group,
    epoch: roster.epoch,
    members: await digest(membership),
  });
  for (const pub of roster.members) {
    encryption
      .addRecipient(await importJWK(pub.box, wrapping))
      .setUnprotectedHeader({ alg: wrapping, kid: pub.id });
  }
  const body = { revision, membership, writer: device.pub.id, encrypted: await encryption.encrypt() };
  return { ...body, proof: await sign(device, "snapshot", await digest(body)) };
}

export async function open(device, owner, snapshot, previous) {
  const { revision, membership, writer, encrypted, proof } = snapshot;
  const roster = await rosterFor(owner, membership);
  const sender = roster.members.find((m) => m.id === writer);
  check(sender && Number.isSafeInteger(revision) && revision > 0);
  check(
    (await verify(sender, "snapshot", proof)) ===
      (await digest({ revision, membership, writer, encrypted })),
  );
  if (previous) {
    check(revision >= previous.revision && roster.epoch >= previous.epoch, "Stale sync snapshot");
    if (roster.epoch === previous.epoch) check(membership === previous.membership);
    if (revision === previous.revision) check(proof === previous.proof, "Conflicting snapshot");
  }
  check(
    roster.members.some((m) => m.id === device.pub.id),
    "Device removed",
  );
  check(
    encrypted.recipients.map((r) => r.header.kid).join() === roster.members.map((m) => m.id).join(),
  );
  const recipient = encrypted.recipients.find((r) => r.header.kid === device.pub.id);
  check(recipient);
  const { plaintext, protectedHeader: h } = await generalDecrypt(
    { ...encrypted, recipients: [recipient] },
    await importJWK(device.box, wrapping),
    { keyManagementAlgorithms: [wrapping], contentEncryptionAlgorithms: ["A256GCM"] },
  );
  check(
    h.group === owner.id &&
      h.revision === revision &&
      h.epoch === roster.epoch &&
      h.members === (await digest(membership)),
  );
  return { roster, data: decode(plaintext) };
}

export const pack = (obj) => base64url.encode(encode(obj));
export const unpack = (str) => decode(base64url.decode(str));
