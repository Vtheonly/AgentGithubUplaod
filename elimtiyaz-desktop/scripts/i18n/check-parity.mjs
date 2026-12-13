#!/usr/bin/env node
/**
 * check-parity.mjs — fr/ar/en key-set parity for the desktop dictionaries.
 * Flattens each locale's nested object into dotted keys and diffs the sets.
 * Fail on missing keys or unreadable dictionaries. Report identical labels separately.
 */
import { readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..", "..");

function loadDict(rel, name) {
  const src = readFileSync(join(ROOT, rel), "utf8");
  const js = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  new Function("module", "exports", js)(mod, mod.exports);
  const dict = mod.exports[name];
  if (!dict || Object.keys(flatten(dict)).length === 0) {
    throw new Error(`Missing or empty dictionary ${name} in ${rel}`);
  }
  return dict;
}

function flatten(obj, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out[key] = v;
    else flatten(v, key, out);
  }
  return out;
}

// T-388: each locale = hand-maintained base + generated dictionary, merged
// T-447 (UI-325): + the Statistics tooltip glossary (stats-tips.ts) — the
// parity gate covers it too (belt-and-braces on top of the compile-time
// StatsTipDictionary lock).
function loadLocale(base) {
  const b = flatten(loadDict(`src/i18n/${base}.ts`, base));
  const g = flatten(loadDict(`src/i18n/gen/${base}.ts`, `gen${base[0].toUpperCase()}${base.slice(1)}`));
  // Match the case-sensitive exports and the namespace used in i18n.ts.
  const s = flatten(loadDict("src/i18n/stats-tips.ts", `STAT_TIPS_${base.toUpperCase()}`), "statsTips");
  console.log(`${base}: ${Object.keys(s).length} tooltip keys`);
  return { ...b, ...g, ...s };
}

const fr = loadLocale("fr");
const ar = loadLocale("ar");
const en = loadLocale("en");

function diff(a, b, la, lb) {
  const missing = Object.keys(a).filter((k) => !(k in b));
  for (const k of missing) console.log(`  ${lb} MISSING: ${k} (present in ${la})`);
  return missing.length;
}

console.log(`fr: ${Object.keys(fr).length} keys`);
console.log(`ar: ${Object.keys(ar).length} keys`);
console.log(`en: ${Object.keys(en).length} keys${Object.keys(en).length === 0 ? " (NOT CREATED YET)" : ""}`);

let bad = 0;
bad += diff(fr, ar, "fr", "ar");
bad += diff(ar, fr, "ar", "fr");
if (Object.keys(en).length > 0) {
  bad += diff(fr, en, "fr", "en");
  bad += diff(en, fr, "en", "fr");
}

// duplicate-value check within fr (same value under many keys is allowed but reported)
const byVal = {};
for (const [k, v] of Object.entries(fr)) (byVal[v] ??= []).push(k);
const dups = Object.entries(byVal).filter(([, ks]) => ks.length > 1);
console.log(`\nfr duplicate values (same text, multiple keys): ${dups.length}`);
for (const [v, ks] of dups.slice(0, 15)) console.log(`  "${v.slice(0, 40)}" -> ${ks.join(", ")}`);

console.log(bad === 0 ? "\nPARITY OK" : `\nPARITY FAILURES: ${bad}`);
process.exit(bad === 0 ? 0 : 1);
