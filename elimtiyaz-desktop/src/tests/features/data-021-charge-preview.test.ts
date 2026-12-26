import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  buildClubEnrollmentCharge, buildTherapyCharge, type NonTuitionChargeInput,
} from "../../domain/calc/ledger/non-tuition-charges";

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

const charges = [
  (input: NonTuitionChargeInput) => buildClubEnrollmentCharge(input, "chess", "Club"),
  (input: NonTuitionChargeInput) => buildTherapyCharge(input, "speech_therapy"),
  (input: NonTuitionChargeInput) => buildTherapyCharge(input, "psychology"),
];

it.each(charges)("keeps accounting scoped across a school switch and rejects an empty school", build => {
  const seed = { parentId: "parent", studentId: "child", actorId: "clerk", actorName: "Trial",
    sourceType: "manual_entry" as const, sourceId: "trial" };
  const first = build({ ...seed, tenantId: "first" });
  const second = build({ ...seed, tenantId: "second" });
  expect(first.tenantId).toBe("first");
  expect(second.tenantId).toBe("second");
  expect(() => build({ ...seed, tenantId: "  " })).toThrow(/Établissement/);
});
