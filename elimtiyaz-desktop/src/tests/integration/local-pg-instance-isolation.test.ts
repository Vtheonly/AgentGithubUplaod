/** T-643 / TEST-509: real offline servers must have independent lifetimes. */
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { Client } from "pg";
import { expect, it } from "vitest";

const script = resolve(dirname(fileURLToPath(import.meta.url)), "../../../scripts/schema-test/local-pg.mjs");
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function query(port: number) {
  const client = new Client({ host: "127.0.0.1", port, user: "postgres", database: "postgres", connectionTimeoutMillis: 1000 });
  try {
    await client.connect();
    return (await client.query("select 42 as answer")).rows[0].answer;
  } finally { await client.end().catch(() => { /* May not have connected yet. */ }); }
}

async function exited(server: ChildProcess, timeout = 5000): Promise<boolean> {
  const deadline = Date.now() + timeout;
  while (server.exitCode === null && server.signalCode === null && Date.now() < deadline) await pause(100);
  return server.exitCode !== null || server.signalCode !== null;
}

async function start(port: number, servers: ChildProcess[]) {
  const server = spawn(process.execPath, [script, "start", "--fresh", "--port", String(port)], { stdio: ["ignore", "pipe", "pipe"] });
  servers.push(server);
  let log = "";
  server.stdout?.on("data", (data) => { log += data; });
  server.stderr?.on("data", (data) => { log += data; });
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`Local PG exited before readiness: ${log}`);
    try { if (await query(port) === 42) return server; } catch { /* TCP readiness, never shared-state readiness. */ }
    await pause(200);
  }
  throw new Error(`Local PG readiness timeout: ${log}`);
}

async function stop(args: string[]) {
  const command = spawn(process.execPath, [script, "stop", ...args], { stdio: "ignore" });
  expect(await exited(command)).toBe(true);
  expect(command.exitCode).toBe(0);
}

it("T-643: explicit-port stop leaves the other server alive; default stop still stops the latest instance", async () => {
  const servers: ChildProcess[] = [];
  try {
    const a = await start(5543, servers);
    const b = await start(5544, servers);
    // The shared convenience pointer now names B. Explicit-port stop must
    // target A, and A's cleanup must never delete B's lifecycle marker.
    await stop(["--port", "5543"]);
    expect(await exited(a)).toBe(true);
    // Cross the harness's two-second watchdog interval, proving more than
    // a momentarily open socket before the other instance self-terminates.
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      expect(b.exitCode).toBeNull();
      expect(await query(5544)).toBe(42);
      await pause(250);
    }
    await stop([]);
    expect(await exited(b)).toBe(true);
  } finally {
    for (const server of servers) {
      if (server.exitCode === null && server.signalCode === null) server.kill("SIGTERM");
    }
    await Promise.all(servers.map((server) => exited(server)));
  }
}, 180_000);
