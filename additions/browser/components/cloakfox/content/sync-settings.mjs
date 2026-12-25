// SPDX-License-Identifier: MPL-2.0
import qr from "./sync-qr.mjs";
const { run } = ChromeUtils.importESModule("resource:///modules/CloakfoxSync.sys.mjs");
const body = document.getElementById("cfx-sync-body");
const feedback = document.getElementById("cfx-sync-feedback");
const labels = {
  region: "Language and timezone",
  rules: "Exact site rules",
  pages: "Opening pages",
  color: "Color",
  icon: "Icon",
  name: "Name",
};
let busy = false,
  expires;
function el(tag, text, parent = body) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}
function line(text) {
  const row = el("div");
  row.className = "sync-line";
  el("span", text, row);
  return row;
}
function button(title, fn, parent = body, primary = false) {
  const node = el("button", title, parent);
  node.type = "button";
  if (primary) node.className = "btn-primary";
  node.addEventListener("click", () => {
    if (!busy) fn();
  });
  return node;
}
function tick(label) {
  const node = el("input", undefined, el("label"));
  node.type = "checkbox";
  node.parentNode.append(" " + label);
  return node;
}
function field(label, tag = "input") {
  const node = el(tag, undefined, el("label", label));
  if (tag === "input") node.type = "text";
  node.autocomplete = "off";
  node.spellcheck = false;
  return node;
}
function confirmAction(title, warning, fn, parent) {
  button(
    title,
    () => {
      if (window.confirm(warning)) fn();
    },
    parent,
  );
}
function forget() {
  confirmAction(
    "Disconnect locally",
    "Forget this profile’s keys? Local containers stay. This does not revoke the device on the server. Losing the owner keys prevents further approvals and removals.",
    () => perform("forget"),
  );
}
async function perform(kind, args = {}) {
  if (busy) return;
  busy = true;
  body.inert = true;
  feedback.textContent = "Working…";
  try {
    const state = await run(kind, args);
    feedback.textContent = state.message;
    clearTimeout(expires);
    body.replaceChildren();
    render(state);
  } catch (error) {
    feedback.textContent = error.message;
    if (!body.childElementCount) forget();
  } finally {
    busy = false;
    body.inert = false;
  }
}

