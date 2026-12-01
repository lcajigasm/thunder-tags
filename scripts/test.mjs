// Prueba de extremo a extremo del motor con un Gmail y un Thunderbird simulados.
import assert from "node:assert/strict";

// ----------------------------------------------------------- Gmail simulado
const gmail = {
  labels: [
    { id: "INBOX", name: "INBOX", type: "system" },
    { id: "Label_1", name: "⚠️ Pendiente", type: "user", color: { backgroundColor: "#fb4c2f", textColor: "#ffffff" } },
    { id: "Label_2", name: "🛟 Helpdesk", type: "user", color: { backgroundColor: "#2da2bb", textColor: "#ffffff" } },
    { id: "Label_3", name: "Sin color", type: "user" },
  ],
  // gid → { mid, header, labelIds }
  messages: {},
  calls: 0,
  failNext: 0,
};
for (let i = 1; i <= 450; i++) {
  gmail.messages[`18f${i.toString(16).padStart(5, "0")}`] = {
    mid: `msg${i}@example.com`,
    header: i % 2 ? "Message-ID" : "Message-Id",
    labelIds: ["INBOX", ...(i % 3 === 0 ? ["Label_1"] : []), ...(i % 5 === 0 ? ["Label_2"] : [])],
  };
}
const json = (status, body) => ({ ok: status < 400, status, statusText: String(status), text: async () => JSON.stringify(body) });

globalThis.fetch = async (url, opts = {}) => {
  gmail.calls++;
  const u = new URL(url);
  if (u.hostname === "oauth2.googleapis.com") {
    return { ok: true, status: 200, json: async () => ({ access_token: "tok", expires_in: 3600 }) };
  }
  if (gmail.failNext > 0) {
    gmail.failNext--;
    return json(429, { error: { message: "rate", errors: [{ reason: "rateLimitExceeded" }] } });
  }
  const path = u.pathname.replace("/gmail/v1/users/me/", "");
  const q = u.searchParams;
  if (path === "labels" && opts.method === "GET") return json(200, { labels: gmail.labels });
  if (path === "labels" && opts.method === "POST") {
    const body = JSON.parse(opts.body);
    const label = { id: `Label_${gmail.labels.length + 10}`, type: "user", ...body };
    gmail.labels.push(label);
    return json(200, label);
  }
  if (path === "messages" && opts.method === "GET") {
    let ids = Object.keys(gmail.messages).sort().reverse();
    if (q.get("labelIds")) ids = ids.filter((id) => gmail.messages[id].labelIds.includes(q.get("labelIds")));
    if (q.get("q")) {
      const mid = q.get("q").replace("rfc822msgid:", "");
      ids = ids.filter((id) => gmail.messages[id].mid === mid);
    }
    const start = Number(q.get("pageToken") || 0);
    const size = Math.min(Number(q.get("maxResults") || 100), 100); // páginas pequeñas para probar la paginación
    const page = ids.slice(start, start + size);
    return json(200, {
      messages: page.map((id) => ({ id })),
      ...(start + size < ids.length ? { nextPageToken: String(start + size) } : {}),
    });
  }
  if (path === "messages/batchModify") {
    const { ids, addLabelIds = [], removeLabelIds = [] } = JSON.parse(opts.body);
    for (const id of ids) {
      const m = gmail.messages[id];
      m.labelIds = [...new Set([...m.labelIds, ...addLabelIds])].filter((l) => !removeLabelIds.includes(l));
    }
    return json(204, null);
  }
  const m = path.match(/^messages\/(\w+)$/);
  if (m) {
    const msg = gmail.messages[m[1]];
    if (!msg) return json(404, { error: { message: "not found" } });
    if (q.get("format") === "minimal") return json(200, { labelIds: msg.labelIds });
    // El filtro de cabeceras simulado distingue mayúsculas, que es el peor caso.
    const wanted = q.get("metadataHeaders");
    const headers = [{ name: "Subject", value: "x" }, { name: msg.header, value: `<${msg.mid}>` }];
    return json(200, { payload: { headers: wanted ? headers.filter((h) => h.name === wanted) : headers } });
  }
  throw new Error(`fetch no simulado: ${opts.method} ${url}`);
};

// ----------------------------------------------------- Thunderbird simulado
const store = {};
const tags = [{ key: "$label1", tag: "Important", color: "#FF0000", ordinal: "" }];
const folder = { id: "account1://INBOX", accountId: "account1", path: "/INBOX" };
const tbMessages = [];
for (let i = 1; i <= 450; i++) {
  tbMessages.push({ id: i, headerMessageId: `msg${i}@example.com`, folder, tags: i === 1 ? ["$label1"] : [] });
}
const pageOf = (list) => ({ id: null, messages: list });

