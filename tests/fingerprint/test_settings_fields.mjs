import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { FIELD_DETAILS } from "../../additions/browser/components/cloakfox/content/settings-field-help.mjs";

const read = path => readFileSync(new URL("../../additions/browser/components/cloakfox/" + path, import.meta.url), "utf8");
const js = read("content/settings.js");
const html = read("content/settings.html");
const key = "document:lastModified:hidden";
const groups = runInNewContext("(" + js.split("const GROUPS = ")[1].split("\n};")[0] + "})");

test("every settings field has a unique home and help text", () => {
  const fields = Object.values(groups).flat().map(row => row[1]);
  assert.equal(new Set(fields).size, fields.length);
  assert.deepEqual(fields.sort(), Object.keys(FIELD_DETAILS).sort());
  for (const field of fields) assert.ok(FIELD_DETAILS[field]?.every(Boolean), field);
  for (const [group, rows] of Object.entries(groups)) {
    if (!rows.length) continue;
    assert.equal(html.split('id="' + group + '"').length, 2, group);
    assert.ok(js.includes('populateGrid("' + group + '"'), group);
  }
  assert.ok(read("jar.mn").includes("(content/settings-field-help.mjs)"));
});

test("graphics, network and website privacy settings are in their own panels", () => {
  const section = id => html.split('id="' + id + '"')[1].split("</section>")[0];
  assert.ok(groups["grp-hidden"].some(row => row[1] === key));
  assert.match(section("sec-hardening"), /id="grp-hidden"/);
  assert.match(section("sec-connections"), /id="grp-network"/);
  assert.match(section("sec-display"), /id="grp-display-features"/);
  for (const pref of ["webgl_typed_readback_disabled", "webgl_image_readback_mask", "gpu_backend_profiles"]) {
    assert.ok(section("sec-graphics").includes("cloakfox.opt." + pref));
  }
});