function render(s) {
  const sync = (args = {}) => perform("sync", args);
  if (!s.active) {
    el(
      "p",
      "Run the local test relay before pairing. Settings are encrypted before upload. Cookies, identity seeds, proxy credentials and coordinates stay on this device.",
    );
    const name = field("Profile nickname");
    name.maxLength = 48;
    el("h4", "Create a group");
    el(
      "p",
      "Select permanent containers to share their names, colors and icons. You can add more later.",
    );
    const boxes = s.available.map((c) => [c.id, tick(c.name)]);
    el("h4", "Optional settings");
    el(
      "p",
      "Every group member can read these categories. Choose them when creating the group. Opening pages and routing rules can reveal private URLs.",
    );
    const options = ["region", "pages", "rules"].map((k) => [k, tick(labels[k])]);
    const selected = (items) => items.filter(([, box]) => box.checked).map(([id]) => id);
    button(
      "Create group",
      () =>
        perform("create", {
          name: name.value,
          selected: selected(boxes),
          categories: selected(options),
        }),
      body,
      true,
    );
    el("h4", "Join a group");
    const code = field("Paste the invitation from the owner profile", "textarea");
    const file = field("Or open an invitation QR image");
    file.type = "file";
    file.accept = "image/png,image/jpeg,image/gif";
    file.addEventListener("change", async () => {
      try {
        const image = file.files[0];
        if (!image || image.size > 4000000 || !file.accept.split(",").includes(image.type)) {
          throw new Error("Use a PNG, JPEG or GIF under 4 MB.");
        }
        const bitmap = await createImageBitmap(image);
        try {
          if (bitmap.width * bitmap.height > 12000000)
            throw new Error("Crop the image to the QR code.");
          const canvas = document.createElement("canvas");
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          const context = canvas.getContext("2d");
          context.drawImage(bitmap, 0, 0);
          const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
          const { default: decode } = await import("./sync-qr-reader.mjs");
          const match = decode(pixels.data, canvas.width, canvas.height);
          if (!match || match.data.length > 2048) throw new Error("No usable invitation found.");
          code.value = match.data;
          feedback.textContent = "QR code read locally. Choose Join group to continue.";
        } finally {
          bitmap.close();
        }
      } catch (error) {
        feedback.textContent = error.message;
      }
    });
    button("Join group", () => perform("join", { name: name.value, code: code.value }));
    el(
      "p",
      "Keep a separate encrypted backup in Containers & backups. If you lose the owner profile, create a new group from a trusted local copy.",
    );
    return;
  }
  if (s.waiting) {
    el("h4", "Waiting for approval");
    el("p", "Compare these words on both profiles before approving. If they differ, cancel.");
    const words = el("code", s.waiting);
    button("Check approval", () => sync());
    const poll = setInterval(async () => {
      if (!words.isConnected) {
        clearInterval(poll);
        return;
      }
      if (busy) return;
      const latest = await run("status");
      if (!latest.waiting || Date.now() > s.until) {
        clearInterval(poll);
        if (!latest.waiting) perform("status");
      }
    }, 2000);
    if (Date.now() > s.until)
      el("p", "This invitation expired. Check approval or cancel and request a new invitation.");
    el("p", "To withdraw a pending request, also reject it on the owner profile.");
    button("Disconnect locally", () => perform("forget"));
    return;
  }
  const row = line(
    s.paused
      ? "Paused"
      : s.synced
        ? "Last synced " + new Date(s.synced).toLocaleString()
        : "Ready to sync",
  );
  button(s.paused ? "Resume" : "Pause", () => perform("pause"), row);
  if (s.pendingEdits) el("p", s.pendingEdits + " container(s) with local changes");
  if (!s.paused) button("Sync now", () => sync(), row, true);
  el("p", ["Name, color and icon", ...(s.categories ?? []).map((k) => labels[k])].join(" · "));
  if (s.paused) {
    forget();
    return;
  }
  if (s.invitation) {
    el("h4", "One-use invitation");
    el("p", "Paste this code in the other profile within five minutes. Keep it private.");
    const code = field("Invitation", "textarea");
    code.readOnly = true;
    code.value = s.invitation;
    button("Select code", () => code.select());
    const image = el("img");
    image.alt = "Pairing invitation";
    const symbol = qr(0, "M");
    symbol.addData(s.invitation);
    symbol.make();
    image.src = symbol.createDataURL(4);
    button("Check for request", () => sync());
    button("Cancel invitation", () => perform("cancel"));
    expires = setTimeout(() => perform("status"), 300000);
  }
  if (s.pending) {
    const p = s.pending;
    el("h4", "Pair " + p.name + "?");
    el("p", "Approve only if every word matches the other screen.");
    el("code", p.words);
    button("Words match · Approve", () => sync({ approve: p.id }), body, true);
    button("Reject", () => perform("cancel"));
  }
  el("h4", "Profiles");
  for (const id of s.members ?? []) {
    const profile = line(
      (s.names?.[id] || id.slice(0, 8)) +
        (id === s.me ? " · This profile" : "") +
        (id === s.group ? " · Owner" : ""),
    );
    if (s.owner && id !== s.me)
      confirmAction(
        "Remove",
        "Revoke future access? Already downloaded data stays on that device.",
        () => sync({ remove: id }),
        profile,
      );
  }
  if (s.owner && !s.invitation && !s.pending) button("Add device", () => perform("invite"));
  el("h4", "Shared containers");
  for (const item of s.linked)
    confirmAction(
      "Stop sharing",
      "Unlink this container across the group? Local containers are preserved.",
      () => sync({ unlink: item.key }),
      line(item.name),
    );
  const free = s.available.filter((c) => !s.linked.some((l) => l.id === c.id));
  for (const c of free) button("Share", () => sync({ share: c.id }), line(c.name));
  for (const item of s.review) {
    const args = { key: item.key, revision: s.revision };
    el("h4", "Review " + item.remote.name);
    if (!item.conflicts) {
      el("code", JSON.stringify(item.remote, null, 2));
      el(
        "p",
        "Check local network settings first. Linking applies incoming settings to the selected container. Site rules and opening pages require separate review.",
      );
      button("Create separate container", () => sync({ ...args, link: "new" }));
      for (const c of free)
        confirmAction("Link to " + c.name, "Apply these settings to " + c.name + "?", () =>
          sync({ ...args, link: c.id }),
        );
      button("Skip", () => sync({ ...args, skip: true }));
    } else {
      const picks = {};
      for (const conflict of item.conflicts) {
        const select = el("select", undefined, line(labels[conflict.key]));
        select.setAttribute("aria-label", labels[conflict.key]);
        select.add(new Option("Choose a value", ""));
        for (const choice of ["local", "remote"]) {
          const title = choice === "local" ? "Local" : "Group";
          el("code", title + "  " + JSON.stringify(conflict[choice]));
          select.add(new Option(title, choice));
        }
        picks[conflict.key] = select;
      }
      el(
        "p",
        "Keeping local values updates the group. Check the local proxy before accepting site rules.",
      );
      button("Apply choices", () => {
        if (Object.values(picks).some((select) => !select.value)) {
          feedback.textContent = "Choose a value for every field.";
          return;
        }
        sync({
          ...args,
          choices: Object.fromEntries(
            Object.entries(picks).map(([key, select]) => [key, select.value]),
          ),
        });
      });
    }
  }
  el("h4", "Disconnect");
  if (s.owner)
    confirmAction(
      "Delete server data",
      "Delete the entire group and all invitations? Local containers on all devices will remain.",
      () => perform("delete"),
    );
  else confirmAction("Leave group", "Disconnect and keep your local settings?", () => perform("leave"));
  forget();
}
perform("status");