globalThis.messenger = {
  storage: {
    local: {
      get: async (keys) => Object.fromEntries([].concat(keys).filter((k) => k in store).map((k) => [k, structuredClone(store[k])])),
      set: async (obj) => Object.assign(store, structuredClone(obj)),
      remove: async (k) => delete store[k],
    },
  },
  runtime: { getPlatformInfo: async () => ({}) },
  identity: { getRedirectURL: () => "https://abc.extensions.allizom.org/" },
  accounts: {
    get: async () => ({ id: "account1", rootFolder: { id: "account1://", isRoot: true, subFolders: [folder] } }),
    list: async () => [{ id: "account1", name: "Cuenta", type: "imap", identities: [{ email: "a@example.com" }] }],
  },
  mailTabs: { query: async () => [{ displayedFolder: folder }] },
  messages: {
    list: async () => pageOf(tbMessages.map((m) => ({ ...m, tags: [...m.tags] }))),
    continueList: async () => pageOf([]),
    query: async ({ headerMessageId }) => pageOf(tbMessages.filter((m) => m.headerMessageId === headerMessageId).map((m) => ({ ...m, tags: [...m.tags] }))),
    update: async (id, { tags: t }) => {
      tbMessages.find((m) => m.id === id).tags = [...t];
    },
    tags: {
      list: async () => tags.map((t) => ({ ...t })),
      create: async (key, tag, color) => {
        assert.match(key, /^[!#$&'+,\-.0-9:=?@A-Z^_`a-z|~]+$/, `clave de etiqueta no válida: ${key}`);
        assert.ok(!tags.some((t) => t.tag === tag), "etiqueta duplicada");
        tags.push({ key, tag, color, ordinal: "" });
        return key;
      },
      update: async (key, props) => Object.assign(tags.find((t) => t.key === key), props),
      delete: async (key) => tags.splice(tags.findIndex((t) => t.key === key), 1),
    },
  },
};

// ------------------------------------------------------------------ pruebas
store.auth = { account1: { refreshToken: "r", accessToken: "tok", expiresAt: Date.now() + 3600e3, email: "a@example.com" } };
store.settings = { clientId: "1-a.apps.googleusercontent.com", clientSecret: "s" };

const engine = await import("../src/engine.js");
const tagsOf = (i) => tbMessages[i - 1].tags.filter((k) => k.startsWith("gml_")).map((k) => tags.find((t) => t.key === k).tag).sort();

// 1. Primera sincronización, con un tropiezo de límite de peticiones por medio.
gmail.failNext = 3;
await engine.syncAccount("account1", { force: true });
assert.deepEqual(tagsOf(15), ["⚠️ Pendiente", "🛟 Helpdesk"], "el mensaje 15 lleva las dos etiquetas");
assert.deepEqual(tagsOf(3), ["⚠️ Pendiente"]);
assert.deepEqual(tagsOf(10), ["🛟 Helpdesk"], "cabecera Message-Id en minúsculas");
assert.deepEqual(tagsOf(1), []);
assert.deepEqual(tbMessages[0].tags, ["$label1"], "las etiquetas propias del usuario no se tocan");
assert.equal(tags.find((t) => t.tag === "⚠️ Pendiente").color.toLowerCase(), "#fb4c2f");

const ov = await engine.overview();
const acc = ov.accounts[0];
assert.ok(acc.lastSync > 0, "la sincronización termina");
assert.equal(acc.stats.gmail, 210, "mensajes etiquetados en Gmail");
assert.equal(acc.stats.matched, 210, "todos se encuentran en Thunderbird");
assert.equal(acc.stats.failed, 0);
assert.equal(acc.labels.find((l) => l.id === "Label_1").count, 150);

// 2. Cambio hecho en Gmail: se ve al abrir el correo, sin esperar a sincronizar.
gmail.messages["18f00001"].labelIds.push("Label_2");
const msg1 = { ...tbMessages[0], tags: [...tbMessages[0].tags] };
await engine.refreshMessages([msg1]);
assert.deepEqual(tagsOf(1), ["🛟 Helpdesk"]);
let st = await engine.stateFor([{ ...tbMessages[0] }]);
assert.deepEqual(st.labels.filter((l) => l.state === "all").map((l) => l.name), ["🛟 Helpdesk"]);

// 3. Asignar y quitar desde Thunderbird.
await engine.modifyMessages("account1", [{ ...tbMessages[1], tags: [] }], ["Label_3"], []);
assert.ok(gmail.messages["18f00002"].labelIds.includes("Label_3"), "la etiqueta llega a Gmail");
assert.deepEqual(tagsOf(2), ["Sin color"]);
await engine.modifyMessages("account1", [{ ...tbMessages[1], tags: [...tbMessages[1].tags] }], [], ["Label_3"]);
assert.ok(!gmail.messages["18f00002"].labelIds.includes("Label_3"));
assert.deepEqual(tagsOf(2), []);

// 4. Etiqueta puesta con la interfaz nativa de Thunderbird.
const pendiente = tags.find((t) => t.tag === "⚠️ Pendiente").key;
await engine.onNativeTagChange({ ...tbMessages[6], tags: [pendiente] }, { tags: [pendiente] }, { tags: [] });
assert.ok(gmail.messages["18f00007"].labelIds.includes("Label_1"), "el cambio nativo se envía a Gmail");

// 5. Crear etiqueta y, después, cambio en Gmail recogido por la sincronización.
const created = await engine.createLabel("account1", "Nueva", "#16a766");
assert.ok(tags.some((t) => t.tag === "Nueva"));
gmail.messages["18f00004"].labelIds.push(created.id);
gmail.messages["18f00003"].labelIds = ["INBOX"];
await engine.syncAccount("account1", { force: true });
assert.deepEqual(tagsOf(4), ["Nueva"]);
assert.deepEqual(tagsOf(3), [], "quitar en Gmail se refleja en Thunderbird");

console.log(`OK: pruebas del motor superadas (${gmail.calls} peticiones simuladas)`);
