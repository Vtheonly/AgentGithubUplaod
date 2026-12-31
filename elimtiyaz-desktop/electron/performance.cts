import type { App, BrowserWindow } from "electron";
import { monitorEventLoopDelay } from "node:perf_hooks";

const sections = new Set([
  "login", "crm", "academics", "financials", "personnel", "workflow", "settings", "profile",
]);

// Never log URLs, query strings, record IDs, window titles or form content.
export function sectionName(url: string): string {
  const path = url.split("#/")[1];
  if (path === undefined) return "startup";
  const section = path.split(/[/?#]/, 1)[0];
  if (!section) return "dashboard";
  return sections.has(section) ? section : "other";
}

export function profileWindow(app: App, win: BrowserWindow): void {
  const loop = monitorEventLoopDelay({ resolution: 50 });
  loop.enable();
  const report = (event: string, details = {}) => {
    console.log("[desktop-perf] " + JSON.stringify({
      event, uptimeMs: Math.round(process.uptime() * 1000),
      section: sectionName(win.webContents.getURL()), ...details,
    }));
  };
  win.once("ready-to-show", () => report("ready"));
  win.on("unresponsive", () => report("unresponsive"));
  win.on("responsive", () => report("responsive"));
  win.webContents.on("did-navigate-in-page", (_event, _url, main) => {
    if (main) report("navigation");
  });
  // The first CPU reading establishes the measurement interval.
  app.getAppMetrics();
  const timer = setInterval(() => {
    if (win.isDestroyed() || win.webContents.isDestroyed()) return;
    const processes = app.getAppMetrics().map(({ type, cpu, memory }) => ({
      type,
      cpuPercent: Number(cpu.percentCPUUsage.toFixed(2)),
      workingSetKiB: memory.workingSetSize,
      privateKiB: memory.privateBytes,
    }));
    report("sample", {
      visible: win.isVisible(), focused: win.isFocused(),
      mainLoopMaxMs: Math.round(loop.max / 1e6), processes,
    });
    loop.reset();
  }, 5000);
  win.once("closed", () => {
    clearInterval(timer);
    loop.disable();
  });
}
