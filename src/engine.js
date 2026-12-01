// Motor de sincronización: mantiene una caché de "mensaje de Gmail → etiquetas"
// y la refleja en Thunderbird como etiquetas (tags) nativas, que son las que
// se ven en la lista de mensajes y en la cabecera del correo.

import { Gmail } from "./gmail.js";
import * as oauth from "./oauth.js";
import { BUILTIN } from "./credentials.js";

/** Prefijo de las claves de las etiquetas de Thunderbird que gestiona la extensión. */
export const PREFIX = "gml_";
const NO_COLOR = "#808080";
const DEFAULTS = {
  clientId: "",
  clientSecret: "",
  syncMinutes: 5,
  maxPerLabel: 1000,
  pushNativeTags: true,
};

const S = {
  settings: { ...DEFAULTS },
  auth: {}, // accountId → { refreshToken, accessToken, expiresAt, email, needsReauth }
  tagMap: {}, // nombre de etiqueta de Gmail → clave de etiqueta de Thunderbird
  caches: new Map(), // accountId → { labels, msgs: { gid: [messageId, [labelIds]] }, lastSync, rev, pendingFull }
  index: new Map(), // accountId → { mids: Map<messageId, Set<gid>>, labels: Map<labelId, label> }
  status: new Map(), // accountId → { phase, done, total, error }
};

/** Credenciales OAuth en uso: las del usuario si las indicó; si no, las integradas. */
const hasOwnClient = () => !!(S.settings.clientId && S.settings.clientSecret);
const creds = () => (hasOwnClient() ? S.settings : BUILTIN);

const listeners = { labelsChanged: () => {}, messagesChanged: () => {} };
export function onLabelsChanged(fn) {
  listeners.labelsChanged = fn;
}
export function onMessagesChanged(fn) {
  listeners.messagesChanged = fn;
}

/** Valor que marca en la caché un mensaje de Gmail sin cabecera Message-ID. */
const NO_MID = "-";
const withTimeout = (promise, ms) =>
  Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);

// ---------------------------------------------------------------- utilidades

const sameSet = (arr, set) => arr.length === set.size && arr.every((x) => set.has(x));

