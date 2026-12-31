// Measure all initial JS, including preloads, so splitting the entry doesn't hide growth.
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const root = resolve(process.argv[2] || "dist");
const html = readFileSync(resolve(root, "index.html"), "utf8");
const assets = new Set([...html.matchAll(/(?:href|src)="\.\/(assets\/[^"]+\.js)"/g)].map(m => m[1]));
assert([...assets].some(name => /\/index-/.test(name)), "Missing desktop entry script");
const bytes = [...assets].reduce((n, file) => n + statSync(resolve(root, file)).size, 0);
console.log(JSON.stringify({ initialJSBytes: bytes, assets: [...assets] }, null, 2));
assert(bytes <= 1700000, "Initial desktop JavaScript exceeds 1.70 MB");
for (const file of assets) {
  assert(!/\/(vendor-(excel|pdf|charts)|mock-composite|stats-tips-(ar|en))-/.test(file),
    "Unexpected initial dependency " + file);
}
