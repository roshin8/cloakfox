import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { countryForIP } from "../../additions/browser/components/cloakfox/content/region-country.mjs";

const file = new URL("../../additions/browser/components/cloakfox/content/country.bin", import.meta.url);
const data = Uint8Array.from(readFileSync(file)).buffer;

test("IPv4 ranges include both boundaries and change after the last address", () => {
  assert.equal(countryForIP(data, "1.0.0.0"), "AU");
  assert.equal(countryForIP(data, "1.0.0.255"), "AU");
  assert.equal(countryForIP(data, "1.0.1.0"), "CN");
});

test("IPv6 shorthand and full forms resolve to the same entry", () => {
  const country = countryForIP(data, "2606:4700:4700::1111");
  assert.match(country, /^[A-Z]{2}$/);
  assert.equal(countryForIP(data, "2606:4700:4700:0000:0000:0000:0000:1111"), country);
});

test("private, local and documentation ranges have no suggestion", () => {
  for (const ip of ["127.0.0.1", "192.168.1.2", "100.64.0.1", "10.0.0.1", "192.0.2.1",
                    "203.0.113.45", "2001:db8::1", "fe80::1", "::1", "fc00::1", "::ffff:7f00:1"]) {
    assert.equal(countryForIP(data, ip), null, ip);
  }
});

test("invalid literals, hostnames and truncated indexes are rejected", () => {
  for (const ip of ["", "localhost", "127.1", "008.8.8.8", "8.8.8.8:53", "256.0.0.1", ":::"]) {
    assert.throws(() => countryForIP(data, ip), /Enter an IPv4/);
  }
  assert.throws(() => countryForIP(data.slice(0, 18), "1.0.0.0"), /database/);
});
