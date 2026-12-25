// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

const prefix = "extensions.userContextIsolation.";
const enabled = prefix + "enabled";

function restricted(prefs, key) {
  const ids = JSON.parse(prefs.getStringPref(key, "[]"));
  if (!Array.isArray(ids) || !ids.every(id => Number.isSafeInteger(id) && id >= 0)) {
    throw new Error("Invalid extension restrictions. Review about:config.");
  }
  return ids;
}

export function containerRule(prefs, addon, id) {
  const key = prefix + addon.id + ".restricted";
  const ids = restricted(prefs, key);
  const policy = restricted(prefs, prefix + "defaults.restricted").includes(id);
  const proxy = [addon.userPermissions, addon.optionalPermissions]
    .some(permissions => permissions?.permissions?.includes("proxy"));
  return {
    key,
    ids,
    checked: policy || ids.includes(id),
    disabled: policy || proxy || prefs.prefIsLocked(key) ||
      (!prefs.getBoolPref(enabled, false) && prefs.prefIsLocked(enabled)) ||
      !Number.isSafeInteger(id) || id < 0,
  };
}

export function updateRule(prefs, addon, id, checked) {
  const rule = containerRule(prefs, addon, id);
  if (rule.disabled) throw new Error("This restriction cannot be changed here.");
  const next = new Set(rule.ids);
  if (checked) next.add(id);
  else next.delete(id);
  if (checked && !prefs.getBoolPref(enabled, false)) {
    // Enabling the profile-wide switch must not revive dormant rules.
    for (const key of prefs.getChildList(prefix)) {
      if (key.endsWith(".restricted") && restricted(prefs, key).length) {
        throw new Error("Existing restrictions are inactive. Review extensions.userContextIsolation in about:config first.");
      }
    }
    prefs.setBoolPref(enabled, true);
  }
  prefs.setStringPref(rule.key, JSON.stringify([...next]));
}

function init() {
  const {AddonManager} = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
  const select = document.getElementById("cfx-container-select");
  const list = document.getElementById("cfx-extension-list");
  const status = document.getElementById("cfx-extension-status");
  const prefs = Services.prefs;
  let generation = 0;

  async function render() {
    const token = ++generation;
    list.replaceChildren();
    try {
      const addons = await AddonManager.getAddonsByTypes(["extension"]);
      if (generation !== token) return;
      const id = Number(select.value);
      for (const addon of addons.filter(a => !a.isSystem && !a.hidden)) {
        const row = document.createElement("div");
        const name = document.createElement("strong");
        name.textContent = addon.name;
        row.append(name);
        const rule = containerRule(prefs, addon, id);
        function control(label, checked, disabled, change) {
          const field = document.createElement("label");
          const box = document.createElement("input");
          box.type = "checkbox";
          box.checked = checked;
          box.disabled = disabled;
          box.setAttribute("aria-label", addon.name + " — " + label);
          box.addEventListener("change", async () => {
            if (generation !== token || Number(select.value) !== id) return;
            box.disabled = true;
            try {
              await change(box.checked);
            } catch (error) {
              status.textContent = error.message;
            }
            await render();
          });
          field.append(box, " " + label);
          row.append(field);
        }
        const permission = addon.userDisabled ? AddonManager.PERM_CAN_ENABLE : AddonManager.PERM_CAN_DISABLE;
        control("Enabled for profile", !addon.userDisabled, addon.appDisabled || !(addon.permissions & permission),
          async on => {
            await (on ? addon.enable() : addon.disable());
            status.textContent = on ? "Enabled for this profile." : "Disabled for this profile.";
          });
        const active = prefs.getBoolPref(enabled, false);
        control("Restrict tabs and requests here", active && rule.checked,
          rule.disabled || !select.value, checked => {
            updateRule(prefs, addon, id, checked);
            prefs.savePrefFile(null);
            status.textContent = "Saved. Restart this profile to apply extension restrictions.";
          });
        list.append(row);
      }
      if (!list.childElementCount) list.textContent = "No visible extensions installed.";
    } catch (error) {
      status.textContent = error.message;
    }
  }
  select.addEventListener("change", render);
  window.addEventListener("focus", render);
  render();
}

if (typeof document !== "undefined") init();
