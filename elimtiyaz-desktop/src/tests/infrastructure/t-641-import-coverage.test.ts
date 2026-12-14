import { describe, it, expect } from "vitest";
import { deriveImportCoverage } from "../../infrastructure/excel/import-engine/reconciliation/refresh-import-coverage";
import type { Installment, Payment } from "../../domain/model/payment";

const yearForDate = async (date: string) => date < "2027-09-01" ? "year-26" : "year-27";
const tranche = (n: 0 | 1 | 2 | 3, due: number, paid: number, extra: Partial<Installment> = {}): Installment => ({
  id: `db-${3-n}`, parentId: "family", studentId: "child", category: "tuition", trancheNumber: n,
  label: `Tranche ${n}`, amountDue: due, amountPaid: paid, amountPending: 0,
  dueDate: n < 2 ? "2026-09-15" : n === 2 ? "2026-12-15" : "2027-03-15",
  paidDate: null, status: paid >= due ? "paid" : paid > 0 ? "partial" : "unpaid",
  academicYearId: "year-26", ...extra,
});
const payment = (amount: number, extra: Partial<Payment> = {}): Payment => ({
  id: "pay", tenantId: "tenant", parentId: "family", studentId: "child", receiptNumber: "IMP-child-V2",
  amount, method: "cash", status: "paid", category: "tuition", collectedAt: "2026-09-15T00:00:00Z",
  createdAt: "2026-09-15T00:00:00Z", updatedAt: "2026-09-15T00:00:00Z", ...extra,
} as Payment);
const schedule = () => [tranche(0, 25000, 25000), tranche(1, 80000, 80000), tranche(2, 80000, 0), tranche(3, 75000, 0)];