async function pool(items, size, fn) {
  let i = 0;
  const worker = async () => {
    while (i < items.length) await fn(items[i++]);
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
}

/** Recorre todas las páginas de una MessageList. */
export async function* drain(first) {
  let page = await first;
  while (page) {
    for (const m of page.messages || []) yield m;
    if (!page.id) break;
    page = await messenger.messages.continueList(page.id);
  }
}

/** Evita que Thunderbird suspenda el script de fondo durante un trabajo largo. */
async function keepAlive(fn) {
  const timer = setInterval(() => messenger.runtime.getPlatformInfo(), 20000);
  try {
    return await fn();
  } finally {
    clearInterval(timer);
  }
}

function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

/** Thunderbird solo admite un color por etiqueta: elige el más legible. */
function tagColor(label) {
  const bg = label.color?.backgroundColor;
  const fg = label.color?.textColor;
  if (!bg) return NO_COLOR;
  if (luminance(bg) > 0.72 && fg && luminance(fg) < 0.6) return fg;
  return bg;
}

function tagKeyFor(name) {
  let h = 0x811c9dc5;
  for (const ch of new TextEncoder().encode(name)) {
    h ^= ch;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const slug = name
    .normalize("NFD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 20);
  return `${PREFIX}${slug ? slug + "_" : ""}${h.toString(16).padStart(8, "0")}`;
}

const pickLabel = (l) => ({
  id: l.id,
  name: l.name,
  color: l.color ? { backgroundColor: l.color.backgroundColor, textColor: l.color.textColor } : null,
  labelListVisibility: l.labelListVisibility,
  messageListVisibility: l.messageListVisibility,
});

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

// -------------------------------------------------------------------- estado

let loading = null;
export function load() {
  loading ??= (async () => {
    const d = await messenger.storage.local.get(["settings", "auth", "tagMap"]);
    Object.assign(S.settings, d.settings);
    S.auth = d.auth || {};
    S.tagMap = d.tagMap || {};
    const ids = Object.keys(S.auth);
    const c = ids.length ? await messenger.storage.local.get(ids.map((id) => "cache:" + id)) : {};
    for (const id of ids) {
      S.caches.set(id, newCache(c["cache:" + id]));
      reindex(id);
    }
  })();
  return loading;
}

const newCache = (obj) => ({
  labels: [],
  msgs: {},
  lastSync: 0,
  rev: 0,
  pendingFull: false,
  ...obj,
});

function reindex(accountId) {
  const c = S.caches.get(accountId);
  const mids = new Map();
  for (const [gid, [mid]] of Object.entries(c.msgs)) {
    if (!mid || mid === NO_MID) continue;
    if (!mids.has(mid)) mids.set(mid, new Set());
    mids.get(mid).add(gid);
  }
  S.index.set(accountId, { mids, labels: new Map(c.labels.map((l) => [l.id, l])) });
}

const saveCache = (id) => messenger.storage.local.set({ ["cache:" + id]: S.caches.get(id) });
const saveAuth = () => messenger.storage.local.set({ auth: S.auth });
const saveTagMap = () => messenger.storage.local.set({ tagMap: S.tagMap });

function setStatus(accountId, patch) {
  S.status.set(accountId, { phase: "idle", done: 0, total: 0, error: "", ...patch });
}

export const isConnected = (accountId) => !!S.auth[accountId];
export const labelsOf = (accountId) => S.caches.get(accountId)?.labels || [];
export const connectedAccounts = () => Object.keys(S.auth);

const refreshing = new Map();
async function getToken(accountId, force) {
  const a = S.auth[accountId];
  if (!a) throw new Error("Account not connected");
  if (!force && a.accessToken && a.expiresAt > Date.now() + 60000) return a.accessToken;
  if (!refreshing.has(accountId)) {
    refreshing.set(
      accountId,
      (async () => {
        try {
          const t = await oauth.refresh(creds(), a.refreshToken);
          a.accessToken = t.accessToken;
          a.expiresAt = t.expiresAt;
          if (t.refreshToken) a.refreshToken = t.refreshToken;
          a.needsReauth = false;
        } catch (e) {
          if (e.code === "invalid_grant") a.needsReauth = true;
          throw e;
        } finally {
          await saveAuth();
          refreshing.delete(accountId);
        }
      })()
    );
  }
  await refreshing.get(accountId);
  return a.accessToken;
}

// Un cliente por cuenta, para que todas sus peticiones compartan el limitador.
const clients = new Map();
function api(accountId) {
  if (!clients.has(accountId)) clients.set(accountId, new Gmail((force) => getToken(accountId, force)));
  return clients.get(accountId);
}

/** Mensajes más recientes primero (los ids de Gmail crecen con el tiempo). */
const newestFirst = (a, b) => b.length - a.length || (b > a ? 1 : b < a ? -1 : 0);

// ------------------------------------------------ etiquetas de Thunderbird

/** Claves de etiqueta de Thunderbird que debería tener un mensaje. */
function desiredKeys(accountId, mid) {
  const out = new Set();
  const ix = S.index.get(accountId);
  const gids = mid && ix?.mids.get(mid);
  if (!gids) return out;
  const c = S.caches.get(accountId);
  for (const gid of gids) {
    for (const lid of c.msgs[gid]?.[1] || []) {
      const key = S.tagMap[ix.labels.get(lid)?.name];
      if (key) out.add(key);
    }
  }
  return out;
}

/** Ids de etiquetas de Gmail que tiene un mensaje según la caché. */
function labelIdsOf(accountId, mid) {
  const out = new Set();
  const gids = mid && S.index.get(accountId)?.mids.get(mid);
  if (!gids) return out;
  const c = S.caches.get(accountId);
  for (const gid of gids) for (const lid of c.msgs[gid]?.[1] || []) out.add(lid);
  return out;
}

/** Crea, recolorea y elimina etiquetas de Thunderbird para igualar las de Gmail. */
async function ensureTags() {
  const wanted = new Map();
  for (const id of Object.keys(S.auth)) {
    for (const l of labelsOf(id)) if (!wanted.has(l.name)) wanted.set(l.name, tagColor(l));
  }
  const tags = await messenger.messages.tags.list();
  const byKey = new Map(tags.map((t) => [t.key, t]));
  const byTitle = new Map(tags.map((t) => [t.tag, t]));
  let dirty = false;

  for (const [name, color] of wanted) {
    let key = S.tagMap[name];
    let tag = key && byKey.get(key);
    if (!tag) {
      key = tagKeyFor(name);
      tag = byKey.get(key);
      if (!tag) {
        // Si el usuario ya tiene una etiqueta propia con ese nombre no se toca.
        let title = name;
        let clash = byTitle.get(title);
        if (clash && !clash.key.startsWith(PREFIX)) {
          title = `${name} (Gmail)`;
          clash = byTitle.get(title);
        }
        if (clash) {
          tag = clash;
          key = clash.key;
        } else {
          key = await messenger.messages.tags.create(key, title, color);
          tag = { key, tag: title, color };
          byKey.set(key, tag);
          byTitle.set(title, tag);
        }
      }
      S.tagMap[name] = key;
      dirty = true;
    }
    if (tag.color.toUpperCase() !== color.toUpperCase()) {
      await messenger.messages.tags.update(key, { color });
      tag.color = color;
    }
  }

  for (const [name, key] of Object.entries(S.tagMap)) {
    if (wanted.has(name)) continue;
    delete S.tagMap[name];
    dirty = true;
    if (key.startsWith(PREFIX) && !Object.values(S.tagMap).includes(key)) {
      await messenger.messages.tags.delete(key).catch(() => {});
    }
  }
  if (dirty) await saveTagMap();
}

/**
 * Tras renombrar una etiqueta en Gmail, renombra la de Thunderbird conservando
 * su clave para no tener que re-etiquetar los mensajes. Devuelve false si no
 * se pudo y hace falta un repaso completo.
 */
async function renameTag(accountId, oldName, newName) {
  const usedElsewhere = Object.keys(S.auth).some(
    (id) => id !== accountId && labelsOf(id).some((l) => l.name === oldName)
  );
  const key = S.tagMap[oldName];
  if (!key) return true;
  if (usedElsewhere || S.tagMap[newName] || !key.startsWith(PREFIX)) return false;
  const tags = await messenger.messages.tags.list();
  if (tags.some((t) => t.tag === newName)) return false;
  await messenger.messages.tags.update(key, { tag: newName });
  S.tagMap[newName] = key;
  delete S.tagMap[oldName];
  await saveTagMap();
  return true;
}

/** Sustituye la lista de etiquetas de una cuenta y ajusta las de Thunderbird. */
async function setLabels(accountId, labels) {
  const c = S.caches.get(accountId);
  const old = new Map(c.labels.map((l) => [l.id, l]));
  const before = JSON.stringify(c.labels);
  c.labels = [...labels].sort(byName);
  for (const l of c.labels) {
    const prev = old.get(l.id);
    if (prev && prev.name !== l.name && !(await renameTag(accountId, prev.name, l.name))) {
      c.pendingFull = true;
    }
  }
  reindex(accountId);
  await ensureTags();
  if (before !== JSON.stringify(c.labels)) {
    await saveCache(accountId);
    listeners.labelsChanged();
  }
}

/**
 * Ajusta las etiquetas gestionadas de un mensaje de Thunderbird.
 * Si se pasa `stats`, acumula en él el resultado.
 */
async function fixMessage(accountId, msg, stats) {
  const want = desiredKeys(accountId, msg.headerMessageId);
  const cur = msg.tags || [];
  const mine = cur.filter((k) => k.startsWith(PREFIX));
  if (stats && want.size) stats.matched++;
  if (sameSet(mine, want)) return false;
  try {
    await withTimeout(
      messenger.messages.update(msg.id, {
        tags: [...cur.filter((k) => !k.startsWith(PREFIX)), ...want],
      }),
      15000
    );
    if (stats) stats.updated++;
    return true;
  } catch (e) {
    console.warn("Thunder Tags: no se pudo etiquetar el mensaje", msg.id, e);
    if (stats) {
      stats.failed++;
      stats.error = String(e?.message || e);
    }
    return false;
  }
}

const folderSeen = new Map(); // folderId → rev de la caché con que se repasó

async function reconcileFolder(accountId, folder, stats) {
  if (!folder?.id || folder.isVirtual || folder.isUnified || folder.isTag || folder.isRoot) return;
  const c = S.caches.get(accountId);
  if (!c?.lastSync) return;
  const rev = c.rev;
  for await (const msg of drain(messenger.messages.list(folder.id))) {
    if (stats) stats.scanned++;
    await fixMessage(accountId, msg, stats);
  }
  folderSeen.set(folder.id, rev);
}

const reconciling = new Map();
/** Repasa todas las carpetas de la cuenta. Las llamadas simultáneas se agrupan. */
function reconcileAccount(accountId) {
  const state = reconciling.get(accountId);
  if (state) {
    state.again = true;
    return state.promise;
  }
  const entry = { again: false };
  entry.promise = keepAlive(async () => {
    try {
      do {
        entry.again = false;
        const account = await messenger.accounts.get(accountId, true);
        const stack = [...(account?.rootFolder?.subFolders || [])];
        const folders = [];
        while (stack.length) {
          const f = stack.pop();
          folders.push(f);
          stack.push(...(f.subFolders || []));
        }
        let done = 0;
        const stats = { folders: folders.length, scanned: 0, matched: 0, updated: 0, failed: 0, error: "" };
        for (const f of folders) {
          setStatus(accountId, { phase: "applying", done: done++, total: folders.length });
          try {
            await reconcileFolder(accountId, f, stats);
          } catch (e) {
            console.warn("Thunder Tags: carpeta no repasada", f.path, e);
            stats.failed++;
            stats.error = `${f.path}: ${e?.message || e}`;
          }
        }
        const c = S.caches.get(accountId);
        if (c) {
          c.pendingFull = false;
          c.stats = stats;
          await saveCache(accountId);
        }
        listeners.messagesChanged();
      } while (entry.again);
    } finally {
      reconciling.delete(accountId);
      setStatus(accountId, {});
    }
  });
  reconciling.set(accountId, entry);
  return entry.promise;
}

/** Lleva a Thunderbird los cambios de unos mensajes concretos. */
async function applyMids(accountId, mids) {
  const c = S.caches.get(accountId);
  if (!c) return;
  if (c.pendingFull || mids.size > 20) return reconcileAccount(accountId);
  for (const mid of mids) {
    if (!mid || mid === NO_MID) continue;
    try {
      const list = messenger.messages.query({ accountId, headerMessageId: mid });
      for await (const msg of drain(list)) await fixMessage(accountId, msg);
    } catch (e) {
      console.warn("Thunder Tags: búsqueda fallida", mid, e);
    }
  }
  if (mids.size) listeners.messagesChanged();
}

// ------------------------------------------------------------ sincronización

const syncing = new Map();

export function syncAccount(accountId, { force = false, minAgeMs = 30000 } = {}) {
  if (syncing.has(accountId)) return syncing.get(accountId);
  const p = keepAlive(async () => {
    await load();
    const c = S.caches.get(accountId);
    if (!c || !S.auth[accountId]) return;
    if (!force && Date.now() - c.lastSync < minAgeMs) return;
    try {
      await doSync(accountId, c);
    } catch (e) {
      console.error("Thunder Tags: error de sincronización", e);
      c.pendingFull = true;
      await saveCache(accountId);
      setStatus(accountId, { error: String(e.message || e) });
      throw e;
    }
  }).finally(() => syncing.delete(accountId));
  syncing.set(accountId, p);
  return p;
}

export async function syncAll(opts) {
  await load();
  for (const id of Object.keys(S.auth)) {
    await syncAccount(id, opts).catch(() => {});
  }
}

async function doSync(accountId, c) {
  const g = api(accountId);
  setStatus(accountId, { phase: "labels" });
  const labels = (await g.listLabels()).filter((l) => l.type === "user").map(pickLabel);
  await setLabels(accountId, labels);

  // 1. Qué mensajes tiene cada etiqueta (barato: solo ids).
  const lists = new Map();
  let listed = 0;
  setStatus(accountId, { phase: "listing", total: c.labels.length });
  await pool(c.labels, 4, async (l) => {
    lists.set(l.id, await g.listMessageIds(l.id, S.settings.maxPerLabel));
    setStatus(accountId, { phase: "listing", done: ++listed, total: c.labels.length });
  });

  const next = new Map(); // gid → Set<labelId>
  const add = (gid, lid) => {
    if (!next.has(gid)) next.set(gid, new Set());
    next.get(gid).add(lid);
  };
  for (const [lid, { ids }] of lists) for (const gid of ids) add(gid, lid);
  // Si una lista se cortó por el límite, lo que no llegó conserva su estado.
  for (const [gid, [, lids]] of Object.entries(c.msgs)) {
    for (const lid of lids) {
      const li = lists.get(lid);
      if (li?.truncated && !li.ids.has(gid)) add(gid, lid);
    }
  }

  // 2. Diferencias con la caché.
  const changed = new Set();
  const unknown = [];
  for (const [gid, set] of next) {
    const old = c.msgs[gid];
    // Sin Message-ID guardado (versiones anteriores) se vuelve a pedir.
    if (!old || !old[0]) unknown.push(gid);
    else if (!sameSet(old[1], set)) {
      old[1] = [...set];
      changed.add(old[0]);
    }
  }
  for (const gid of Object.keys(c.msgs)) {
    if (!next.has(gid)) {
      changed.add(c.msgs[gid][0]);
      delete c.msgs[gid];
    }
  }

  // Lo ya conocido queda utilizable desde este momento.
  const first = !c.lastSync;
  if (changed.size || first) c.rev++;
  if (first || !c.stats) c.pendingFull = true;
  c.lastSync = Date.now();
  reindex(accountId);
  await saveCache(accountId);

  // 3. Los mensajes nuevos necesitan su Message-ID para casarlos con
  //    Thunderbird. Se resuelven por tandas, los más recientes primero, y cada
  //    tanda se aplica enseguida a las carpetas que se están viendo.
  unknown.sort(newestFirst);
  const ix = S.index.get(accountId);
  const BATCH = 200;
  let done = 0;
  setStatus(accountId, { phase: "fetching", total: unknown.length });
  for (let i = 0; i < unknown.length; i += BATCH) {
    await pool(unknown.slice(i, i + BATCH), 6, async (gid) => {
      try {
        const mid = (await g.getMessageId(gid)) || NO_MID;
        c.msgs[gid] = [mid, [...next.get(gid)]];
        changed.add(mid);
        if (mid !== NO_MID) {
          if (!ix.mids.has(mid)) ix.mids.set(mid, new Set());
          ix.mids.get(mid).add(gid);
        }
      } catch (e) {
        if (e.status !== 404) throw e;
      }
      if (++done % 20 === 0) setStatus(accountId, { phase: "fetching", done, total: unknown.length });
    });
    c.rev++;
    c.pendingFull = true;
    await saveCache(accountId);
    setStatus(accountId, { phase: "fetching", done, total: unknown.length });
    await reconcileDisplayed(accountId).catch(() => {});
  }

  c.lastSync = Date.now();
  await saveCache(accountId);
  setStatus(accountId, {});
  if (changed.size || c.pendingFull) await applyMids(accountId, changed);
}

/** Repasa las carpetas que el usuario tiene a la vista en esta cuenta. */
async function reconcileDisplayed(accountId) {
  const seen = new Set();
  for (const tab of await messenger.mailTabs.query({})) {
    const folder = tab.displayedFolder;
    if (!folder || folder.accountId !== accountId || seen.has(folder.id)) continue;
    seen.add(folder.id);
    await reconcileFolder(accountId, folder);
  }
  listeners.messagesChanged();
}

/**
 * Pregunta a Gmail las etiquetas actuales de unos pocos mensajes (los que el
 * usuario tiene abiertos), sin esperar a la sincronización periódica.
 */
export async function refreshMessages(msgs) {
  await load();
  let changedAny = false;
  for (const msg of msgs) {
    const accountId = msg.folder?.accountId;
    const mid = msg.headerMessageId;
    const c = S.caches.get(accountId);
    const ix = S.index.get(accountId);
    if (!c || !ix || !mid || !ix.labels.size) continue;
    const g = api(accountId);
    let gids = [...(ix.mids.get(mid) || [])];
    if (!gids.length) gids = await g.findByMessageId(mid);
    let changed = false;
    for (const gid of gids) {
      let lids;
      try {
        lids = (await g.getLabelIds(gid)).filter((l) => ix.labels.has(l));
      } catch (e) {
        if (e.status !== 404) throw e;
        lids = [];
      }
      const old = c.msgs[gid]?.[1] || [];
      if (sameSet(old, new Set(lids))) continue;
      changed = true;
      if (lids.length) {
        c.msgs[gid] = [mid, lids];
        if (!ix.mids.has(mid)) ix.mids.set(mid, new Set());
        ix.mids.get(mid).add(gid);
      } else {
        delete c.msgs[gid];
        ix.mids.get(mid)?.delete(gid);
      }
    }
    if (changed) {
      changedAny = true;
      c.rev++;
      await saveCache(accountId);
      await fixMessage(accountId, msg);
    }
  }
  return changedAny;
}

// ----------------------------------------------------- cambios desde Thunderbird

/**
 * Añade o quita etiquetas de Gmail en mensajes de Thunderbird
 * (cabeceras de mensaje ya cargadas, todas de la misma cuenta).
 */
export async function modifyMessages(accountId, msgs, addIds, removeIds) {
  await load();
  const c = S.caches.get(accountId);
  if (!c) throw new Error("Account not connected");
  if (!addIds.length && !removeIds.length) return { notFound: 0 };
  const g = api(accountId);
  const ix = S.index.get(accountId);

  const gidToMid = new Map();
  let notFound = 0;
  const seen = new Set();
  const unique = msgs.filter((m) => m.headerMessageId && !seen.has(m.headerMessageId) && seen.add(m.headerMessageId));
  await pool(unique, 6, async (m) => {
    const mid = m.headerMessageId;
    let gids = ix.mids.get(mid);
    if (!gids?.size) gids = new Set(await g.findByMessageId(mid));
    if (!gids.size) notFound++;
    for (const gid of gids) gidToMid.set(gid, mid);
  });
  if (!gidToMid.size) return { notFound };

  await g.batchModify([...gidToMid.keys()], addIds, removeIds);

  for (const [gid, mid] of gidToMid) {
    const set = new Set(c.msgs[gid]?.[1] || []);
    addIds.forEach((l) => set.add(l));
    removeIds.forEach((l) => set.delete(l));
    if (set.size) {
      c.msgs[gid] = [mid, [...set]];
      if (!ix.mids.has(mid)) ix.mids.set(mid, new Set());
      ix.mids.get(mid).add(gid);
    } else {
      delete c.msgs[gid];
      ix.mids.get(mid)?.delete(gid);
    }
  }
  c.rev++;
  await saveCache(accountId);

  for (const m of msgs) await fixMessage(accountId, m);
  listeners.messagesChanged();
  // Las copias del mensaje en otras carpetas se ajustan en segundo plano.
  applyMids(accountId, new Set(gidToMid.values())).catch(() => {});
  return { notFound };
}

/** El usuario cambió etiquetas con la interfaz nativa de Thunderbird. */
export async function onNativeTagChange(msg, changed, old) {
  if (!changed?.tags) return;
  await load();
  if (!S.settings.pushNativeTags) return;
  const accountId = msg.folder?.accountId;
  const c = S.caches.get(accountId);
  if (!c?.lastSync) return;

  const mine = (list) => new Set((list || []).filter((k) => k.startsWith(PREFIX)));
  const now = mine(changed.tags);
  const before = old?.tags ? mine(old.tags) : null;
  const want = desiredKeys(accountId, msg.headerMessageId);
  const keyToLabel = new Map(c.labels.map((l) => [S.tagMap[l.name], l.id]));

  const add = [];
  const remove = [];
  for (const k of now) {
    if (!want.has(k) && (!before || !before.has(k)) && keyToLabel.has(k)) add.push(keyToLabel.get(k));
  }
  for (const k of want) {
    if (!now.has(k) && (!before || before.has(k)) && keyToLabel.has(k)) remove.push(keyToLabel.get(k));
  }
  if (!add.length && !remove.length) return;
  await modifyMessages(accountId, [{ ...msg, tags: changed.tags }], add, remove);
}

export async function onNewMail(folder, messageList) {
  await load();
  const accountId = folder?.accountId;
  if (!S.caches.get(accountId)?.lastSync) return;
  for await (const msg of drain(messageList)) await fixMessage(accountId, msg);
  // Los filtros de Gmail pueden haber etiquetado el correo recién llegado.
  syncAccount(accountId).catch(() => {});
}

export async function onFolderDisplayed(folder) {
  await load();
  const accountId = folder?.accountId;
  const c = S.caches.get(accountId);
  if (!c?.lastSync || folderSeen.get(folder.id) === c.rev) return;
  await reconcileFolder(accountId, folder);
}

// ------------------------------------------------------ gestión de etiquetas

const textFor = (bg) => (luminance(bg) > 0.6 ? "#000000" : "#ffffff");
const colorFor = (bg) => (bg ? { backgroundColor: bg, textColor: textFor(bg) } : null);

export async function createLabel(accountId, name, bg) {
  await load();
  name = name.trim();
  if (!name) throw new Error("Empty label name");
  const created = pickLabel(await api(accountId).createLabel(name, colorFor(bg)));
  await setLabels(accountId, [...labelsOf(accountId), created]);
  return created;
}

export async function updateLabel(accountId, labelId, { name, bg }) {
  await load();
  const g = api(accountId);
  const labels = labelsOf(accountId).map((l) => ({ ...l }));
  const label = labels.find((l) => l.id === labelId);
  if (!label) throw new Error("Label not found");
  const oldName = label.name;
  if (name != null && name.trim()) label.name = name.trim();
  if (bg !== undefined) label.color = colorFor(bg);
  await g.updateLabel(label);
  // Gmail no renombra las subetiquetas por API: se hace aquí.
  if (label.name !== oldName) {
    for (const child of labels) {
      if (child.name.startsWith(oldName + "/")) {
        child.name = label.name + child.name.slice(oldName.length);
        await g.updateLabel(child);
      }
    }
  }
  await setLabels(accountId, labels);
  if (S.caches.get(accountId).pendingFull) reconcileAccount(accountId).catch(() => {});
}

export async function deleteLabel(accountId, labelId) {
  await load();
  await api(accountId).deleteLabel(labelId);
  const c = S.caches.get(accountId);
  const changed = new Set();
  for (const [gid, entry] of Object.entries(c.msgs)) {
    if (!entry[1].includes(labelId)) continue;
    entry[1] = entry[1].filter((l) => l !== labelId);
    changed.add(entry[0]);
    if (!entry[1].length) delete c.msgs[gid];
  }
  c.rev++;
  await setLabels(accountId, c.labels.filter((l) => l.id !== labelId));
  await saveCache(accountId);
  applyMids(accountId, changed).catch(() => {});
}

// ----------------------------------------------------------- cuentas y ajustes

export async function connect(accountId, loginHint) {
  await load();
  if (!creds().clientId || !creds().clientSecret) throw new Error("missing_credentials");
  const t = await oauth.authorize(creds(), loginHint);
  if (!t.refreshToken) throw new Error("Google did not return a refresh token");
  S.auth[accountId] = { ...t, email: "", needsReauth: false };
  if (!S.caches.has(accountId)) {
    S.caches.set(accountId, newCache());
    reindex(accountId);
  }
  try {
    S.auth[accountId].email = (await api(accountId).profile()).emailAddress || "";
  } finally {
    await saveAuth();
    await saveCache(accountId);
  }
  setStatus(accountId, {});
  syncAccount(accountId, { force: true }).catch(() => {});
}

export async function disconnect(accountId) {
  await load();
  const a = S.auth[accountId];
  if (!a) return;
  await oauth.revoke(a.refreshToken);
  delete S.auth[accountId];
  S.caches.delete(accountId);
  S.index.delete(accountId);
  S.status.delete(accountId);
  await saveAuth();
  await messenger.storage.local.remove("cache:" + accountId);
  await ensureTags();
  listeners.labelsChanged();
}

export async function saveSettings(patch) {
  await load();
  const s = S.settings;
  if (patch.clientId != null) s.clientId = String(patch.clientId).trim();
  if (patch.clientSecret != null) s.clientSecret = String(patch.clientSecret).trim();
  if (patch.syncMinutes != null) s.syncMinutes = Math.max(1, Math.min(720, Number(patch.syncMinutes) || 5));
  if (patch.maxPerLabel != null) s.maxPerLabel = Math.max(0, Number(patch.maxPerLabel) || 0);
  if (patch.pushNativeTags != null) s.pushNativeTags = !!patch.pushNativeTags;
  await messenger.storage.local.set({ settings: s });
  return s;
}

export const getSettings = () => S.settings;

/** Nombre y colores de cada etiqueta gestionada, por clave de etiqueta de Thunderbird. */
export function tagLabels() {
  const out = new Map();
  for (const id of Object.keys(S.auth)) {
    for (const l of labelsOf(id)) {
      const key = S.tagMap[l.name];
      if (key && !out.has(key)) {
        out.set(key, { key, name: l.name, bg: l.color?.backgroundColor, fg: l.color?.textColor });
      }
    }
  }
  return [...out.values()];
}

/** Estado completo para la página de opciones. */
export async function overview() {
  await load();
  const accounts = (await messenger.accounts.list(false)).filter((a) => a.type === "imap");
  return {
    settings: S.settings,
    builtin: !!(BUILTIN.clientId && BUILTIN.clientSecret),
    accounts: accounts.map((a) => {
      const auth = S.auth[a.id];
      const c = S.caches.get(a.id);
      const counts = {};
      if (c) {
        for (const [, lids] of Object.values(c.msgs)) for (const l of lids) counts[l] = (counts[l] || 0) + 1;
      }
      return {
        id: a.id,
        name: a.name,
        email: a.identities?.[0]?.email || "",
        connected: !!auth,
        gmailEmail: auth?.email || "",
        needsReauth: !!auth?.needsReauth,
        lastSync: c?.lastSync || 0,
        stats: c
          ? {
              ...(c.stats || {}),
              gmail: S.index.get(a.id)?.mids.size || 0,
              noId: Object.values(c.msgs).filter(([mid]) => !mid || mid === NO_MID).length,
              applied: !!c.stats,
            }
          : null,
        status: S.status.get(a.id) || { phase: syncing.has(a.id) ? "labels" : "idle", done: 0, total: 0, error: "" },
        labels: (c?.labels || []).map((l) => ({ ...l, count: counts[l.id] || 0 })),
      };
    }),
  };
}

/** Estado de las etiquetas para un conjunto de mensajes (ventana emergente y menú). */
export async function stateFor(msgs) {
  await load();
  const accountId = msgs.find((m) => S.auth[m.folder?.accountId])?.folder.accountId
    ?? msgs[0]?.folder?.accountId;
  const own = msgs.filter((m) => m.folder?.accountId === accountId);
  if (!accountId || !S.auth[accountId]) return { accountId, connected: false, count: msgs.length, labels: [] };
  const sets = own.map((m) => labelIdsOf(accountId, m.headerMessageId));
  return {
    accountId,
    connected: true,
    synced: !!S.caches.get(accountId).lastSync,
    status: S.status.get(accountId) || { phase: "idle", done: 0, total: 0, error: "" },
    count: own.length,
    messageIds: own.map((m) => m.id),
    labels: labelsOf(accountId).map((l) => {
      const n = sets.filter((s) => s.has(l.id)).length;
      return { ...l, state: n === 0 ? "none" : n === sets.length ? "all" : "some" };
    }),
  };
}
