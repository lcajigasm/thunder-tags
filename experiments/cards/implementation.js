/* global ChromeUtils, Services, Cu */
// API privilegiada: añade a cada tarjeta de la lista de mensajes las etiquetas
// de Gmail con su nombre y color (Thunderbird solo dibuja puntos de color).
//
// Depende de la estructura interna de la lista de mensajes: el elemento
// <thread-card-tags tags="clave1 clave2"> dentro de .thread-card-icon-info.
// Si una versión futura la cambia, simplemente no se pinta nada y quedan los
// puntos de color nativos.

"use strict";

var { ExtensionCommon } = ChromeUtils.importESModule(
  "resource://gre/modules/ExtensionCommon.sys.mjs"
);
var { MailServices } = ChromeUtils.importESModule(
  "resource:///modules/MailServices.sys.mjs"
);

const PREFIX = "gml_";
const PANE_URL = "about:3pane";
const STYLE_ID = "thunder-tags-cards-style";
const CSS = `
  .thread-card-icon-info:has(> .tt-chips:not([hidden])) {
    flex: 1 1 auto;
    min-width: 0;
    margin-inline-start: 0;
    justify-self: stretch;
    justify-content: flex-end;
  }
  .tt-chips {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0 4px;
    height: 1.5em;
    line-height: 1.5em;
    overflow: hidden;
    font-size: 0.85em;
  }
  .tt-chips[hidden],
  [data-properties~="dummy"] .tt-chips,
  .thread-card-icon-info.tt-only > thread-card-tags {
    display: none;
  }
  .tt-chip {
    flex: 0 0 auto;
    max-width: 100%;
    box-sizing: border-box;
    padding: 0 7px;
    border-radius: 0.75em;
    font-weight: normal;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    background: var(--tt-bg, #e3e5ea);
    color: var(--tt-fg, #2b2d33);
  }
`;

/** key → { name, bg, fg }, tal como lo indica la extensión. */
const SELFTEST = Services.prefs.getBoolPref("extensions.thunder-tags.selftest", false);
const trace = (...args) => SELFTEST && dump(`THUNDER-TAGS-SELFTEST: ${args.join(" ")}\n`);
trace("fichero cargado");

let labels = new Map();
/** Ventana about:3pane → { observer, onUnload }. */
const panes = new Map();
let observing = false;
let tagCache = null;
let tagCacheAt = 0;

function textColorFor(bg) {
  const n = parseInt(bg.slice(1), 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? "#000000" : "#ffffff";
}

/** Datos de una etiqueta; sin los de la extensión, se deducen de la de Thunderbird. */
function labelFor(key) {
  if (!key.startsWith(PREFIX)) return null;
  const known = labels.get(key);
  if (known) return known;
  if (!tagCache || Date.now() - tagCacheAt > 5000) {
    tagCache = new Map(MailServices.tags.getAllTags().map((t) => [t.key, t]));
    tagCacheAt = Date.now();
  }
  const tag = tagCache.get(key);
  if (!tag) return null;
  const bg = /^#[0-9a-f]{6}$/i.test(tag.color) ? tag.color : null;
  return { name: tag.tag.replace(/ \(Gmail\)$/, ""), bg, fg: bg ? textColorFor(bg) : null };
}

function render(tagsEl) {
  const info = tagsEl.parentElement;
  if (!info) return;
  const doc = tagsEl.ownerDocument;
  let chips = info.querySelector(":scope > .tt-chips");
  const keys = (tagsEl.getAttribute("tags") || "").split(" ").filter(Boolean);
  const mine = keys.map(labelFor).filter(Boolean);
  if (!mine.length) {
    if (chips) chips.hidden = true;
    info.classList.remove("tt-only");
    return;
  }
  if (!chips) {
    chips = doc.createElement("div");
    chips.className = "tt-chips";
    info.prepend(chips);
  }
  chips.hidden = false;
  chips.title = mine.map((l) => l.name).join(", ");
  chips.replaceChildren(
    ...mine.map((l) => {
      const chip = doc.createElement("span");
      chip.className = "tt-chip";
      chip.textContent = l.name;
      if (l.bg) chip.style.setProperty("--tt-bg", l.bg);
      if (l.fg) chip.style.setProperty("--tt-fg", l.fg);
      return chip;
    })
  );
  // Los puntos nativos sobran si todas las etiquetas del mensaje ya se pintan.
  info.classList.toggle("tt-only", mine.length === keys.length);
}

function renderAll(win) {
  for (const el of win.document.querySelectorAll("thread-card-tags")) render(el);
}

function attach(win) {
  if (!win || panes.has(win) || win.closed || win.location?.href !== PANE_URL) return;
  const doc = win.document;
  const root = doc.getElementById("threadTree") || doc.body;
  if (!root) return;

  if (!doc.getElementById(STYLE_ID)) {
    const style = doc.createElement("style");
    style.id = STYLE_ID;
    style.textContent = CSS;
    (doc.head || doc.documentElement).append(style);
  }

  const observer = new win.MutationObserver((mutations) => {
    try {
      for (const m of mutations) {
        if (m.type === "attributes") {
          if (m.target.localName === "thread-card-tags") render(m.target);
          continue;
        }
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.localName === "thread-card-tags") render(node);
          else for (const el of node.querySelectorAll("thread-card-tags")) render(el);
        }
      }
    } catch (e) {
      console.error("Thunder Tags (tarjetas):", e);
    }
  });
  observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["tags"] });

  const onUnload = () => detach(win, false);
  win.addEventListener("unload", onUnload, { once: true });
  panes.set(win, { observer, onUnload });
  renderAll(win);
}

