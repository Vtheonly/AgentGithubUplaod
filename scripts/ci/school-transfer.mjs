// Exercise the built UI. Only the opening snapshot is injected, in a fresh
// test profile. The isolated workstations exchange actual files through the UI.
import assert from "node:assert/strict";
import { checkTables } from "./table-reachability.mjs";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile, mkdir, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

const fixture = JSON.parse(await readFile("src/tests/_helpers/synthetic-school.json", "utf8"));
const windows = process.platform === "win32";
const upgrade = process.argv[3];
const app = windows ? (upgrade ? process.argv[2] : resolve("release/win-unpacked/El-Imtiyaz Desktop.exe")) : process.argv[2];
const root = await mkdtemp(resolve(tmpdir(), "ei-transfer-"));
const archive = resolve(root, "files");
const a = resolve(root, "a"), b = resolve(root, "b");
await Promise.all([a,b,archive].map(dir => mkdir(dir)));

async function until(get, label, limit = 20000) {
  const end = Date.now() + limit;
  while (Date.now() < end) {
    const result = await get();
    if (result) return result;
    await sleep(125);
  }
  throw Error("Timeout: " + label);
}

async function workstation(profile, run) {
  await rm(resolve(profile, "DevToolsActivePort"), { force: true });
  const child = spawn(app, [
    "--user-data-dir=" + profile, "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0",
    "--host-resolver-rules=MAP * ~NOTFOUND", "--disable-background-networking", "--no-proxy-server",
    ...windows ? [] : ["--disable-gpu", "--no-sandbox", "--allow-file-access-from-files", pathToFileURL(resolve("dist/index.html")).href],
  ], { stdio: "ignore" });
  let ws;
  try {
    const target = await until(async () => {
      if (child.exitCode !== null) throw Error("Test process exited before sign-in");
      try {
        const port = Number((await readFile(resolve(profile,"DevToolsActivePort"),"utf8")).split("\n")[0]);
        if (!port) return false;
        const list = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
        return list.find(t => t.type === "page" && t.url.startsWith("file:") &&
          (!windows || t.url.includes("app.asar/dist/index.html")) && t.webSocketDebuggerUrl?.startsWith("ws://127.0.0.1:" + port + "/"));
      } catch { return false; }
    }, "test window", 55000);
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
    let sequence = 0;
    let pageReady;
    const request = (method, params = {}) => new Promise((ok, fail) => {
      const id = ++sequence;
      const timer = setTimeout(() => fail(Error("Renderer timeout " + method)), 15000);
      ws.onmessage = event => {
        const msg = JSON.parse(event.data);
        if (msg.method === "Page.loadEventFired") pageReady?.();
        if (msg.id !== id) return;
        clearTimeout(timer);
        if (msg.error || msg.result?.exceptionDetails) {
          const kind = msg.result?.exceptionDetails?.exception?.className ?? msg.error?.code;
          fail(Error("Failed renderer action " + method + " #" + id + " (" + kind + ")"));
        }
        else ok(msg.result);
      };
      ws.send(JSON.stringify({ method, id, params }));
    });
    const evaluate = async (fn, arg) => (await request("Runtime.evaluate", {
      expression: "(" + fn.toString() + ")(" + JSON.stringify(arg) + ")", awaitPromise: true, returnByValue: true,
      userGesture: true,
    })).result.value;
    const button = label => until(() => evaluate(label => {
      const button = [...document.querySelectorAll("button")].find(e => !e.disabled && e.offsetWidth && e.innerText.trim() === label);
      if (button) button.click();
      return !!button;
    }, label), "button " + label);
    const fill = (name, value) => until(() => evaluate(([name,value]) => {
      const input = document.querySelector('input[name="' + name + '"]');
      if (!input || input.matches(":disabled")) return false;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }, [name, value]), "enabled field " + name);
    const waitText = text => until(() => evaluate(txt => document.body.innerText.includes(txt), text), "screen " + text);
    await request("Page.setDownloadBehavior", { behavior: "allow", downloadPath: archive });
    await button("Base hors ligne");
    const code = await until(() => evaluate(() => document.querySelector('input[name="local-code"]')?.value), "persistent public code");
    assert.equal(code.length, 88);
    await fill("local-alias", "trial");
    await fill("local-secret", "temporary local trial only");
    async function send(peer) {
      const before = await readdir(archive);
      await fill("peer-code", peer);
      await button("Exporter pour ce poste");
      const name = await until(async () => (await readdir(archive)).find(f => f.endsWith(".eibase") && !before.includes(f)), "encrypted transfer");
      const file = resolve(archive, name);
      const value = await readFile(file, "utf8");
      assert(value.startsWith("EI2.") && !value.includes("Synthétique"));
      return file;
    }
    async function receive(peer, file, install, expectRefusal = false) {
      await fill("peer-code", peer);
      const { root } = await request("DOM.getDocument");
      const { nodeId } = await request("DOM.querySelector", { nodeId: root.nodeId, selector: 'input[accept=".eibase"]' });
      await request("DOM.setFileInputFiles", { nodeId, files: [file] });
      await button(install ? "Installer la copie" : "Rapprocher sans remplacer");
      if (expectRefusal) {
        await waitText("Opération non confirmée.");
        if (install) assert(await evaluate(() => !document.body.innerText.includes("Synthétique") &&
          !!document.querySelector('input[name="local-alias"]')));
      } else await waitText("Enregistrement local confirmé");
    }
    async function choose() {
      await waitText("Synthétique");
      assert(await evaluate(() => {
        const row = [...document.querySelectorAll("button")].find(e => e.innerText.includes("Synthétique"));
        row?.click();
        return !!row;
      }));
      await waitText("Solde");
    }
    const verifyLanguages = await run({ code, evaluate, button, fill, send, receive, choose, waitText });
    // Deliberately leave the vault unlocked in this disposable profile.
    // The finally block terminates Electron without a graceful close.
    if (verifyLanguages === "terminate-after-save") return;
    await button("Verrouiller la base");
    await until(() => evaluate(() => !document.querySelector('input[name="local-code"]') &&
      !document.body.innerText.includes("Synthétique")), "lock");
    if (upgrade === "portable") {
      // The portable bootstrapper wraps a child Electron process. Let the
      // app close through its own preload API and wait for extraction cleanup.
      assert(await evaluate(() => {
        if (!window.elImtiyaz?.window?.close) return false;
        setTimeout(() => window.elImtiyaz.window.close(), 100);
        return true;
      }));
      await until(() => child.exitCode !== null, "portable application exit", 40000);
      assert.equal(child.exitCode, 0);
    }
    if (verifyLanguages) {
      await checkTables(evaluate, request);
      console.log("Checking packaged languages");
      await request("Page.enable");
      for (const [locale, label, dir, font] of [["en", "Offline database", "ltr", "Inter"],
        ["ar", "قاعدة البيانات المحلية", "rtl", "IBM Plex Sans Arabic"]]) {
        await evaluate(value => localStorage.setItem("el-imtiyaz:prefs", JSON.stringify({ locale: value })), locale);
        // Electron may acknowledge the reload while it is still destroying
        // the previous JS context. Do not evaluate inside the old document.
        let loaded = false;
        pageReady = () => { loaded = true; };
        await request("Page.reload");
        await until(() => loaded, "reloaded " + locale);
        pageReady = undefined;
        await waitText(label);
        assert(await evaluate(async ([locale, label, dir, font]) => {
          const faces = await document.fonts.load('14px "' + font + '"', label);
          return document.documentElement.lang === locale && document.documentElement.dir === dir &&
            faces.length > 0 && faces.every(face => face.status === "loaded");
        }, [locale, label, dir, font]));
      }
      console.log("English and Arabic sign-in, writing direction and bundled fonts passed.");
    }
  } finally {
    ws?.close();
    if (child.exitCode === null) {
      const exited = new Promise(ok => child.once("exit", ok));
      child.kill();
      await exited;
    }
  }
}

