// Comprobaciones estáticas: sintaxis de los módulos, manifest y traducciones.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const errors = [];
const walk = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

const sources = ["background.js", "src", "shared", "popup", "options", "display"].flatMap((p) => {
  const full = join(root, p);
  return statSync(full).isDirectory() ? walk(full) : [full];
});

// 1. Sintaxis
for (const f of sources.filter((f) => f.endsWith(".js"))) {
  try {
    execFileSync(process.execPath, ["--check", f], { stdio: "pipe" });
  } catch (e) {
    errors.push(`Sintaxis: ${f}\n${e.stderr}`);
  }
}

// 2. Manifest: los ficheros referenciados existen
const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
const referenced = [
  ...manifest.background.scripts,
  manifest.action.default_popup,
  manifest.action.default_icon,
  manifest.message_display_action.default_popup,
  manifest.message_display_action.default_icon,
  ...[manifest.action, manifest.message_display_action].flatMap((a) =>
    (a.theme_icons ?? []).flatMap((i) => [i.dark, i.light])
  ),
  manifest.options_ui.page,
  ...Object.values(manifest.icons),
  ...manifest.message_display_scripts.flatMap((s) => s.js),
  ...Object.values(manifest.experiment_apis).flatMap((e) => [e.schema, e.parent.script]),
];
for (const f of referenced) if (!existsSync(join(root, f))) errors.push(`Manifest: falta ${f}`);

// 3. Traducciones: mismas claves en todos los idiomas y todas las usadas existen
const locales = Object.fromEntries(
  readdirSync(join(root, "_locales")).map((l) => [
    l,
    JSON.parse(readFileSync(join(root, "_locales", l, "messages.json"), "utf8")),
  ])
);
const base = locales[manifest.default_locale];
for (const [l, msgs] of Object.entries(locales)) {
  for (const k of Object.keys(base)) if (!msgs[k]) errors.push(`Traducción: falta "${k}" en ${l}`);
  for (const k of Object.keys(msgs)) if (!base[k]) errors.push(`Traducción: sobra "${k}" en ${l}`);
}
const used = new Set();
const text = [...sources, join(root, "manifest.json")].map((f) => readFileSync(f, "utf8")).join("\n");
for (const m of text.matchAll(/\bt\(\s*"([A-Za-z0-9_]+)"/g)) used.add(m[1]);
for (const m of text.matchAll(/data-i18n(?:-placeholder|-title)?="([A-Za-z0-9_]+)"/g)) used.add(m[1]);
for (const m of text.matchAll(/__MSG_([A-Za-z0-9_]+)__/g)) used.add(m[1]);
for (const k of used) if (!base[k]) errors.push(`Traducción: "${k}" se usa pero no existe`);
for (const k of Object.keys(base)) if (!used.has(k)) errors.push(`Traducción: "${k}" no se usa`);

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`OK: ${sources.length} ficheros, ${Object.keys(base).length} textos, ${Object.keys(locales).length} idiomas`);
