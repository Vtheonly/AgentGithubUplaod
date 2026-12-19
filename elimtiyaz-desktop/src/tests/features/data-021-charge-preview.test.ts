import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it.each([
  ["clubs/club-detail-drawer", "buildClubEnrollmentCharge"],
  ["therapy/psychology-tab", "buildTherapyCharge"],
  ["therapy/orthophonie-tab", "buildTherapyCharge"],
])("binds the %s charge preview to the active school", (file, builder) => {
  const source = readFileSync(`src/features/academics/${file}.tsx`, "utf8");
  expect(source).toContain("if (!session?.tenantId) {");
  expect(source.includes("tenant-el-imtiyaz-oran-001")).toBe(false);
  expect(source).toMatch(new RegExp(builder + String.raw`\(\s*\{\s*tenantId:\s*session\.tenantId,`));
});
