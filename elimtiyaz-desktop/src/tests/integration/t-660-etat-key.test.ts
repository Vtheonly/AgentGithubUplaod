import { describe, expect, it } from "vitest";
import { etatKey, etatReceipt, etatSource, legacyEtatKey } from "../../domain/calc/payment/etat-key";

describe("T-660 dated workbook identity", () => {
  const year = "10000000-1234-4567-8765-123456789abc";
  const other = year.replace(/c$/, "d");
  const student = "student-with-dashes";
  it.each(["IMP-student-with-dashes-T1", "bulk_import|student-with-dashes:T1"])(
    "projects a proven legacy %s without rewriting another period", key => {
      expect(etatKey(key, null)).toBe(key);
      const scoped = etatKey(key, year);
      expect(scoped).not.toBe(key);
      expect(etatKey(key, other)).not.toBe(scoped);
      expect(etatKey(scoped, other)).toBe(scoped);
      expect(legacyEtatKey(scoped)).toBe(key);
    },
  );
  it("keeps the payment and ledger subject identical and preserves manual references", () => {
    expect(etatReceipt(student, "T1", year)).toBe("IMP-" + etatSource(student, "T1", year).replace(":T1", "-T1"));
    expect(etatKey("manual-001", year)).toBe("manual-001");
    expect(etatReceipt(student, "T1", "a-b")).not.toBe(etatReceipt(student, "T1", "ab"));
  });
});