// Independent writer for the documented EI2L format. The test must also
// open a database created before an app update, with a persistent key.
async function seed(data) {
  const bytes = s => new TextEncoder().encode(s);
  const encode = a => btoa(String.fromCharCode(...new Uint8Array(a)));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const password = document.querySelector('input[name="local-secret"]').value;
  const k = await crypto.subtle.importKey("raw", bytes(password), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt, hash: "SHA-256", iterations: 100000 }, k,
    { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes(JSON.stringify(data)));
  const file = ["EI2L", encode(salt), encode(iv), encode(encrypted)].join(".");
  await new Promise((ok, fail) => {
    const req = indexedDB.open("ei-offline-directory",1);
    req.onupgradeneeded = () => req.result.createObjectStore("vault");
    req.onerror = fail;
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("vault","readwrite");
      tx.onabort = fail;
      tx.oncomplete = () => { db.close(); ok(); };
      tx.objectStore("vault").add({ file, revision:crypto.randomUUID() }, "school-v2:trial");
    };
  });
}

async function openDrafts(p) {
  await until(() => p.evaluate(() => {
    const details = document.querySelector('input[name="parent"]')?.closest("details");
    if (!details || !details.querySelector("summary")) return false;
    if (!details.open) details.querySelector("summary").click();
    return details.open;
  }), "local registrations");
}

