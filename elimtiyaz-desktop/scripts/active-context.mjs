// Run from the repository with desktop dependencies installed. Source review only.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, lstatSync, rmSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
process.chdir(root);
const tracked = new Set(execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean));
const config = ts.readConfigFile("tsconfig.json", ts.sys.readFile);
if (config.error) throw Error(config.error.messageText);
const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
const files = new Set([
  "package.json", "index.html", "tsconfig.json", "electron/tsconfig.json",
  "tailwind.config.cjs", "postcss.config.cjs", "src/index.css", "supabase/config.toml",
  "scripts/build-windows.cmd", "scripts/schema-test/0000_local_compat.sql",
]);
const entries = [
  "src/main.tsx", "src/vite-env.d.ts", "vite.config.ts", "electron/main.cts", "electron/preload.cts",
  "scripts/build-excel-database.mjs", "scripts/inspect-excel-database.mjs",
  "scripts/build-windows.mjs", "scripts/package-target.mjs", "scripts/preflight-target.mjs",
  "scripts/schema-test/local-pg.mjs",
];
// Follow static and lazy imports, including the repository adapter under tests
// used by the actual Excel builder. Edge functions run separately in Deno.
const app = ts.createProgram(entries, { ...options, allowJs: true, types: [] });
for (const source of app.getSourceFiles()) {
  const path = relative(root, source.fileName).split(sep).join("/");
  if (path.startsWith("node_modules/")) continue;
  if (!/^(src|electron|scripts|supabase\/functions)\/.*\.(?:tsx?|cts|mts|mjs)$/.test(path) && path !== "vite.config.ts")
    throw Error("Review new dependency before sharing: " + path);
  files.add(path);
}
for (const path of tracked) {
  if (/^supabase\/(migrations\/\d{4}_[^/]+\.sql|functions\/.+\.ts)$/.test(path)) files.add(path);
}
for (const required of [...entries, "src/tests/_helpers/local-pg-repos.ts",
  "supabase/migrations/0001_initial_consolidated_schema.sql"]) {
  if (!files.has(required)) throw Error("Missing dependency: " + required);
}
const out = mkdtempSync(join(fileURLToPath(new URL("../../../", import.meta.url)), "El-Imtiyaz-active-"));
try {
  for (const path of files) {
    if (!tracked.has(path) || !lstatSync(path).isFile()) throw Error("Expected tracked file: " + path);
    const text = readFileSync(path, "utf8")
      .replace(/https:\/\/[a-z0-9]{20}\.supabase\.co/gi, "https://example.supabase.co")
      .replace(/sb_publishable_[\w-]{10,}|eyJ[\w-]+\.[\w-]+\.[\w-]+/g, "REDACTED_PUBLIC_KEY");
    if (/sb_secret_[\w-]{10,}|gh[pousr]_[\w]{20,}|-----BEGIN [\w ]*PRIVATE KEY-----[\s\\n]*[A-Za-z0-9+\/]{32,}/.test(text))
      throw Error("Review possible secret in " + path);
    const dest = join(out, "elimtiyaz-desktop", path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, text, { flag: "wx" });
  }
  console.log(files.size, "files for review. Open this folder in your exporter:", out);
} catch (error) {
  rmSync(out, { recursive: true, force: true });
  throw error;
}
