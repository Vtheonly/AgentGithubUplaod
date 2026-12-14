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

async function ready(url) {
  const ws = new WebSocket(url);
  try {
    return await new Promise((accept, reject) => {
      ws.onerror = () => reject(new Error("Renderer unattached"));
      ws.onopen = () => ws.send(JSON.stringify({
        id: 1, method: "Runtime.evaluate",
        params: { expression: `location.protocol === "file:" &&
          location.pathname.includes("app.asar/dist/index.html") &&
          ["email","password"].every(type => document.querySelector("input[type="+type+"]")?.offsetWidth > 0) &&
          document.body.innerText.includes("Se connecter")`, returnByValue: true },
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
  if (!passed) throw new Error("Packaged sign-in form was not visible");
  console.log("Packaged Windows ASAR rendered email, password and sign-in controls.");
} finally {
  if (app.pid && app.exitCode === null) app.kill();
  await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 });
}
