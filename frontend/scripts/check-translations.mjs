// Fails the build when a tool's interface text is missing in a language.
//
// Tool screens read their labels, placeholders, buttons and messages from
// translations.<lang>.json under "tools.<toolName>". This checks that:
//   1. every key a page asks for (t(K + "key") with const K = "tools.x.")
//      exists in the English file, and
//   2. every English "tools" key exists in each other language.
// Plural keys (key_one, key_other, plus key_few / key_many where a language
// needs them) count as one key: a language passes when it has key_other.
//
// Other sections are only reported, not enforced, so older gaps elsewhere
// don't block a deploy.

import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const metadataDir = path.join(root, "src", "metadata");
const pagesDir = path.join(root, "src", "pages");
const LANGUAGES = ["de", "nl", "es", "ru"];
const PLURAL = /_(zero|one|two|few|many|other)$/;

async function readJson(file) {
  const raw = await readFile(path.join(metadataDir, file), "utf-8");
  return JSON.parse(raw.replace(/^\uFEFF/, ""));
}

/** Flatten to "a.b.c" keys, folding plural forms into their base key. */
function keysOf(obj, prefix = "", out = new Set()) {
  for (const [key, value] of Object.entries(obj)) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      keysOf(value, `${prefix}${key}.`, out);
    } else if (PLURAL.test(key)) {
      if (key.endsWith("_other")) out.add(prefix + key.replace(PLURAL, ""));
    } else {
      out.add(prefix + key);
    }
  }
  return out;
}

const en = keysOf(await readJson("translations.json"));
const errors = [];
const warnings = [];

// 1. Keys used by pages must exist in English.
for (const file of await readdir(pagesDir)) {
  if (!/\.(tsx|ts)$/.test(file)) continue;
  const source = await readFile(path.join(pagesDir, file), "utf-8");
  const base = source.match(/const K = "(tools\.[A-Za-z0-9]+\.)"/)?.[1];
  if (!base) continue;
  for (const match of source.matchAll(/t\(K \+ "([A-Za-z0-9_]+)"/g)) {
    const key = base + match[1];
    if (!en.has(key)) errors.push(`${file}: "${key}" is not in translations.json`);
  }
}

// 2. Every English key must exist in each language.
for (const lang of LANGUAGES) {
  const keys = keysOf(await readJson(`translations.${lang}.json`));
  for (const key of en) {
    if (keys.has(key)) continue;
    const line = `translations.${lang}.json is missing "${key}"`;
    (key.startsWith("tools.") ? errors : warnings).push(line);
  }
}

for (const line of warnings) console.warn(`warning: ${line}`);
if (errors.length) {
  for (const line of errors) console.error(`error: ${line}`);
  console.error(`\n${errors.length} missing tool translation(s).`);
  process.exit(1);
}
console.log(
  `Translations OK (${[...en].filter((k) => k.startsWith("tools.")).length} tool keys in ${LANGUAGES.length + 1} languages).`,
);
