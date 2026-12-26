/**
 * T-660 / handoff §1 — the negotiated-reduction and receipt contract.
 *
 * The owner asked for the CURRENT discount behaviour to be established before
 * any policy change. This suite pins the observed behaviour with the exact
 * controlled example from the brief: 100 000 DZD scolarité and a 5 000 DZD
 * manual reduction, all other components zero.
 *
 *   1. The reduction is subtracted ONCE (devis and tranches agree).
 *   2. The sticker exception keeps the full annual quote while the family
 *      review subtotal still subtracts the reduction — the documented
 *      inconsistency (S103 §3.1), pinned here so a future fix is deliberate.
 *   3. The Settings `discounts` catalogue does not change a charge: the
 *      deterministic sibling line stays 5 000 DZD per additional child.
 *   4. The payment receipt (and its reprint) show net amounts and the
 *      allocation, with NO gross/reduction/net breakdown.
 */
import { describe, expect, it } from "vitest";
import {
  computeFamilyDevis,
  computeStudentDevisPlan,
  resolveDevisPricingBasis,
} from "../../../domain/calc/pricing/devis";
import { computeSchoolDevis } from "../../../domain/calc/pricing/school-price-matrix";
import { evaluateAllSystemDiscounts } from "../../../domain/calc/pricing/discount-engine";
import { generateAccountStatementPdf } from "../../../infrastructure/receipt-pdf/account-statement";
import { generatePaymentReceiptPdf } from "../../../infrastructure/receipt-pdf/payment-receipt";
import { extractText } from "../../_helpers/pdf-text";
import type { Payment } from "../../../domain/model/payment";
import type { PricingConfig } from "../../../domain/model/pricing";

const BASIS = resolveDevisPricingBasis(2026);

function pricingConfig(siblingAmount: number): PricingConfig {
  return {
    registrationFee: 5_000,
    registrationFeeByGrade: {},
    tuitionByGradeLevel: {},
    transportByDestination: {},
    monthlyByLevel: {},
    additionalServices: [],
    complementaryServices: [],
    secondApronFee: 2_000,
    discounts: [
      {
        id: "disc-sibling",
        tenantId: "tenant-test",
        category: "discount",
        qualifier: "sibling_fixed",
        label: "Fratrie",
        amount: siblingAmount,
        discountType: "fixed_amount",
        discountCode: "sibling_fixed",
        isActive: true,
        updatedAt: new Date().toISOString(),
        updatedBy: "test",
      },
    ],
  } as unknown as PricingConfig;
}