function detach(win, cleanDom) {
  const entry = panes.get(win);
  if (!entry) return;
  panes.delete(win);
  try {
    entry.observer.disconnect();
    win.removeEventListener("unload", entry.onUnload);
    if (cleanDom) {
      const doc = win.document;
      doc.getElementById(STYLE_ID)?.remove();
      for (const el of doc.querySelectorAll(".tt-chips")) el.remove();
      for (const el of doc.querySelectorAll(".tt-only")) el.classList.remove("tt-only");
    }
  } catch (e) {
    // La ventana ya se estaba cerrando.
  }
}

function scan() {
  for (const win of Services.wm.getEnumerator("mail:3pane")) {
    const tabmail = win.document.getElementById("tabmail");
    for (const tab of tabmail?.tabInfo || []) {
      try {
        attach(tab.chromeBrowser?.contentWindow);
      } catch (e) {
        console.error("Thunder Tags (tarjetas):", e);
      }
    }
  }
}

/** Listas de mensajes que se abran más adelante. */
const docObserver = {
  observe(doc) {
    try {
      const win = doc?.defaultView;
      if (!win || doc.documentURI !== PANE_URL) return;
      win.addEventListener("DOMContentLoaded", () => attach(win), { once: true });
      win.addEventListener("load", () => attach(win), { once: true });
    } catch (e) {
      console.error("Thunder Tags (tarjetas):", e);
    }
  },
};

function init() {
  if (!observing) {
    Services.obs.addObserver(docObserver, "document-element-inserted");
    observing = true;
  }
  scan();
  selfTest();
}

/** Comprobación para pruebas automáticas (pref extensions.thunder-tags.selftest). */
function selfTest() {
  if (!SELFTEST) return;
  const run = (attempt) => {
    scan();
    const win = [...panes.keys()][0];
    if (!win) {
      if (attempt < 40) win0.setTimeout(() => run(attempt + 1), 500);
      else trace("sin lista de mensajes");
      return;
    }
    const doc = win.document;
    labels.set("gml_prueba", { name: "Pendiente", bg: "#fb4c2f", fg: "#ffffff" });
    const info = doc.createElement("div");
    info.className = "thread-card-icon-info";
    const tagsEl = doc.createElement("thread-card-tags");
    info.append(tagsEl);
    (doc.getElementById("threadTree") || doc.body).append(info);
    tagsEl.setAttribute("tags", "gml_prueba $label1");
    win.setTimeout(() => {
      const chip = info.querySelector(".tt-chips > .tt-chip");
      trace(
        chip ? `OK chip="${chip.textContent}" bg=${chip.style.getPropertyValue("--tt-bg")}` : "FALLO sin chip",
        `solo=${info.classList.contains("tt-only")}`,
        `estilo=${!!doc.getElementById(STYLE_ID)}`
      );
      info.remove();
      labels.delete("gml_prueba");
    }, 300);
  };
  const win0 = Services.wm.getMostRecentWindow("mail:3pane") || Services.appShell.hiddenDOMWindow;
  win0.setTimeout(() => run(0), 500);
}

var ThunderTagsCards = class extends ExtensionCommon.ExtensionAPI {
  onStartup() {
    trace("onStartup");
    try {
      init();
    } catch (e) {
      console.error("Thunder Tags (tarjetas):", e);
    }
  }

  onShutdown(isAppShutdown) {
    if (isAppShutdown) return;
    if (observing) {
      Services.obs.removeObserver(docObserver, "document-element-inserted");
      observing = false;
    }
    for (const win of [...panes.keys()]) detach(win, true);
    // Para que una actualización de la extensión cargue este fichero de nuevo.
    Services.obs.notifyObservers(null, "startupcache-invalidate");
  }

  getAPI() {
    return {
      ThunderTagsCards: {
        async setLabels(list) {
          labels = new Map(list.map((l) => [l.key, { name: l.name, bg: l.bg || null, fg: l.fg || null }]));
          init();
          for (const win of panes.keys()) renderAll(win);
        },
        async rescan() {
          init();
        },
      },
    };
  }
};
