import { t, localize, send, el, PALETTE } from "../shared/ui.js";

const $ = (id) => document.getElementById(id);
let data = null;
let selectedAccount = null;
let newColor = null;
let labelsSig = "";

function showError(e) {
  const msg = String(e?.message || e);
  $("error").textContent = msg === "missing_credentials" ? t("errMissingCredentials") : msg;
  $("error").hidden = false;
}

async function run(fn) {
  $("error").hidden = true;
  try {
    await fn();
  } catch (e) {
    showError(e);
  }
  await refresh();
}

// ------------------------------------------------------------------- paleta

function openPalette(anchor, onPick) {
  const pal = $("palette");
  pal.replaceChildren(
    ...PALETTE.map((c) =>
      el("button", { type: "button", title: c, style: { background: c }, onclick: () => pick(c) })
    ),
    el("button", { type: "button", class: "none", onclick: () => pick(null) }, t("optNoColor"))
  );
  const pick = (c) => {
    pal.hidden = true;
    onPick(c);
  };
  const r = anchor.getBoundingClientRect();
  pal.style.left = `${r.left + window.scrollX}px`;
  pal.style.top = `${r.bottom + window.scrollY + 6}px`;
  pal.hidden = false;
}

document.addEventListener("click", (e) => {
  if (!e.target.closest(".palette, .swatch")) $("palette").hidden = true;
});

// ------------------------------------------------------------------ cuentas

function statusText(a) {
  if (!a.connected) return t("statusDisconnected");
  if (a.needsReauth) return t("statusReauth");
  const s = a.status;
  if (s.error) return t("statusError", [s.error]);
  if (s.phase === "labels") return t("statusLabels");
  if (s.phase === "listing") return t("statusListing", [String(s.done), String(s.total)]);
  if (s.phase === "fetching") return t("statusFetching", [String(s.done), String(s.total)]);
  if (s.phase === "applying") return t("statusApplying", [String(s.done), String(s.total)]);
  if (!a.lastSync) return t("statusPending");
  return t("statusSynced", [new Date(a.lastSync).toLocaleTimeString()]);
}

/** Resumen de lo sincronizado, para saber si las etiquetas llegan a Thunderbird. */
function statsNode(a) {
  const s = a.stats;
  if (!a.connected || !s || !a.lastSync) return null;
  const lines = [t("statsGmail", [String(s.gmail)])];
  if (s.applied) lines.push(t("statsApplied", [String(s.matched), String(s.scanned), String(s.folders)]));
  if (s.noId) lines.push(t("statsNoId", [String(s.noId)]));
  const nodes = [el("div", { class: "muted" }, lines.join(" · "))];
  if (s.failed) nodes.push(el("div", { class: "error" }, t("statsFailed", [String(s.failed), s.error || ""])));
  return el("div", {}, ...nodes);
}

let accountsSig = "";
function renderAccounts() {
  const box = $("accounts");
  // Solo se redibuja si algo cambió, para no pisar un clic en curso.
  const sig = JSON.stringify(data.accounts.map(({ labels, ...rest }) => rest));
  if (sig === accountsSig) return;
  accountsSig = sig;
  if (!data.accounts.length) {
    box.replaceChildren(el("p", { class: "muted" }, t("optNoAccounts")));
    return;
  }
  box.replaceChildren(
    ...data.accounts.map((a) => {
      const busy = a.status.phase !== "idle";
      const actions = a.connected
        ? [
            el("button", { disabled: busy, onclick: () => run(() => send("sync", { accountId: a.id })) }, t("syncNow")),
            a.needsReauth
              ? el("button", { class: "primary", onclick: () => connect(a) }, t("reconnect"))
              : null,
            el("button", { class: "danger", onclick: () => disconnect(a) }, t("disconnect")),
          ]
        : [el("button", { class: "primary", onclick: () => connect(a) }, t("connect"))];
      const who = a.connected && a.gmailEmail && a.gmailEmail.toLowerCase() !== a.email.toLowerCase()
        ? `${a.email} → ${a.gmailEmail}`
        : a.email;
      return el(
        "div",
        { class: "account" },
        el("div", { class: "info" },
          el("div", { class: "name" }, a.name),
          el("div", { class: "muted" }, who),
          el("div", { class: a.status.error || a.needsReauth ? "error" : "muted" }, statusText(a)),
          statsNode(a)
        ),
        el("div", { class: "actions" }, ...actions)
      );
    })
  );
}

const connect = (a) => run(() => send("connect", { accountId: a.id, loginHint: a.email }));

function disconnect(a) {
  if (!confirm(t("confirmDisconnect", [a.name]))) return;
  run(() => send("disconnect", { accountId: a.id }));
}

// ---------------------------------------------------------------- etiquetas

function paintSwatch(node, bg) {
  node.style.background = bg || "";
}

