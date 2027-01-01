/**
 * t-arch052-mock-aging-basis.test.ts — ARCH-052 (the bounded Session-69
 * verification increment): the mock twin's debtByAgingForRange PINNED to
 * the canonical DATA-046 basis (only the strictly-past portion ages; a
 * not-yet-due row is « à échoir », never aging).
 *
 * THE SESSION-69 FINDING: the registered divergence ("the mock ages the
 * parent-level ledger balance, no strictly-past exclusion") is NOT
 * reproducible on today's tree — `computeAccountBalance`'s as-of filter
 * (`isAtOrBefore(e.at, now)`) already excludes future-dated charges from
 * every balance, and T-353's year scoping fences the window. These
 * controls therefore PASS on the pre-change tree: they are the REGRESSION
 * PIN for the conformance (the exact basis the BUG-074 `overdueOnly`
 * lineage filter replays as the aging-card total's basis), plus the
 * documented residual: a MIXED account (earlier past-due charges + a
 * later future charge) ages its past charges' balance — the same
 * installment-level semantics the Supabase twin applies.
 *
 * Run:
 *   npx vitest run src/tests/features/dashboard/t-arch052-mock-aging-basis.test.ts
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

import { store } from "../../../infrastructure/mock/repositories/mock-store";
import { MockDashboardRepository } from "../../../infrastructure/mock/repositories/dashboard-repository";
import type { LedgerEntry } from "../../../domain/model/ledger";

/** A deterministic charge entry for the fixture ledger. */
function charge(
  id: string,
  parentId: string,
  accountId: string,
  amount: number,
  at: Date,
): LedgerEntry {
  return {
    id,
    tenantId: "tenant-1",
    accountId,
    parentId,
    studentId: null,
    category: null,
    amount,
    type: "charge",
    sourceType: "installment",
    sourceId: `ins-${id}`,
    method: null,
    at: at.toISOString(),
    note: null,
    createdBy: "test",
    createdAt: at.toISOString(),
  } as unknown as LedgerEntry;
}

const NOW = new Date("2026-12-15T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
const daysAhead = (n: number) => new Date(NOW.getTime() + n * 86_400_000);

const YEAR = `${NOW.getFullYear()}-${NOW.getFullYear() + 1}`;

let ledgerBefore: LedgerEntry[];
let parentsBefore: typeof store.parents;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  ledgerBefore = [...store.ledger];
  parentsBefore = [...store.parents];
  // The isolated fixture ledger: exactly two parents, nothing else.
  store.ledger = [
    // Parent A: ONE past-due account (45 days late, 100_000) + ONE
    // not-yet-due account (a future tranche, 60_000) — the mixed case.
    charge("led-a1", "par-arch052-a", "acc-a-t1", 100_000, daysAgo(45)),
    charge("led-a2", "par-arch052-a", "acc-a-t2", 60_000, daysAhead(60)),
    // Parent B: ONLY a not-yet-due account (a future T2 tranche) — the
    // pure « à échoir » case.
    charge("led-b1", "par-arch052-b", "acc-b-t2", 50_000, daysAhead(90)),
  ];
  store.parents = [
    ...parentsBefore.filter(
      (p) => p.id !== "par-arch052-a" && p.id !== "par-arch052-b",
    ),
    {
      id: "par-arch052-a",
      tenantId: "tenant-1",
      code: "PAR-A052",
      firstName: "A",
      lastName: "Mixed",
      displayName: null,
      email: null,
      phone: null,
      address: null,
      status: "active",
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    } as unknown as (typeof store.parents)[number],
    {
      id: "par-arch052-b",
      tenantId: "tenant-1",
      code: "PAR-B052",
      firstName: "B",
      lastName: "FutureOnly",
      displayName: null,
      email: null,
      phone: null,
      address: null,
      status: "active",
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    } as unknown as (typeof store.parents)[number],
  ];
});

afterEach(() => {
  vi.useRealTimers();
  store.ledger = ledgerBefore;
  store.parents = parentsBefore;
});

describe("ARCH-052 — the mock aging basis is the canonical DATA-046 basis", () => {
  it("a parent with only not-yet-due balances contributes NOTHING to any bucket (à échoir never ages)", async () => {
    const repo = new MockDashboardRepository();
    const res = await repo.debtByAgingForRange(YEAR);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // Parent B's 50_000 must not reach any bucket.
    const sum = res.value.reduce((s, b) => s + b.amount, 0);
    expect(sum).toBe(100_000); // ONLY parent A's past-due account
    const b030 = res.value.find((b) => b.bucket === "0_30");
    const b3160 = res.value.find((b) => b.bucket === "31_60");
    expect(b030?.amount).toBe(0);
    expect(b3160?.amount).toBe(100_000); // 45 days late → the 31_60 band
    expect(b3160?.debtorCount).toBe(1); // parent B is not a debtor
  });

  it("a parent with one past-due account ages ONLY that account's balance — never the not-yet-due sibling", async () => {
    const repo = new MockDashboardRepository();
    const res = await repo.debtByAgingForRange(YEAR);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const b3160 = res.value.find((b) => b.bucket === "31_60");
    // 100_000 (the past-due account) — NOT 160_000 (the full outstanding).
    expect(b3160?.amount).toBe(100_000);
  });

  it("the documented residual: a MIXED account (earlier past-due charge + later future charge) ages its past charges' balance — the installment-level semantics", async () => {
    // Parent C: ONE account with an earlier past-due charge (100_000, 40
    // days late) and a LATER future-dated charge (a next-tranche charge
    // dated ahead). The as-of balance counts only the past charge; the
    // aging buckets it at 31_60 — matching the Supabase twin's
    // per-installment aging (the earlier past-due installment ages).
    store.ledger = [
      ...store.ledger,
      charge("led-c1", "par-arch052-c", "acc-c-mixed", 100_000, daysAgo(40)),
      charge("led-c2", "par-arch052-c", "acc-c-mixed", 70_000, daysAhead(30)),
    ];
    store.parents = [
      ...store.parents,
      {
        id: "par-arch052-c",
        tenantId: "tenant-1",
        code: "PAR-C052",
        firstName: "C",
        lastName: "Mixed",
        displayName: null,
        email: null,
        phone: null,
        address: null,
        status: "active",
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
      } as unknown as (typeof store.parents)[number],
    ];
    const repo = new MockDashboardRepository();
    const res = await repo.debtByAgingForRange(YEAR);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const b3160 = res.value.find((b) => b.bucket === "31_60");
    // 100_000 (the past-due charge) + parent A's 100_000 = 200_000; the
    // future-dated 70_000 never reaches a bucket.
    expect(b3160?.amount).toBe(200_000);
    expect(b3160?.debtorCount).toBe(2); // parents A and C — B stays out
  });

  it("the year-window scoping is preserved (a far-past year returns all-zero buckets)", async () => {
    const repo = new MockDashboardRepository();
    const far = await repo.debtByAgingForRange("1990-1991");
    expect(far.ok).toBe(true);
    if (!far.ok) return;
    for (const bucket of far.value) {
      expect(bucket.amount).toBe(0);
      expect(bucket.debtorCount).toBe(0);
    }
  });
});