describe("T-641 persisted import coverage", () => {
  it("additional paid receipts update the old schedule through the canonical waterfall", async () => {
    const rows = schedule();
    const updates = await deriveImportCoverage({ installments: rows, payments: [payment(145000)] }, yearForDate);
    expect(updates).toEqual([{ ...rows[2], amountPaid: 40000, status: "partial" }]);
    expect(rows[2].amountPaid).toBe(0); // pure, no mutation before all guards pass
  });
  it("identical re-import and replay after a partial refresh allocate no money twice", async () => {
    const rows = schedule();
    const updates = await deriveImportCoverage({ installments: rows, payments: [payment(240000)] }, yearForDate);
    const partial = rows.map((r) => updates[0]?.id === r.id ? updates[0] : r);
    const retry = await deriveImportCoverage({ installments: partial, payments: [payment(240000)] }, yearForDate);
    expect(retry).toHaveLength(1);
    const completed = partial.map((r) => retry.find((u) => u.id === r.id) ?? r);
    expect(completed.reduce((s, r) => s+r.amountPaid, 0)).toBe(240000);
    expect(await deriveImportCoverage({ installments: completed, payments: [payment(240000)] }, yearForDate)).toEqual([]);
  });
  it("the FI tie precedes tuition T1 regardless of random database IDs", async () => {
    const updates = await deriveImportCoverage({ installments: [tranche(1, 80000, 0), tranche(0, 25000, 0)], payments: [payment(10000)] }, yearForDate);
    expect(updates.map((u) => [u.trancheNumber, u.amountPaid])).toEqual([[0, 10000]]);
  });
  it("therapy and extra-course money never enters the tuition/transport pool", async () => {
    const updates = await deriveImportCoverage({ installments: [tranche(1, 80000, 0)],
      payments: [payment(10000), payment(20000, { receiptNumber: "IMP-child-PSY1", category: "therapy_psychology" }),
        payment(20000, { receiptNumber: "IMP-child-COURS_SUP" })] }, yearForDate);
    expect(updates[0].amountPaid).toBe(10000);
  });
  it("T-660: an explicit workbook period wins over the collection year for imported coverage", async () => {
    const receipt = payment(70000, { academicYearId: "year-27", importAcademicYearId: "year-26" });
    const updates = await deriveImportCoverage({ installments: [tranche(1, 80000, 0)], payments: [receipt] }, yearForDate);
    expect(updates[0].amountPaid).toBe(70000);
    expect(receipt.academicYearId).toBe("year-27");
  });
  it("other-year receipts cannot pay this year's obligations", async () => {
    const updates = await deriveImportCoverage({ installments: [tranche(1, 80000, 0)], payments: [payment(70000, { collectedAt: "2027-09-15T00:00:00Z" })] }, yearForDate);
    expect(updates).toEqual([]);
  });
  it("persisted payment attribution takes precedence over its date", async () => {
    const updates = await deriveImportCoverage({ installments: [tranche(1, 80000, 0)], payments: [payment(10000, { academicYearId: "year-26", collectedAt: "2027-09-15T00:00:00Z" })] }, yearForDate);
    expect(updates[0].amountPaid).toBe(10000);
  });
  it("never decreases existing paid amounts when receipts were cancelled/refunded", async () => {
    await expect(deriveImportCoverage({ installments: schedule(), payments: [payment(105000, { status: "refunded" })] }, yearForDate)).rejects.toThrow(/réduire/);
  });
  it.each([
    { title: "manual receipts", rows: schedule(), payments: [payment(145000, { receiptNumber: "REC-2026-0001" })] },
    { title: "pending amounts", rows: [tranche(1, 80000, 0, { amountPending: 3000 })], payments: [payment(10000)] },
    { title: "custom schedules", rows: [tranche(1, 80000, 0, { isCustomSchedule: true })], payments: [payment(10000)] },
  ])("preserves $title for explicit review", async ({ rows, payments }) => {
    await expect(deriveImportCoverage({ installments: rows, payments }, yearForDate)).rejects.toThrow(/conservé/);
  });
  it("fails closed on unknown year and does not invent coverage", async () => {
    await expect(deriveImportCoverage({ installments: [tranche(1, 80000, 0, { academicYearId: null })], payments: [payment(10000)] }, async () => null)).rejects.toThrow(/année scolaire/);
  });
  it("preserves the obligation, metadata and existing paid date", async () => {
    const row = tranche(1, 10000, 3000, { customScheduleNote: "Prix négocié", paidDate: "2026-10-01" });
    const updates = await deriveImportCoverage({ installments: [row], payments: [payment(10000)] }, yearForDate);
    expect(updates).toEqual([{ ...row, amountPaid: 10000, status: "paid" }]);
  });
  it("overpayment remains unallocated rather than inflating a tranche", async () => {
    const updates = await deriveImportCoverage({ installments: [tranche(1, 10000, 0)], payments: [payment(30000)] }, yearForDate);
    expect(updates[0].amountPaid).toBe(10000);
  });
});

// Exercise the production Supabase seam: scoped reads, guarded coverage-only
// writes and the audit RPC. PostgreSQL E2E separately proves the actual SQL/RLS.
import type { SupabaseClient } from "@supabase/supabase-js";
import { SupabaseInstallmentRepository } from "../../infrastructure/supabase/repositories/supabase-shared-repositories";
import { MockInstallmentRepository } from "../../infrastructure/mock/repositories/financial-repository";
import { store } from "../../infrastructure/mock/repositories/mock-store";

