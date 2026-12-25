import test from "node:test";
import assert from "node:assert/strict";
import {containerRule, updateRule} from "../../additions/browser/components/cloakfox/content/extension-settings.mjs";

const prefix = "extensions.userContextIsolation.";
const addon = {id: "sample@example.org"};
const key = prefix + addon.id + ".restricted";
function prefs(values = {}, locks = []) {
  return {
    getBoolPref: (name, fallback) => values[name] ?? fallback,
    getStringPref: (name, fallback) => values[name] ?? fallback,
    setBoolPref: (name, value) => { values[name] = value; },
    setStringPref: (name, value) => { values[name] = value; },
    prefIsLocked: name => locks.includes(name),
    getChildList: p => Object.keys(values).filter(k => k.startsWith(p)),
  };
}

test("restricting one container preserves other containers and extensions", () => {
  const p = prefs();
  updateRule(p, addon, 0, true);
  updateRule(p, addon, 42, true);
  updateRule(p, addon, 0, false);
  assert.equal(p.getBoolPref(prefix + "enabled"), true);
  assert.equal(p.getStringPref(key), "[42]");
  assert.equal(containerRule(p, {id:"other@example.org"}, 42).checked, false);
});

test("locked, malformed, default and dormant rules are preserved", () => {
  for (const p of [prefs({}, [key]), prefs({[key]: "invalid"}),
    prefs({[prefix + "defaults.restricted"]: "[5]"}),
    prefs({[prefix + "other.restricted"]: "[1]"})]) {
    assert.throws(() => updateRule(p, addon, 5, true));
    assert.equal(p.getBoolPref(prefix + "enabled"), undefined);
  }
});

test("cannot restrict proxy extensions or invalid container IDs", () => {
  for (const field of ["userPermissions", "optionalPermissions"]) {
    const proxy = {...addon, [field]: {permissions: ["proxy"]}};
    assert.throws(() => updateRule(prefs(), proxy, 1, true));
  }
  assert.throws(() => updateRule(prefs(), addon, -1, true));
});