async function checkDraft(p) {
  await openDrafts(p);
  await p.waitText("Foyer Test · 0550000002 · Test A, Test B");
  await p.waitText("Opérations locales 2");
  await p.waitText("150,00");
  await p.waitText("200,00");
}

async function createDraft(p) {
  await openDrafts(p);
  await p.fill("parent", "Foyer Test");
  await p.fill("phone", "0550000002");
  await p.button("Ajouter un élève");
  for (const [index, name] of ["Test A", "Test B"].entries()) {
    await p.fill("name" + index, name);
    await p.fill("birth" + index, "2019-10-0" + (index + 1));
    assert.equal(await p.evaluate(i => {
      const select = document.querySelector('select[name="group' + i + '"]');
      select.selectedIndex = 1;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      return select.selectedOptions[0]?.textContent;
    }, index), "2026-2027 · Groupe A");
  }
  await p.button("Conserver la préinscription sans facturation");
  await checkDraft(p);
}

async function upgradeCheck(mode) {
  assert(["prepare", "verify", "portable"].includes(mode));
  const profile = resolve(process.env.RUNNER_TEMP, "ei-version-upgrade");
  const publicKey = resolve(profile,"before.txt");
  if (mode === "prepare") await mkdir(profile);
  await workstation(profile, async p => {
    if (mode === "prepare") {
      await p.evaluate(seed,fixture);
      await writeFile(publicKey,p.code,{flag:"wx"});
    } else {
      assert.equal(p.code,await readFile(publicKey,"utf8"));
    }
    await p.button("Ouvrir la base");
    await p.choose();
    if (mode === "prepare") {
      await p.fill("operator","Trial");
      await p.fill("cash","50");
      await p.button("Enregistrer un versement provisoire");
    }
    await p.waitText("150,00");
    await p.waitText("200,00");
    await p.waitText("Opérations locales 1");
  });
  console.log(mode === "prepare" ? "Stored an offline payment before updating." :
    mode === "portable" ? "Portable executable reopened the same pairing key, vault, payment and balances." :
    "Updated app reopened the same vault, pairing key, payment and both balances.");
}

