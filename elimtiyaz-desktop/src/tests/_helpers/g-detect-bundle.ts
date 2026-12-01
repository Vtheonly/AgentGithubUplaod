/**
 * The G-DETECT harness (EXECUTION-PLAN §16.3) — the shared bundle builder
 * for the G-DETECT-1 (zero false positives per real workbook, individually)
 * and G-DETECT-2 (adversarial planted-error corpus) acceptance-gate suites.
 *
 * One workbook imports into its OWN fresh in-memory bundle through the
 * canonical ImportEngine + RepositoryStorageAdapter (the t-105/t-414 fast
 * stub convention — each stub satisfies the repository interface, it is NOT
 * a parallel implementation of anything canonical). The stubs honor the
 * DOCUMENTED repository contracts the real twins honor:
 *   - `collect()` is idempotent by receiptNumber (the deterministic import
 *     receipts make re-imports no-ops);
 *   - `input.collectedAt` is PRESERVED (the period anchors — the
 *     CollectPaymentInput contract: "the repository uses now() only when
 *     omitted") — the G-DETECT-2 date-seeded plants depend on this.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { ImportEngine } from "../../infrastructure/excel/import-engine";
import { RepositoryStorageAdapter } from "../../infrastructure/excel/import-engine/storage/repository-adapter";
import type { ParentRepository, StudentRepository, LedgerRepository, PaymentRepository, InstallmentRepository, Observable, ImportInstallmentInput } from "../../domain/repository/repository";
import type { Result } from "../../core/result";
import { Ok, Err } from "../../core/result";
import { Errors } from "../../core/app-error";
import type { Parent, CreateParentInput, UpdateParentInput } from "../../domain/model/parent";
import type { Student, CreateStudentInput } from "../../domain/model/student";
import type { LedgerEntry } from "../../domain/model/ledger";
import type { Payment, Installment, PaymentCategory } from "../../domain/model/payment";
import { SubjectBehavior } from "../../infrastructure/mock/subject-behavior";


// ── Workbook locations (the §17.3 byte-pinned forensic evidence) ──────────
const REPO_ROOT = path.resolve(__dirname, "../../..");
function findFirst(candidates: readonly string[]): string | undefined {
  return candidates.find((p) => fs.existsSync(p));
}
export const OLD_XLSX_PATH = findFirst([
  path.join(REPO_ROOT, "Excel", "Suivis clients  2026_2027.xlsx"), // double space — real file
  path.join(REPO_ROOT, "..", "Excel", "Suivis clients  2026_2027.xlsx"),
  path.join(REPO_ROOT, "Suivis clients  2026_2027.xlsx"),
]);
export const NEW_XLSX_PATH = findFirst([
  path.join(REPO_ROOT, "Excel", "2027-2026.xlsx"),
  path.join(REPO_ROOT, "..", "Excel", "2027-2026.xlsx"),
  path.join(REPO_ROOT, "2027-2026.xlsx"),
]);

export const TEST_TIMEOUT_MS = 300_000; // the real ~1 100-row pipeline + the full detector

// ── Fast in-memory stub repositories (the t-105 convention) ────────────────

class FastParentRepo implements ParentRepository {
  readonly rows = new Map<string, Parent>();
  private readonly cache = new SubjectBehavior<Parent[]>([]);
  observe(): Observable<Parent[]> { return this.cache; }
  observeById(id: string): Observable<Parent | null> {
    return new SubjectBehavior<Parent | null>(this.rows.get(id) ?? null);
  }
  async search(query: string): Promise<Result<Parent[]>> {
    const q = query.toLowerCase().trim();
    if (!q) return Ok([...this.rows.values()]);
    return Ok([...this.rows.values()].filter((p) =>
      `${p.firstName} ${p.lastName} ${p.displayName ?? ""} ${p.phone} ${p.code}`.toLowerCase().includes(q),
    ));
  }
  async createParent(input: CreateParentInput): Promise<Result<Parent>> {
    const id = `par-${String(this.rows.size + 1).padStart(3, "0")}`;
    const now = new Date().toISOString();
    const parent: Parent = {
      id, tenantId: "test-tenant",
      code: `PAR-GD1-${id.slice(-4)}`,
      firstName: input.firstName, lastName: input.lastName,
      displayName: input.displayName ?? null,
      gender: input.gender, phone: input.phone,
      whatsapp: input.whatsapp ?? null, email: input.email ?? null,
      occupation: input.occupation ?? null, address: input.address ?? null,
      cityTier: input.cityTier ?? null,
      transportDestination: input.transportDestination ?? null,
      preferredLanguage: input.preferredLanguage ?? "fr",
      avatarUrl: null, createdAt: now, updatedAt: now,
    };
    this.rows.set(id, parent);
    this.cache.set([...this.rows.values()]);
    return Ok(parent);
  }
  async updateParent(id: string, updates: UpdateParentInput): Promise<Result<Parent>> {
    const existing = this.rows.get(id);
    if (!existing) return Err(Errors.notFound("Parent", id));
    const updated = { ...existing, ...updates } as Parent;
    this.rows.set(id, updated);
    this.cache.set([...this.rows.values()]);
    return Ok(updated);
  }
  async deleteParent(id: string): Promise<Result<void>> {
    this.rows.delete(id);
    this.cache.set([...this.rows.values()]);
    return Ok(undefined);
  }
}

class FastStudentRepo implements StudentRepository {
  readonly rows = new Map<string, Student>();
  private readonly cache = new SubjectBehavior<Student[]>([]);
  observe(): Observable<Student[]> { return this.cache; }
  observeByParent(parentId: string): Observable<Student[]> {
    return new SubjectBehavior<Student[]>([...this.rows.values()].filter((s) => s.parentId === parentId));
  }
  observeByClass(classId: string): Observable<Student[]> {
    return new SubjectBehavior<Student[]>([...this.rows.values()].filter((s) => s.classId === classId));
  }
  observeById(id: string): Observable<Student | null> {
    return new SubjectBehavior<Student | null>(this.rows.get(id) ?? null);
  }
  async search(query: string): Promise<Result<Student[]>> {
    const q = query.toLowerCase().trim();
    if (!q) return Ok([...this.rows.values()]);
    return Ok([...this.rows.values()].filter((s) =>
      `${s.firstName} ${s.lastName} ${s.displayName ?? ""} ${s.code}`.toLowerCase().includes(q),
    ));
  }
  async createStudent(parentId: string, input: CreateStudentInput): Promise<Result<Student>> {
    const id = `stu-${String(this.rows.size + 1).padStart(4, "0")}`;
    const now = new Date().toISOString();
    const student: Student = {
      id, tenantId: "test-tenant", parentId,
      code: `ELV-GD1-${id.slice(-4)}`,
      firstName: input.firstName, lastName: input.lastName,
      displayName: input.displayName ?? null,
      birthDate: input.birthDate ?? null, gender: input.gender,
      level: input.level, gradeYear: input.gradeYear ?? 1,
      gradeLevel: input.gradeLevel ?? "1ap",
      transportTier: input.transportTier ?? null,
      classId: null, photoUrl: null, medicalNotes: null,
      status: "active", paymentPlan: input.paymentPlan ?? "tranches",
      enrollmentDate: now.slice(0, 10),
      createdAt: now, updatedAt: now,
    } as unknown as Student;
    this.rows.set(id, student);
    this.cache.set([...this.rows.values()]);
    return Ok(student);
  }
  async updateStudent(id: string, updates: Partial<CreateStudentInput>): Promise<Result<Student>> {
    const existing = this.rows.get(id);
    if (!existing) return Err(Errors.notFound("Student", id));
    const updated = { ...existing, ...updates } as Student;
    this.rows.set(id, updated);
    this.cache.set([...this.rows.values()]);
    return Ok(updated);
  }
  async deleteStudent(): Promise<Result<void>> { return Ok(undefined); }
  async batchRegister(): Promise<Result<import("../../domain/model/student").BatchRegistrationResult>> {
    return Err(Errors.server("not implemented in stub"));
  }
  async promote(): Promise<Result<Student[]>> {
    return Err(Errors.server("not implemented in stub"));
  }
  async addStudentDocument(): Promise<Result<import("../../domain/model/student").StudentDocument>> {
    return Err(Errors.server("not implemented in stub"));
  }
  async removeStudentDocument(): Promise<Result<void>> { return Ok(undefined); }
}

class FastLedgerRepo implements LedgerRepository {
  readonly rows: LedgerEntry[] = [];
  observe(): Observable<LedgerEntry[]> { return new SubjectBehavior<LedgerEntry[]>(this.rows); }
  observeByParent(): Observable<LedgerEntry[]> { return new SubjectBehavior<LedgerEntry[]>(this.rows); }
  observeByAccount(): Observable<LedgerEntry[]> { return new SubjectBehavior<LedgerEntry[]>(this.rows); }
  async append(entry: LedgerEntry): Promise<Result<LedgerEntry>> {
    this.rows.push(entry);
    return Ok(entry);
  }
  async appendMany(entries: readonly LedgerEntry[]): Promise<Result<readonly LedgerEntry[]>> {
    this.rows.push(...entries);
    return Ok(entries);
  }
  async bulkAppend(entries: readonly LedgerEntry[]): Promise<Result<readonly LedgerEntry[]>> {
    this.rows.push(...entries);
    return Ok(entries);
  }
  async reverse(_originalId: string): Promise<Result<LedgerEntry>> {
    return Err(Errors.notFound("LedgerEntry", _originalId));
  }
  async summary(): Promise<Result<import("../../domain/model/ledger").ParentLedgerSummary>> {
    return Err(Errors.server("not implemented in stub"));
  }
  async reconcile(): Promise<Result<import("../../domain/calc/reconcile").ReconciliationReport>> {
    return Err(Errors.server("not implemented in stub"));
  }
}

class FastPaymentRepo implements PaymentRepository {
  readonly rows = new Map<string, Payment>();
  private readonly cache = new SubjectBehavior<Payment[]>([]);
  observe(): Observable<Payment[]> { return new SubjectBehavior<Payment[]>([...this.rows.values()]); }
  observeByParent(parentId: string): Observable<Payment[]> {
    return new SubjectBehavior<Payment[]>([...this.rows.values()].filter((p) => p.parentId === parentId));
  }
  observeByStudent(studentId: string): Observable<Payment[]> {
    return new SubjectBehavior<Payment[]>([...this.rows.values()].filter((p) => p.studentId === studentId));
  }
  observeById(id: string): Observable<Payment | null> {
    return new SubjectBehavior<Payment | null>(this.rows.get(id) ?? null);
  }
  async collect(input: import("../../domain/model/payment").CollectPaymentInput, _collectedBy: string): Promise<Result<Payment>> {
    // Idempotent by receiptNumber — the adapter's deterministic receipt
    // numbers make re-imports no-ops (the documented contract).
    const receiptNumber = input.receiptNumber ?? `REC-${Date.now()}`;
    const existing = [...this.rows.values()].find((p) => p.receiptNumber === receiptNumber);
    if (existing) return Ok(existing);
    const id = `pay-${String(this.rows.size + 1).padStart(4, "0")}`;
    const now = new Date().toISOString();
    const payment: Payment = {
      id,
      tenantId: "test-tenant",
      receiptNumber,
      parentId: input.parentId,
      studentId: input.studentId,
      amount: input.amount,
      method: input.method,
      status: "paid",
      category: input.category,
      installmentId: input.installmentId ?? null,
      proofUrl: input.proofUrl ?? null,
      notes: input.notes ?? null,
      collectedBy: _collectedBy,
      // The documented repository contract: the importer-supplied date is
      // PRESERVED (the period anchors — CollectPaymentInput.collectedAt);
      // the repository clock is the fallback ONLY when omitted.
      collectedAt: input.collectedAt ?? now,
      createdAt: now,
      updatedAt: now,
    };
    this.rows.set(id, payment);
    this.cache.set([...this.rows.values()]);
    return Ok(payment);
  }
  async refund(): Promise<Result<Payment>> { return Err(Errors.server("not implemented in stub")); }
  async markCleared(): Promise<Result<Payment>> { return Err(Errors.server("not implemented in stub")); }
  async markBounced(): Promise<Result<Payment>> { return Err(Errors.server("not implemented in stub")); }
  async adjust(): Promise<Result<import("../../domain/model/payment").AccountAdjustment>> { return Err(Errors.server("not implemented in stub")); }
  async generateReceipt(): Promise<Result<import("../../domain/model/payment").Receipt>> { return Err(Errors.server("not implemented in stub")); }
  async appendManualCharge(): Promise<Result<LedgerEntry>> { return Err(Errors.server("not implemented in stub")); }
  async seed(): Promise<void> { /* no-op */ }
}

