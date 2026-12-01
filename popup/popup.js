import { t, localize, send, el, chipStyle } from "../shared/ui.js";

const $ = (id) => document.getElementById(id);
const MAX_MESSAGES = 500;
let state = null;
let allIds = [];

function showError(e) {
  $("error").textContent = String(e?.message || e);
  $("error").hidden = false;
}

/** Mensajes sobre los que actúa la ventana: el correo abierto o la selección de la lista. */
async function targetMessages() {
  const [tab] = await messenger.tabs.query({ active: true, currentWindow: true });
  const collect = async (page) => {
    const out = [];
    while (page) {
      out.push(...(page.messages || []));
      if (!page.id || out.length >= MAX_MESSAGES) break;
      page = await messenger.messages.continueList(page.id);
    }
    return out;
  };
  let msgs = [];
  try {
    msgs = await collect(await messenger.messageDisplay.getDisplayedMessages(tab.id));
  } catch {
    // la pestaña no muestra mensajes
  }
  if (!msgs.length) {
    try {
      msgs = await collect(await messenger.mailTabs.getSelectedMessages(tab.id));
    } catch {
      // no es una pestaña de correo
    }
  }
  return msgs.map((m) => m.id);
}

function render() {
  $("error").hidden = true;
  const notice = $("notice");
  notice.hidden = true;
  $("main").hidden = true;

  if (!allIds.length) {
    $("summary").textContent = "";
    notice.textContent = t("popupNoMessages");
    notice.hidden = false;
    return;
  }
  $("summary").textContent = state.count === 1 ? t("popupOneMessage") : t("popupNMessages", [String(state.count)]);
  if (!state.connected) {
    notice.textContent = t("popupNotConnected");
    notice.hidden = false;
    return;
  }
  const s = state.status || {};
  if (s.error) {
    notice.textContent = t("statusError", [s.error]);
    notice.hidden = false;
  } else if (s.phase === "fetching" && s.total) {
    notice.textContent = t("popupSyncing", [String(s.done), String(s.total)]);
    notice.hidden = false;
  } else if (!state.synced) {
    notice.textContent = t("popupFirstSync");
    notice.hidden = false;
  }
  $("main").hidden = false;
  renderList();
}

function renderList() {
  const q = $("filter").value.trim();
  const needle = q.toLowerCase();
  const list = $("labels");
  list.replaceChildren();
  let exact = false;
  for (const label of state.labels) {
    const lower = label.name.toLowerCase();
    if (lower === needle) exact = true;
    if (needle && !lower.includes(needle)) continue;
    const box = el("input", {
      type: "checkbox",
      checked: label.state === "all",
      indeterminate: label.state === "some",
      onchange: () => toggle(label, box.checked, item),
    });
    const item = el("li", {}, el("label", {}, box, el("span", { class: "chip", style: chipStyle(label) }, label.name)));
    list.append(item);
  }
  const create = $("create");
  create.hidden = !q || exact;
  create.textContent = t("popupCreate", [q]);
}

async function toggle(label, on, item) {
  item.classList.add("busy");
  try {
    state = await send("setLabel", { accountId: state.accountId, messageIds: state.messageIds, labelId: label.id, on });
    if (state.notFound) showError(t("popupNotFound", [String(state.notFound)]));
  } catch (e) {
    showError(e);
  }
  renderList();
}

async function createAndApply() {
  const name = $("filter").value.trim();
  if (!name) return;
  $("create").disabled = true;
  try {
    const { label } = await send("createLabel", { accountId: state.accountId, name });
    state = await send("setLabel", { accountId: state.accountId, messageIds: state.messageIds, labelId: label.id, on: true });
    $("filter").value = "";
  } catch (e) {
    showError(e);
  }
  $("create").disabled = false;
  renderList();
}

localize();
$("manage").addEventListener("click", () => {
  messenger.runtime.openOptionsPage();
  window.close();
});
$("filter").addEventListener("input", renderList);
$("filter").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !$("create").hidden) createAndApply();
});
$("create").addEventListener("click", createAndApply);

(async () => {
  try {
    allIds = await targetMessages();
    state = allIds.length ? await send("state", { messageIds: allIds }) : { count: 0 };
    render();
    $("filter").focus();
  } catch (e) {
    showError(e);
  }
})();