function renderLabels(force = false) {
  const connected = data.accounts.filter((a) => a.connected);
  $("labelsSection").hidden = !connected.length;
  if (!connected.length) return;
  if (!connected.some((a) => a.id === selectedAccount)) selectedAccount = connected[0].id;

  const select = $("accountSelect");
  select.hidden = connected.length < 2;
  select.replaceChildren(
    ...connected.map((a) => el("option", { value: a.id, selected: a.id === selectedAccount }, a.name))
  );

  const account = connected.find((a) => a.id === selectedAccount);
  const sig = JSON.stringify([selectedAccount, account.labels]);
  // No se redibuja mientras se edita un nombre, para no perder lo escrito.
  if (!force && (sig === labelsSig || $("labels").contains(document.activeElement))) return;
  labelsSig = sig;

  if (!account.labels.length) {
    $("labels").replaceChildren(el("p", { class: "muted" }, t("optNoLabels")));
    return;
  }
  $("labels").replaceChildren(
    ...account.labels.map((label) => {
      const bg = label.color?.backgroundColor || null;
      const swatch = el("button", {
        type: "button",
        class: "swatch",
        title: t("optColor"),
        onclick: () =>
          openPalette(swatch, (c) =>
            run(() => send("updateLabel", { accountId: account.id, labelId: label.id, bg: c }))
          ),
      });
      paintSwatch(swatch, bg);
      const input = el("input", { type: "text", value: label.name, spellcheck: false });
      const rename = () => {
        const name = input.value.trim();
        if (!name || name === label.name) {
          input.value = label.name;
          return;
        }
        labelsSig = "";
        run(() => send("updateLabel", { accountId: account.id, labelId: label.id, name }));
      };
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") input.blur();
        if (e.key === "Escape") {
          input.value = label.name;
          input.blur();
        }
      });
      input.addEventListener("blur", rename);
      return el(
        "div",
        { class: "label" },
        swatch,
        input,
        el("span", { class: "count muted", title: t("optCountTitle") }, String(label.count)),
        el(
          "button",
          {
            type: "button",
            class: "danger",
            onclick: () => {
              if (!confirm(t("confirmDelete", [label.name]))) return;
              run(() => send("deleteLabel", { accountId: account.id, labelId: label.id }));
            },
          },
          t("delete")
        )
      );
    })
  );
}

// ------------------------------------------------------------------ general

/** Con cliente integrado, las credenciales propias quedan como opción avanzada. */
function renderCredentials() {
  const own = !!(data.settings.clientId && data.settings.clientSecret);
  $("credHelp").textContent = data.builtin ? t("optCredentialsHelpBuiltin") : t("optCredentialsHelp");
  if (!data.builtin || own) $("credSection").hidden = false;
  $("ownClientRow").hidden = !$("credSection").hidden;
  $("needCreds").hidden = data.builtin || own;
}

function fillForms() {
  const s = data.settings;
  $("clientId").value = s.clientId;
  $("clientSecret").value = s.clientSecret;
  $("syncMinutes").value = s.syncMinutes;
  $("maxPerLabel").value = s.maxPerLabel;
  $("pushNativeTags").checked = s.pushNativeTags;
}

async function refresh() {
  data = await send("overview");
  renderCredentials();
  renderAccounts();
  renderLabels();
}

function flash(node) {
  node.textContent = t("saved");
  setTimeout(() => (node.textContent = ""), 2000);
}

$("credentials").addEventListener("submit", (e) => {
  e.preventDefault();
  run(async () => {
    await send("saveSettings", {
      settings: { clientId: $("clientId").value, clientSecret: $("clientSecret").value },
    });
    flash($("credSaved"));
  });
});

$("settings").addEventListener("submit", (e) => {
  e.preventDefault();
  run(async () => {
    await send("saveSettings", {
      settings: {
        syncMinutes: $("syncMinutes").value,
        maxPerLabel: $("maxPerLabel").value,
        pushNativeTags: $("pushNativeTags").checked,
      },
    });
    flash($("settingsSaved"));
  });
});

$("showCreds").addEventListener("click", () => {
  $("credSection").hidden = false;
  $("ownClientRow").hidden = true;
  $("clientId").focus();
});

$("accountSelect").addEventListener("change", (e) => {
  selectedAccount = e.target.value;
  renderLabels(true);
});

$("newColor").addEventListener("click", () =>
  openPalette($("newColor"), (c) => {
    newColor = c;
    paintSwatch($("newColor"), c);
  })
);

$("newLabel").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("newName").value.trim();
  if (!name) return;
  run(async () => {
    await send("createLabel", { accountId: selectedAccount, name, bg: newColor });
    $("newName").value = "";
  });
});

localize();
(async () => {
  try {
    await refresh();
    fillForms();
  } catch (e) {
    showError(e);
  }
  // El progreso de la sincronización se consulta periódicamente.
  setInterval(() => refresh().catch(() => {}), 2000);
})();
