import * as engine from "./src/engine.js";

const t = (key, subs) => messenger.i18n.getMessage(key, subs);
const MENU_ROOT = "tt-root";
const MAX_MENU_MESSAGES = 500;

// ------------------------------------------------------------------- alarmas

async function ensureAlarm() {
  await engine.load();
  const period = engine.getSettings().syncMinutes;
  const existing = await messenger.alarms.get("sync");
  if (!existing || existing.periodInMinutes !== period) {
    messenger.alarms.create("sync", { delayInMinutes: 0.1, periodInMinutes: period });
  }
}

messenger.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "sync") engine.syncAll();
});

// --------------------------------------------------------- menú contextual

const menuId = (accountId, labelId) => `l|${accountId}|${labelId}`;

async function ensureMenus(force = false) {
  await engine.load();
  const items = engine
    .connectedAccounts()
    .flatMap((id) => engine.labelsOf(id).map((l) => [menuId(id, l.id), l.name]));
  const sig = JSON.stringify(items);
  const stored = await messenger.storage.session.get("menuSig");
  if (!force && stored.menuSig === sig) return;

  await messenger.menus.removeAll();
  messenger.menus.create({ id: MENU_ROOT, title: t("menuRoot"), contexts: ["message_list"] });
  for (const [id, name] of items) {
    messenger.menus.create({
      id,
      parentId: MENU_ROOT,
      type: "checkbox",
      title: name.replace(/&/g, "&&"),
      contexts: ["message_list"],
    });
  }
  if (items.length) {
    messenger.menus.create({ id: "tt-sep", parentId: MENU_ROOT, type: "separator", contexts: ["message_list"] });
  }
  messenger.menus.create({ id: "tt-manage", parentId: MENU_ROOT, title: t("manageLabels"), contexts: ["message_list"] });
  await messenger.storage.session.set({ menuSig: sig });
}

// Etiquetas con nombre en las tarjetas de la lista (API privilegiada, opcional).
async function pushCardLabels() {
  try {
    await engine.load();
    await messenger.ThunderTagsCards?.setLabels(engine.tagLabels());
  } catch (e) {
    console.warn("Thunder Tags: tarjetas no disponibles", e);
  }
}
const rescanCards = () => setTimeout(() => messenger.ThunderTagsCards?.rescan().catch(() => {}), 1500);
messenger.tabs.onCreated.addListener(rescanCards);
messenger.windows.onCreated.addListener(rescanCards);

engine.onLabelsChanged(() => {
  ensureMenus().catch(console.error);
  pushCardLabels();
});

// Avisa a los correos abiertos para que repinten su franja de etiquetas.
engine.onMessagesChanged(async () => {
  for (const tab of await messenger.tabs.query({})) {
    messenger.tabs.sendMessage(tab.id, { cmd: "labelsChanged" }).catch(() => {});
  }
});

async function selectedFromMenu(info) {
  const msgs = [];
  if (!info.selectedMessages) return msgs;
  for await (const m of engine.drain(info.selectedMessages)) {
    msgs.push(m);
    if (msgs.length >= MAX_MENU_MESSAGES) break;
  }
  return msgs;
}

let shownSeq = 0;
messenger.menus.onShown.addListener(async (info) => {
  if (!info.contexts.includes("message_list")) return;
  const seq = ++shownSeq;
  const state = await engine.stateFor(await selectedFromMenu(info));
  if (seq !== shownSeq) return;
  const updates = [];
  for (const accountId of engine.connectedAccounts()) {
    const active = state.connected && accountId === state.accountId;
    const byId = new Map(active ? state.labels.map((l) => [l.id, l]) : []);
    for (const l of engine.labelsOf(accountId)) {
      updates.push(
        messenger.menus.update(menuId(accountId, l.id), {
          visible: active,
          checked: byId.get(l.id)?.state === "all",
        })
      );
    }
  }
  await Promise.all(updates);
  if (seq === shownSeq) messenger.menus.refresh();
});

messenger.menus.onClicked.addListener(async (info) => {
  if (info.menuItemId === "tt-manage") return messenger.runtime.openOptionsPage();
  const [kind, accountId, labelId] = String(info.menuItemId).split("|");
  if (kind !== "l") return;
  const msgs = (await selectedFromMenu(info)).filter((m) => m.folder?.accountId === accountId);
  try {
    await engine.modifyMessages(accountId, msgs, info.checked ? [labelId] : [], info.checked ? [] : [labelId]);
  } catch (e) {
    console.error("Thunder Tags:", e);
  }
});

