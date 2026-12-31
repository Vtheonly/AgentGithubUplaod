import { EventEmitter } from "node:events";
import { expect, it, vi } from "vitest";
import type { App, BrowserWindow } from "electron";
import { profileWindow, sectionName } from "../../../electron/performance.cts";

it("records only known sections and drops private route data", () => {
  expect(sectionName("file:///app/#/academics/class/private/grades/math")).toBe("academics");
  expect(sectionName("file:///app/#/crm?parentId=private")).toBe("crm");
  expect(sectionName("file:///app/#/private")).toBe("other");
  expect(sectionName("file:///app/#/")).toBe("dashboard");
  expect(sectionName("about:blank")).toBe("startup");
});

it("stops measuring when the window closes and logs no process metadata or IDs", () => {
  vi.useFakeTimers();
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    const app = { getAppMetrics: () => [{
      type: "Tab", name: "private", pid: 123456, cpu: { percentCPUUsage: 1.23 },
      memory: { workingSetSize: 456 },
    }] };
    const win = Object.assign(new EventEmitter(), {
      isDestroyed: () => false, isVisible: () => true, isFocused: () => true,
      webContents: Object.assign(new EventEmitter(), {
        getURL: () => "file:///private/#/crm?studentId=private", isDestroyed: () => false,
      }),
    });
    profileWindow(app as unknown as App, win as unknown as BrowserWindow);
    vi.advanceTimersByTime(5000);
    win.emit("closed");
    vi.advanceTimersByTime(5000);
    expect(log).toHaveBeenCalledTimes(1);
    const line = log.mock.calls[0][0];
    expect(line).toContain('"section":"crm"');
    expect(line).toContain('"workingSetKiB":456');
    expect(line).not.toMatch(/private|123456/);
  } finally {
    log.mockRestore();
    vi.useRealTimers();
  }
});