describe("T-660 negotiated reduction — the 100 000 + 5 000 controlled example", () => {
  it.each([
    ["2026-06-29T12:00:00Z", 5_000],
    ["2026-06-30T12:00:00Z", 5_000],
    ["2026-07-01T12:00:00Z", 0],
  ] as const)("keeps the annual suggestion separate from the negotiated reduction on %s", (paymentDate, suggestion) => {
    const config = pricingConfig(99_999);
    config.tuitionByGradeLevel["1ap"] = { annualAmount: 100_000, installments: [40_000, 30_000, 30_000] };
    const quote = computeFamilyDevis({
      students: [{ gradeLevel: "1ap", remise: 5_000, paymentPlan: "full_annual" }],
      pricingConfig: config, includeRegistration: false, includeTransport: false,
      academicYearStartYear: 2026, paymentDate,
    });
    expect(quote.totalEarlyPaymentDiscount).toBe(suggestion);
    expect(quote.perStudent[0].plan.tuitionTranches).toEqual([35_000, 30_000, 30_000]);
    expect(quote.perStudent[0].plan.devis).toBe(95_000);
    expect(quote.grandTotal).toBe(95_000);
  });

  it("subtracts the manual reduction exactly once from the quote and the first tranche", () => {
    const plan = computeStudentDevisPlan({ gradeLevel: "1ap", remise: 5_000 }, BASIS);
    // Actual 1AP basis, separate from the disposable configuration above.
    expect(plan.scolarite).toBe(220_000);
    expect(plan.remise).toBe(5_000);
    expect(plan.remiseAppliedToDevis).toBe(5_000);
    expect(plan.devis).toBe(240_000);
    // Era A charges the FI as a separate tranche 0; the tuition tranches
    // alone are tuition-only (215 000) and the FI (25 000) completes the
    // 240 000 obligation.
    const tuitionSum = plan.tuitionTranches.reduce((a, b) => a + b, 0);
    expect(tuitionSum).toBe(215_000);
    expect(tuitionSum + plan.fi).toBe(240_000);
    expect(plan.tuitionTranches[0]).toBe(84_000);
    expect(plan.tuitionTranches[1]).toBe(65_500);
    expect(plan.tuitionTranches[2]).toBe(65_500);
  });

  it.each([
    [89_000, [0, 65_500, 65_500]],
    [100_000, [0, 54_500, 65_500]],
    [154_500, [0, 0, 65_500]],
    [155_000, [0, 0, 65_000]],
    [220_000, [0, 0, 0]],
  ] as const)("applies %i in tuition order, keeping registration separate", (remise, expected) => {
    const input = { gradeLevel: "1ap" as const, remise };
    for (const plan of [computeStudentDevisPlan(input, BASIS), computeSchoolDevis(input)]) {
      expect(plan.tuitionTranches).toEqual(expected);
      expect(plan.fi).toBe(25_000);
      expect(plan.devis).toBe(245_000 - remise);
      expect(plan.tuitionTranches.reduce((a, b) => a + b, plan.fi)).toBe(plan.devis);
    }
  });

  it("protects the fee even inside a folded first installment", () => {
    const plan = computeStudentDevisPlan({ gradeLevel: "1ap", remise: 100_000 }, resolveDevisPricingBasis(2027));
    expect(plan.fiFoldedIntoFirstTranche).toBe(true);
    expect(plan.tuitionTranches).toEqual([25_000, 46_500, 73_500]);
    expect(plan.devis).toBe(145_000);
  });

  it("clamps a reduction larger than the first tranche instead of minting a negative charge", () => {
    const plan = computeStudentDevisPlan({ gradeLevel: "1ap", remise: 1_000_000 }, BASIS);
    expect(plan.tuitionTranches[0]).toBe(0);
    expect(plan.devis).toBe(245_000 - 1_000_000);
    expect(plan.tuitionTranches.every((t) => t >= 0)).toBe(true);
  });

  it("records the sticker exception but still deducts the reduction in the family subtotal", () => {
    const plan = computeStudentDevisPlan(
      { gradeLevel: "1ap", remise: 5_000, chargeStickerPrice: true },
      BASIS,
    );
    expect(plan.devis).toBe(245_000);
    expect(plan.remiseAppliedToDevis).toBe(0);
    expect(plan.tuitionTranches[0]).toBe(84_000);

    const family = computeFamilyDevis({
      students: [{ gradeLevel: "1ap", remise: 5_000, chargeStickerPrice: true, paymentPlan: "tranches" }],
      includeRegistration: true,
      includeTransport: true,
      academicYearStartYear: 2026,
    });
    // The documented inconsistency (S103 §3.1): the per-student quote keeps
    // the sticker price, while the family review subtracts the reduction.
    expect(family.perStudent[0].plan.devis).toBe(245_000);
    expect(family.subTotal).toBe(240_000);
    expect(family.grandTotal).toBe(240_000);
    expect(family.totalRemise).toBe(5_000);
  });

  it("does not let the Settings discounts catalogue change the charge engine", () => {
    // The catalogue amount is deliberately different from the canonical
    // 5 000 DZD default; the deterministic sibling line must not move.
    const config = pricingConfig(99_999);
    const family = computeFamilyDevis({
      students: [
        { gradeLevel: "1ap", paymentPlan: "tranches" },
        { gradeLevel: "2ap", paymentPlan: "tranches" },
      ],
      pricingConfig: config,
      includeRegistration: true,
      includeTransport: true,
      academicYearStartYear: 2026,
    });
    const siblingLines = family.perStudent.flatMap((line) =>
      line.discounts.filter((d) => d.code === "sibling_fixed"),
    );
    expect(siblingLines).toHaveLength(1);
    expect(siblingLines[0].amount).toBe(-5_000);
    // The engine has no catalogue input at all — the only sibling amount it
    // can use is the documented constant.
    expect(evaluateAllSystemDiscounts({
      grossScolarite: 220_000,
      childIndex: 2,
      paymentPlan: "tranches",
      paymentDate: "2026-10-01",
      academicYearStartYear: 2026,
    }).find((d) => d.code === "sibling_fixed")?.amount).toBe(-5_000);
  });
});