// ------------------------------------------------------- eventos del correo

messenger.messages.onUpdated.addListener((msg, changed, old) => {
  engine.onNativeTagChange(msg, changed, old).catch((e) => console.error("Thunder Tags:", e));
});

messenger.messages.onNewMailReceived.addListener((folder, list) => {
  engine.onNewMail(folder, list).catch((e) => console.error("Thunder Tags:", e));
}, true);

messenger.mailTabs.onDisplayedFolderChanged.addListener((tab, folder) => {
  engine.onFolderDisplayed(folder).catch((e) => console.error("Thunder Tags:", e));
});

// -------------------------------------------- mensajes de la interfaz propia

const getMessages = (ids) => Promise.all(ids.map((id) => messenger.messages.get(id)));

const commands = {
  overview: () => engine.overview(),
  saveSettings: async ({ settings }) => {
    await engine.saveSettings(settings);
    await ensureAlarm();
  },
  connect: ({ accountId, loginHint }) => engine.connect(accountId, loginHint),
  disconnect: ({ accountId }) => engine.disconnect(accountId),
  sync: ({ accountId }) => {
    engine.syncAccount(accountId, { force: true }).catch(() => {});
  },
  createLabel: async ({ accountId, name, bg }) => ({ label: await engine.createLabel(accountId, name, bg) }),
  updateLabel: ({ accountId, labelId, name, bg }) => engine.updateLabel(accountId, labelId, { name, bg }),
  deleteLabel: ({ accountId, labelId }) => engine.deleteLabel(accountId, labelId),
  state: async ({ messageIds }) => {
    const msgs = await getMessages(messageIds);
    // Con pocos mensajes se pregunta a Gmail su estado actual.
    if (msgs.length <= 5) await engine.refreshMessages(msgs).catch((e) => console.warn("Thunder Tags:", e));
    return engine.stateFor(msgs);
  },
  // Etiquetas del correo que se está mostrando en la pestaña que pregunta.
  displayedLabels: async (_msg, sender) => {
    const tabId = sender?.tab?.id;
    if (tabId == null) return { labels: [] };
    const shown = (await messenger.messageDisplay.getDisplayedMessages(tabId)).messages || [];
    if (shown.length !== 1) return { labels: [] };
    await engine.refreshMessages(shown).catch((e) => console.warn("Thunder Tags:", e));
    const state = await engine.stateFor(shown);
    return { labels: (state.labels || []).filter((l) => l.state === "all") };
  },
  setLabel: async ({ accountId, messageIds, labelId, on }) => {
    const msgs = (await getMessages(messageIds)).filter((m) => m.folder?.accountId === accountId);
    const res = await engine.modifyMessages(accountId, msgs, on ? [labelId] : [], on ? [] : [labelId]);
    return { ...res, ...(await engine.stateFor(await getMessages(messageIds))) };
  },
};

messenger.runtime.onMessage.addListener((msg, sender) => {
  const fn = commands[msg?.cmd];
  if (!fn) return undefined;
  return Promise.resolve()
    .then(() => fn(msg, sender))
    .then(
      (res) => ({ ok: true, ...(res || {}) }),
      (e) => ({ ok: false, error: String(e?.message || e) })
    );
});

// ------------------------------------------------------------------- arranque

// Tras instalar o actualizar, si aún no hay ninguna cuenta conectada se abre
// la página de opciones para que el usuario pueda conectarla.
messenger.runtime.onInstalled.addListener(async ({ reason }) => {
  ensureMenus(true).catch(console.error);
  if (reason !== "install" && reason !== "update") return;
  await engine.load();
  if (!engine.connectedAccounts().length) messenger.runtime.openOptionsPage();
});

ensureAlarm().catch(console.error);
ensureMenus().catch(console.error);
pushCardLabels();
// Al arrancar (o al despertar el script de fondo) se retoma la sincronización
// si la última es más antigua que el intervalo configurado.
engine
  .load()
  .then(() => engine.syncAll({ minAgeMs: engine.getSettings().syncMinutes * 60000 }))
  .catch(console.error);
