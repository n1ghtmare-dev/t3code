// T3 Clawd's CSS finds controls by their English aria-label, which the app translates. This
// rewrites each [aria-label="..."] in apps/web/src/themes/t3-clawd.json to also match the
// label in every bundled language. Rerun after the theme or the translations change:
//   node scripts/fork/localize-clawd-theme.mjs
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const root = NodePath.resolve(import.meta.dirname, "../..");
const themePath = NodePath.join(root, "apps/web/src/themes/t3-clawd.json");
const catalogDir = NodePath.join(root, "apps/web/src/i18n/translations");

const flatten = (value, prefix = "") =>
  Object.entries(value).flatMap(([key, entry]) =>
    entry !== null && typeof entry === "object"
      ? flatten(entry, `${prefix}${key}.`)
      : [[`${prefix}${key}`, entry]],
  );
const readCatalog = (file) =>
  new Map(flatten(JSON.parse(NodeFS.readFileSync(NodePath.join(catalogDir, file), "utf8"))));

const english = readCatalog("en.json");
const catalogs = NodeFS.readdirSync(catalogDir)
  .filter((file) => file.endsWith(".json"))
  .map(readCatalog);

const cssString = (text) => `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

function labelsFor(label) {
  const keys = [...english].filter(([, text]) => text === label).map(([key]) => key);
  const labels = new Set([label]);
  for (const catalog of catalogs) {
    for (const key of keys) {
      const text = catalog.get(key);
      if (typeof text === "string" && text !== "") labels.add(text);
    }
  }
  return [...labels];
}

const theme = JSON.parse(NodeFS.readFileSync(themePath, "utf8"));
// Only the original single-label selectors; an already localized :is(...) list is left alone.
theme.css = theme.css.replace(/(?<!,):?\[aria-label="([^"]+)"\](?!,)/g, (match, label) => {
  if (match.startsWith(":")) return match;
  const labels = labelsFor(label);
  if (labels.length === 1) return match;
  return `:is(${labels.map((text) => `[aria-label=${cssString(text)}]`).join(",")})`;
});
NodeFS.writeFileSync(themePath, `${JSON.stringify(theme, null, 2)}\n`);
console.log(`localized ${themePath} (${theme.css.length} CSS characters)`);