describe("T-660 payment receipt — the reduction is not itemised on the receipt", () => {
  const payment: Payment = {
    id: "pay-receipt-contract",
    tenantId: "tenant-test",
    receiptNumber: "REC-2026-000951",
    parentId: "par-test",
    studentId: null,
    amount: 95_000,
    method: "cash",
    status: "paid",
    category: "tuition",
    installmentId: "inst-1",
    proofUrl: null,
    notes: null,
    collectedBy: "Comptoir",
    collectedAt: "2026-10-01T10:00:00.000Z",
    academicYearId: null,
    expectedAmount: 95_000,
    excessAmount: 0,
  } as unknown as Payment;

  const coverage = {
    allocations: [{
      id: "alloc-1",
      paymentId: payment.id,
      chargeId: null,
      installmentId: "inst-1",
      category: "tuition" as const,
      allocatedAmount: 95_000,
      label: "Tranche 1",
      createdAt: "2026-10-01T10:00:00.000Z",
    }],
    installments: [{
      id: "inst-1",
      tenantId: "tenant-test",
      parentId: "par-test",
      studentId: null,
      category: "tuition" as const,
      trancheNumber: 1 as const,
      label: "Tranche 1",
      amountDue: 95_000,
      amountPaid: 95_000,
      amountPending: 0,
      dueDate: "2026-09-15",
      paidDate: "2026-10-01",
      status: "paid" as const,
      academicYearId: null,
    }],
    familyPayments: [payment],
    academicYears: [],
  };

  it("prints the net amount and allocation, with no gross/reduction/net breakdown", async () => {
    const bytes = await generatePaymentReceiptPdf(payment, null, coverage);
    const text = await extractText(bytes);
    expect(text).toContain("95 000");
    expect(text).toContain("AFFECTATION / COUVERTURE");
    expect(text).toContain("Tranche 1");
    expect(text).toContain("Prix justifié (net)");
    expect(text).toContain("Reste à payer");
    // Current contract: no reduction line, no gross-before-reduction line.
    expect(text.toLowerCase()).not.toContain("remise");
    expect(text).not.toContain("avant remise");
    expect(text).not.toContain("Remises appliquées");
  });

  it("shows the net balance without itemising the negotiated reduction on the family statement", async () => {
    const parent = { firstName: "Camille", lastName: "Exemple", displayName: "Camille Exemple",
      code: "DEMO", phone: "0000000000", email: "demo@example.invalid" };
    const bytes = await generateAccountStatementPdf([payment], parent, {
      allocationsByPayment: new Map([[payment.id, coverage.allocations]]),
      installments: coverage.installments,
    });
    const statement = await extractText(bytes);
    expect(statement).toContain("95 000");
    expect(statement).toContain("Prix justifié (net)");
    expect(statement).toContain("Reste à payer");
    expect(statement).not.toMatch(/remise/i);
  });

  it("reprints the same document (the reprint path calls the same generator)", async () => {
    const first = await extractText(await generatePaymentReceiptPdf(payment, null, coverage));
    const reprint = await extractText(await generatePaymentReceiptPdf(payment, null, coverage));
    expect(reprint).toBe(first);
  });
});
