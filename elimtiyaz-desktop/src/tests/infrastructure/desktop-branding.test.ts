import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (file: string) => readFileSync(resolve(root, file));

describe("Desktop branding", () => {
  it("ships a square PNG at the relative URL used by the file-based renderer", () => {
    const png = read("public/intro-logo.png");
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([512, 512]);
    expect(read("index.html").toString()).toContain('href="./intro-logo.png"');
  });

  it("includes small and high-DPI Windows icons with complete image data", () => {
    const manifest = JSON.parse(read("package.json").toString());
    const ico = read(manifest.build.win.icon);
    expect(ico.readUInt32LE(0)).toBe(65536);
    const count = ico.readUInt16LE(4);
    const sizes = new Set<number>();
    for (let i = 0; i < count; i++) {
      const entry = 6 + i * 16;
      const size = ico[entry] || 256;
      const length = ico.readUInt32LE(entry + 8);
      const offset = ico.readUInt32LE(entry + 12);
      expect(ico[entry + 1] || 256).toBe(size);
      expect(offset).toBeGreaterThanOrEqual(6 + count * 16);
      expect(length).toBeGreaterThan(0);
      expect(offset + length).toBeLessThanOrEqual(ico.length);
      sizes.add(size);
    }
    for (const size of [16, 24, 32, 48, 64, 128, 256]) expect(sizes.has(size)).toBe(true);
  });
});