type RawRow = Record<string, unknown>;
function coverageClient(race = false) {
  const raw: RawRow = { id: "row-1", tenant_id: "tenant", parent_id: "family", student_id: "child", category: "tuition",
    tranche_number: 1, label: "Tranche 1", amount_due: 30000, amount_paid: 10000, amount_pending: 0,
    due_date: "2026-09-15", paid_date: null, status: "partial", source_type: "bulk_import", academic_year_id: "year-26",
    updated_at: "2026-12-01T00:00:00Z", custom_schedule_note: "Conserver", is_custom_schedule: false };
  const foreign = { ...raw, id: "foreign", tenant_id: "other", amount_paid: 999 };
  const tables: Record<string, RawRow[]> = {
    installments: [raw, foreign], payments: [{ id: "pay", tenant_id: "tenant", student_id: "child", parent_id: "family",
      payment_number: "IMP-child-V3", receipt_number: "IMP-child-V3", amount: 15000, method: "cash", status: "paid",
      category: "tuition", academic_year_id: "year-26", collected_at: "2026-09-15T00:00:00Z" }],
  };
  const writes: RawRow[] = [];
  const audits: RawRow[] = [];
  const client = {
    rpc(_fn: string, args: RawRow) { audits.push(args); return Promise.resolve({ data: null, error: null }); },
    from(table: string) {
      const filters: Array<[string, unknown]> = [];
      let patch: RawRow | null = null;
      const evaluate = () => {
        if (patch && race) raw.updated_at = "2026-12-03T00:00:00Z";
        const rows = tables[table].filter((r) => filters.every(([key, value]) => r[key] === value));
        if (patch) { writes.push(patch); for (const row of rows) Object.assign(row, patch); }
        return { data: rows, error: null };
      };
      const q = {
        select() { return q; }, eq(key: string, value: unknown) { filters.push([key, value]); return q; },
        gt() { return q; }, order() { return q; }, limit() { return q; },
        update(value: RawRow) { patch = value; return q; },
        async single() { const result = evaluate(); return result.data.length === 1 ? { data: result.data[0], error: null } :
          { data: null, error: { message: "Échéancier modifié pendant l'import" } }; },
        then(resolve: (result: ReturnType<typeof evaluate>) => unknown) { return Promise.resolve(evaluate()).then(resolve); },
      };
      return q;
    },
  } as unknown as SupabaseClient;
  return { client, raw, foreign, writes, audits };
}

describe("T-641 repository coverage writes", () => {
  it("Supabase updates only coverage on the selected tenant/student, audits and is idempotent", async () => {
    const f = coverageClient();
    const previous = localStorage.getItem("el-imtiyaz.session");
    localStorage.setItem("el-imtiyaz.session", JSON.stringify({ tenantId: "tenant" }));
    try {
      const repo = new SupabaseInstallmentRepository(f.client);
      expect(await repo.refreshImportCoverage("child", "actor", "Clerk")).toEqual({ ok: true, value: 1 });
      expect(f.raw.amount_paid).toBe(15000);
      expect(f.foreign.amount_paid).toBe(999);
      expect(Object.keys(f.writes[0]).sort()).toEqual(["amount_paid", "paid_date", "status", "updated_at"]);
      expect(f.raw.custom_schedule_note).toBe("Conserver");
      expect(f.audits[0].p_action).toBe("installment.import_coverage_refreshed");
      expect(await repo.refreshImportCoverage("child")).toEqual({ ok: true, value: 0 });
    } finally {
      if (previous == null) localStorage.removeItem("el-imtiyaz.session"); else localStorage.setItem("el-imtiyaz.session", previous);
    }
  });
  it("Supabase refuses a concurrent edit rather than overwriting it", async () => {
    const f = coverageClient(true);
    const previous = localStorage.getItem("el-imtiyaz.session");
    localStorage.setItem("el-imtiyaz.session", JSON.stringify({ tenantId: "tenant" }));
    try {
      expect((await new SupabaseInstallmentRepository(f.client).refreshImportCoverage("child")).ok).toBe(false);
      expect(f.raw.amount_paid).toBe(10000);
      expect(f.audits).toEqual([]);
    } finally {
      if (previous == null) localStorage.removeItem("el-imtiyaz.session"); else localStorage.setItem("el-imtiyaz.session", previous);
    }
  });
  it("the real mock repository publishes refreshed stored rows without repricing them", async () => {
    const previousRows = store.installments;
    const previousPayments = store.payments;
    try {
      store.installments = [tranche(1, 30000, 10000, { id: "imp-row", customScheduleNote: "Prix conservé" })];
      store.payments = [payment(15000, { academicYearId: "year-26" })];
      const repo = new MockInstallmentRepository();
      expect(await repo.refreshImportCoverage("child", "actor", "Clerk")).toEqual({ ok: true, value: 1 });
      expect(store.installments[0]).toMatchObject({ amountPaid: 15000, amountDue: 30000, customScheduleNote: "Prix conservé" });
      expect(await repo.refreshImportCoverage("child")).toEqual({ ok: true, value: 0 });
    } finally { store.installments = previousRows; store.payments = previousPayments; }
  });
});
