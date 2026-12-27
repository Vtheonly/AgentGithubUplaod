// Disposable runner only. Never publish this loopback build or enter credentials.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const profile = await mkdtemp(resolve(tmpdir(), "ei-smoke-"));
const app = spawn(resolve("release/win-unpacked/El-Imtiyaz Desktop.exe"), [
  "--user-data-dir=" + profile, "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1",
  "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost", "--disable-background-networking",
], { stdio: "ignore" });
let startError;
app.on("error", e => { startError = e; });

// Runs in the disposable ASAR renderer. Never enter credentials, import
// school data, or contact a server. Check that the signed-out user can
// reach local setup and lock it again without losing the login form.
async function checkSignedOutDesktop() {
  const visible = element => !!element?.offsetWidth;
  const button = label => [...document.querySelectorAll("button")]
    .find(el => el.innerText.trim() === label && visible(el));
  const signInReady = () => ["email", "password"].every(type =>
    visible(document.querySelector("input[type=" + type + "]"))) &&
    document.body.innerText.includes("Se connecter");
  if (location.protocol !== "file:" || !location.pathname.includes("app.asar/dist/index.html") ||
      !signInReady()) return false;
  const logo = document.querySelector("img.brand-particle-fallback");
  const icon = document.querySelector("link[rel=icon]");
  if (!logo?.complete || logo.naturalWidth !== 512 || logo.naturalHeight !== 512 ||
      !icon || icon.href !== logo.src) return false;
  const open = button("Annuaire hors ligne");
  if (!open) return false;
  open.click();
  const waitFor = async predicate => {
    for (let i = 0; i < 30; i++) {
      if (predicate()) return true;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    return false;
  };
  const lock = () => button("Fermer et verrouiller");
  if (!await waitFor(lock)) return false;
  const setup = button("Ouvrir sur ce poste");
  const locked = setup?.disabled === true && !button("Télécharger les familles et les élèves") &&
    document.body.innerText.includes("Importer un dossier chiffré");
  lock().click();
  return locked && await waitFor(() => !lock() && !button("Ouvrir sur ce poste") && signInReady());
}

async function ready(url) {
  const ws = new WebSocket(url);
  try {
    return await new Promise((accept, reject) => {
      ws.onerror = () => reject(new Error("Renderer unattached"));
      ws.onopen = () => ws.send(JSON.stringify({
        id: 1, method: "Runtime.evaluate",
        params: { expression: `(${checkSignedOutDesktop.toString()})()`, awaitPromise: true, returnByValue: true },
      }));
      ws.onmessage = ({ data }) => {
        const reply = JSON.parse(data);
        if (reply.id === 1) accept(reply.result?.result?.value === true);
      };
      AbortSignal.timeout(3000).onabort = () => reject(new Error("Renderer timed out"));
    });
  } finally {
    ws.close();
  }
}

try {
  const deadline = Date.now() + 90000;
  let passed = false;
  while (Date.now() < deadline) {
    if (startError) throw startError;
    if (app.exitCode !== null) throw new Error("Packaged Desktop exited before sign-in");
    await wait(500);
    try {
      const port = Number((await readFile(resolve(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]);
      if (!(port > 0 && port <= 65535)) continue;
      const response = await fetch("http://127.0.0.1:" + port + "/json/list", { signal: AbortSignal.timeout(2500) });
      for (const target of await response.json()) {
        if (target.type === "page" && target.webSocketDebuggerUrl?.startsWith("ws://127.0.0.1:" + port + "/")
            && await ready(target.webSocketDebuggerUrl)) passed = true;
      }
      if (passed) break;
    } catch { /* Chromium publishes the port before the renderer is ready. */ }
  }
  if (!passed) throw new Error("Packaged sign-in or locked offline directory check failed");
  console.log("Packaged Windows ASAR rendered email, password and sign-in controls. Offline directory setup opened and locked again.");
} finally {
  if (app.pid && app.exitCode === null) {
    const exited = new Promise(ok => app.once("exit", ok));
    app.kill();
    await exited;
  }
  await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 });
}

// Five separate packaged launches, signed out and without a server.
await import("./school-transfer.mjs");