try {
  if (upgrade) await upgradeCheck(upgrade);
  else {
  let first, second, outgoing, back, third, independent, concurrent;
  const c = resolve(root, "c");
  await mkdir(c);
  const recovery = resolve(root, "recovery");
  await mkdir(recovery);
  let fourth, backup, restored;
  await workstation(recovery, async p => { fourth = p.code; });
  await workstation(c, async p => { third = p.code; });
  console.log("Opening offline profile");
  await workstation(b, async p => { second = p.code; });
  console.log("Opening offline profile");
  await workstation(a, async p => {
    first = p.code;
    assert.notEqual(first, second);
    console.log("Installing initial database");
    await p.evaluate(seed, fixture);
    await p.button("Ouvrir la base");
    await p.choose();
    await p.waitText("200,00");
    outgoing = await p.send(second);
    independent = await p.send(third);
  });
  console.log("Opening offline profile");
  await workstation(b, async p => {
    assert.equal(p.code, second);
    await p.receive(first, outgoing, true);
    await p.choose();
    await p.fill("operator", "Trial");
    await p.fill("cash", "50");
    await p.button("Enregistrer un versement provisoire");
    await p.waitText("150,00");
    await p.button("Télécharger le justificatif provisoire");
    const note = await until(async () => (await readdir(archive)).find(f => f.endsWith(".txt")), "provisional note");
    const receipt = await readFile(resolve(archive,note),"utf8");
    assert(receipt.startsWith("JUSTIFICATIF PROVISOIRE — NE VAUT PAS REÇU OFFICIEL"));
    assert(receipt.includes("PROV-") && receipt.includes("50,00"));
    await createDraft(p);
  });
  console.log("Opening offline profile");
  await workstation(b, async p => {
    assert.equal(p.code, second);
    await p.button("Ouvrir la base");
    await p.choose();
    await checkDraft(p);
    await p.receive(first, outgoing, false);
    await checkDraft(p);
    back = await p.send(first);
    backup = await p.send(fourth);
  });
  // Simulate an incomplete USB copy. Neither installing nor merging a
  // truncated file should change the recipient's persisted state.
  const broken = resolve(archive, "interrupted.eibase");
  const bytes = await readFile(backup);
  await writeFile(broken, bytes.subarray(0, Math.floor(bytes.length / 2)), { flag: "wx" });
  await workstation(recovery, async p => {
    assert.equal(p.code, fourth);
    await p.receive(second, broken, true, true);
    await p.receive(second, backup, true);
    await p.choose();
    await checkDraft(p);
    return "terminate-after-save";
  });
  await workstation(recovery, async p => {
    assert.equal(p.code, fourth);
    await p.fill("local-secret", "incorrect disposable password");
    await p.button("Ouvrir la base");
    await p.waitText("Opération non confirmée.");
    assert(await p.evaluate(() => !document.body.innerText.includes("Synthétique") &&
      !document.body.innerText.includes("Foyer Test")));
    await p.fill("local-secret", "temporary local trial only");
    await p.button("Ouvrir la base");
    await p.choose();
    await checkDraft(p);
    await p.receive(second, broken, false, true);
    await checkDraft(p);
  });
  await workstation(recovery, async p => {
    await p.button("Ouvrir la base");
    await p.choose();
    await checkDraft(p);
    restored = await p.send(first);
  });
  console.log("Recovery profile passed: truncated install and merge refused, forced exit, wrong password, restored payment and two-pupil draft.");
  await workstation(a, async p => {
    await p.button("Ouvrir la base");
    await p.choose();
    await p.receive(fourth, restored, false);
    await checkDraft(p);
  });
  console.log("Opening offline profile");
  await workstation(a, async p => {
    assert.equal(p.code, first);
    await p.button("Ouvrir la base");
    await p.choose();
    // The same changes arrive from B after the recovered copy. Check
    // both before and after, then verify persisted counts on next launch.
    await checkDraft(p);
    await p.receive(second, back, false);
    await checkDraft(p);
  });
  console.log("Offline A to B to A passed: old replay, durable provisional cash, note, two-pupil draft and confirmed balance.");
  await workstation(c, async p => {
    assert.equal(p.code, third);
    await p.receive(first, outgoing, true, true);
    await p.receive(first, independent, true);
    console.log("The third PC rejected the second PC's file and then installed its own.");
    await p.choose();
    await p.fill("operator", "Another operator");
    await p.fill("cash", "50");
    await p.button("Enregistrer un versement provisoire");
    await p.waitText("150,00");
    await createDraft(p);
    concurrent = await p.send(first);
  });
  const conflict = "Familles avec versements simultanés à contrôler · 1";
  await workstation(a, async p => {
    await p.button("Ouvrir la base");
    await p.waitText("Opérations locales 2");
    await p.receive(third, concurrent, false);
    await p.waitText(conflict);
    await p.waitText("Préinscriptions avec un téléphone déjà utilisé");
  });
  await workstation(a, async p => {
    await p.button("Ouvrir la base");
    await p.waitText(conflict);
    await p.receive(second, back, false);
    await p.waitText("Opérations locales 4");
    assert(await p.evaluate(() => {
      const review = [...document.querySelectorAll("summary")].find(
        s => s.textContent.includes("Familles avec versements provisoires"));
      if (!review) return false;
      review.click();
      review.parentElement.querySelector("button").click();
      return true;
    }));
    await p.waitText("Le solde provisoire est suspendu");
    await p.waitText("200,00");
    assert(await p.evaluate(() =>
      !document.querySelector('input[name="cash"]') &&
      new Set([...document.querySelectorAll("small")].map(s => s.textContent).filter(s => s.startsWith("PROV-"))).size === 2));
    return true;
  });
  console.log("Four isolated profiles, including recovery and duplicate delivery. Equal independent payments and matching phones flagged on restart. No provisional double counting.");
  }
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 });
}