class FastInstallmentRepo implements InstallmentRepository {
  readonly rows = new Map<string, Installment>();
  observe(): Observable<Installment[]> { return new SubjectBehavior<Installment[]>([...this.rows.values()]); }
  observeByParent(): Observable<Installment[]> { return new SubjectBehavior<Installment[]>([...this.rows.values()]); }
  observeByStudent(): Observable<Installment[]> { return new SubjectBehavior<Installment[]>([...this.rows.values()]); }
  observeById(id: string): Observable<Installment | null> {
    return new SubjectBehavior<Installment | null>(this.rows.get(id) ?? null);
  }
  async markPaid(): Promise<Result<Installment>> { return Err(Errors.server("not implemented in stub")); }
  async allocatePayment(): Promise<Result<import("../../domain/calc/payment/waterfall-allocator").AllocationResult>> {
    return Err(Errors.server("not implemented in stub"));
  }
  async updateDueDate(): Promise<Result<Installment>> { return Err(Errors.server("not implemented in stub")); }
  async regenerateForCycle(): Promise<Result<readonly Installment[]>> { return Err(Errors.server("not implemented in stub")); }
  async findOverdue(): Promise<Result<readonly Installment[]>> { return Err(Errors.server("not implemented in stub")); }
  async importInstallment(input: ImportInstallmentInput): Promise<Result<Installment>> {
    const result = await this.bulkImportInstallments([input]);
    if (!result.ok) return result as Result<Installment>;
    return Ok(result.value[0]);
  }
  async bulkImportInstallments(inputs: readonly ImportInstallmentInput[]): Promise<Result<readonly Installment[]>> {
    const out: Installment[] = [];
    for (const input of inputs) {
      const inst = {
        id: `imp-${input.parentId}-${input.studentId}-${input.category}-${input.trancheNumber}`,
        tenantId: "test-tenant",
        parentId: input.parentId,
        studentId: input.studentId,
        category: input.category as PaymentCategory,
        label: input.label,
        trancheNumber: input.trancheNumber,
        amountDue: input.amountDue,
        amountPaid: input.amountPaid,
        amountPending: 0,
        dueDate: input.dueDate,
        status: "pending",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as unknown as Installment;
      this.rows.set(inst.id, inst);
      out.push(inst);
    }
    return Ok(out);
  }
}

export interface GdBundle {
  parents: FastParentRepo;
  students: FastStudentRepo;
  ledger: FastLedgerRepo;
  payments: FastPaymentRepo;
  installments: FastInstallmentRepo;
  importWarnings: { rule: string; message: string }[];
}

export function makeEngineParts() {
  const parents = new FastParentRepo();
  const students = new FastStudentRepo();
  const ledger = new FastLedgerRepo();
  const payments = new FastPaymentRepo();
  const installments = new FastInstallmentRepo();
  const engine = new ImportEngine({
    storage: new RepositoryStorageAdapter({
      parents, students, ledger, payments, installments,
      tenantId: "test-tenant",
      actorId: "test-actor",
      actorName: "Test Actor",
    }),
    auditSink: { async logAction() { /* no-op */ } },
  });
  return { engine, parents, students, ledger, payments, installments };
}

/** Import ONE workbook ALONE into its own fresh bundle (no combined runs). */
export async function importWorkbookAlone(xlsxPath: string): Promise<GdBundle> {
  const parts = makeEngineParts();
  const bytes = new Uint8Array(fs.readFileSync(xlsxPath));
  const importWarnings: { rule: string; message: string }[] = [];
  const ctx = await parts.engine.importFile(bytes, xlsxPath, { dryRun: false });
  for (const w of ctx.warnings ?? []) {
    importWarnings.push({ rule: w.rule, message: w.message });
  }
  return { ...parts, importWarnings };
}


export {
  FastParentRepo,
  FastStudentRepo,
  FastLedgerRepo,
  FastPaymentRepo,
  FastInstallmentRepo,
};
