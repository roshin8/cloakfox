// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

function addressBytes(input) {
  const text = input.trim();
  if (/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(text)) {
    const bytes = text.split(".").map(Number);
    if (bytes.every(byte => byte <= 255)) return bytes;
  }
  if (/^[0-9a-f:]{2,39}$/i.test(text) && text.includes(":")) {
    // URL validates the literal locally. Reject hostnames, zones and ports.
    let host;
    try {
      host = new URL("http://[" + text + "]/").hostname.slice(1, -1);
    } catch {
      return null;
    }
    const [head, tail] = host.split("::");
    const left = head ? head.split(":") : [];
    const right = tail ? tail.split(":") : [];
    const groups = [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
    return groups.flatMap(group => {
      const n = parseInt(group, 16);
      return [n >> 8, n & 255];
    });
  }
  return null;
}

export function countryForIP(data, input) {
  const address = addressBytes(input);
  if (!address) throw new Error("Enter an IPv4 or IPv6 address without a port.");
  const view = new DataView(data);
  if (data.byteLength < 8 || view.getUint32(0) !== 0x43465831) {
    throw new Error("Invalid country database.");
  }
  const split = 8 + view.getUint32(4) * 6;
  if (split <= 8 || split >= data.byteLength || (data.byteLength - split) % 18) {
    throw new Error("Incomplete country database.");
  }
  const v4 = address.length === 4;
  if (v4) {
    const [a, b, c] = address;
    if (!a || a === 10 || a === 127 || a >= 224 ||
        (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && (b === 168 || (b === 0 && [0, 2].includes(c)))) ||
        (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
        (a === 203 && b === 0 && c === 113)) return null;
  } else if ((address[0] & 0xe0) !== 0x20 ||
             address.slice(0, 4).join(".") === "32.1.13.184") {
    return null;
  }

  const start = v4 ? 8 : split;
  const width = address.length + 2;
  let low = 0;
  let high = ((v4 ? split : data.byteLength) - start) / width;
  while (low < high) {
    const mid = (low + high) >>> 1;
    const offset = start + mid * width;
    let difference = 0;
    for (let i = 0; i < address.length && !difference; i++) {
      difference = view.getUint8(offset + i) - address[i];
    }
    if (difference < 0) low = mid + 1;
    else high = mid;
  }
  const index = start + low * width + address.length;
  const code = String.fromCharCode(view.getUint8(index), view.getUint8(index + 1));
  return ["ZZ", "XX"].includes(code) ? null : code;
}
