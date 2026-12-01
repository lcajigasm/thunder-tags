export const t = (key, subs) => messenger.i18n.getMessage(key, subs) || key;

/** Traduce los nodos marcados con data-i18n / data-i18n-placeholder / data-i18n-title. */
export function localize(root = document) {
  for (const el of root.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll("[data-i18n-placeholder]")) el.placeholder = t(el.dataset.i18nPlaceholder);
  for (const el of root.querySelectorAll("[data-i18n-title]")) el.title = t(el.dataset.i18nTitle);
}

/** Envía una orden al script de fondo; lanza si responde con error. */
export async function send(cmd, args = {}) {
  const res = await messenger.runtime.sendMessage({ cmd, ...args });
  if (!res?.ok) throw new Error(res?.error || "No response");
  return res;
}

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") node.className = v;
    else if (k === "style") Object.assign(node.style, v);
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k === "dataset") Object.assign(node.dataset, v);
    else if (v !== false && v != null) node[k] = v;
  }
  node.append(...children.filter((c) => c != null));
  return node;
}

/** Colores de fondo que Gmail admite para las etiquetas. */
export const PALETTE = [
  "#fb4c2f", "#ffad47", "#fad165", "#16a766", "#43d692", "#4a86e8", "#a479e2", "#f691b3",
  "#cc3a21", "#eaa041", "#f2c960", "#149e60", "#3dc789", "#3c78d8", "#8e63ce", "#e07798",
  "#ac2b16", "#cf8933", "#d5ae49", "#0b804b", "#2a9c68", "#285bac", "#653e9b", "#b65775",
  "#822111", "#a46a21", "#aa8831", "#076239", "#1a764d", "#1c4587", "#41236d", "#83334c",
  "#efa093", "#ffd6a2", "#fce8b3", "#89d3b2", "#a0eac9", "#a4c2f4", "#d0bcf1", "#fbc8d9",
  "#434343", "#666666", "#999999", "#cccccc",
];

export function chipStyle(label) {
  return label.color
    ? { background: label.color.backgroundColor, color: label.color.textColor }
    : {};
}
