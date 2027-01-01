import { currentSchoolStartYear } from "../../../domain/calc/shared/dates";
/**
 * Mock StudentRepository — in-memory CRUD for students with reactive
 * observation, batch registration (atomic with rollback), and promotion.
 *
 * Extracted from `mock-repositories.ts` in iteration 2 of the platform-wide
 * refactor. Behavior preserved verbatim — including the iteration 6 logic
 * for atomic batch registration with snapshot-based rollback.
 */
import type {
  StudentRepository,
  Observable,
} from "../../../domain/repository/repository";
import type { Result } from "../../../core/result";
import { Ok, Err } from "../../../core/result";
import { Errors } from "../../../core/app-error";
import { AuditActions } from "../../../core/audit-actions";
import { studentCode } from "../../../core/format/id";
import { derived } from "../subject-behavior";
import type {
  Student,
  CreateStudentInput,
  UpdateStudentInput,
  BatchRegistrationInput,
  BatchRegistrationResult,
  GradeLevel,
  StudentDocument,
  StudentDocumentDraft,
} from "../../../domain/model/student";
import { gradeLevelFromLevelYear } from "../../../domain/model/student";
import { normalizeTrackCode } from "../../../domain/model/filiere";
import { store, TENANT_ID, appendAudit, nowIso, delay, recomputeClassEnrolledCounts } from "./mock-store";
import type { Parent } from "../../../domain/model/parent";
import { dispatchStudentEnrolled } from "./workflow-event-bridge";
import { defaultPricingConfig } from "../pricing-seed";
import {
  getOfficialTuitionDueDates,
} from "../../../domain/calc/pricing";
import {
  computeStudentDevisPlan,
  resolveDevisPricingBasis,
} from "../../../domain/calc/pricing/devis";
import { createChargeEntry } from "../../../domain/calc/ledger/entries";
import type { LedgerEntry } from "../../../domain/model/ledger";
import type { Installment } from "../../../domain/model/payment";
import { MockParentRepository } from "./parent-repository";
import type { AppError } from "../../../core/result";

export class MockStudentRepository implements StudentRepository {
  observe(): Observable<Student[]> {
    return store.students$;
  }

  observeByParent(parentId: string): Observable<Student[]> {
    // FIX (reactivity): derive from the store stream so the parent drawer's
    // children list updates when students are created/edited/deleted.
    return derived([store.students$], () => store.students.filter((s) => s.parentId === parentId));
  }

  observeByClass(classId: string): Observable<Student[]> {
    return derived([store.students$], () => store.students.filter((s) => s.classId === classId));
  }

  observeById(id: string): Observable<Student | null> {
    return derived([store.students$], () => store.students.find((s) => s.id === id) ?? null);
  }

  async search(query: string): Promise<Result<Student[]>> {
    await delay(120);
    const q = query.toLowerCase().trim();
    if (!q) return Ok([...store.students]);
    return Ok(
      store.students.filter((s) =>
        `${s.firstName} ${s.lastName} ${s.code}`.toLowerCase().includes(q),
      ),
    );
  }

  async createStudent(parentId: string, input: CreateStudentInput): Promise<Result<Student>> {
    await delay(200);
    const year = new Date().getFullYear();
    // FIX (id collisions): derive the next sequence from the MAX existing
    // numeric suffix instead of `length + 1` — after a delete, `length + 1`
    // could reuse an id that still exists (duplicate React keys, wrong drawer).
    const seq = nextStudentSeq();
    // Iteration 6: derive gradeLevel if not provided explicitly.
    const gradeLevel: GradeLevel = input.gradeLevel ?? gradeLevelFromLevelYear(input.level, input.gradeYear);
    const student: Student = {
      id: `stu-${String(seq).padStart(3, "0")}`,
      tenantId: TENANT_ID,
      code: studentCode(year, seq),
      parentId,
      firstName: input.firstName,
      middleName: input.middleName ?? null,
      lastName: input.lastName,
      displayName: input.displayName ?? `${input.firstName} ${input.lastName}`.trim(),
      gender: input.gender,
      birthDate: input.birthDate,
      enrollmentDate: nowIso(),
      level: input.level,
      gradeYear: input.gradeYear,
      gradeLevel,
      // T-401: the academic classification (normalized like the SQL side).
      filiereCode: normalizeTrackCode(input.filiereCode),
      specialiteCode: normalizeTrackCode(input.specialiteCode),
      classId: input.classId ?? null,
      photoUrl: null,
      medicalNotes: input.medicalNotes ?? null,
      transportTier: input.transportTier ?? null,
      status: "active",
      // T-437 (INV-24a): the pre-admission origin (mock/production parity
      // with the 0128 columns).
      origin: input.origin ?? null,
      paymentPlan: input.paymentPlan ?? "tranches",
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    store.students.unshift(student);
    // DATA-064 (T-532): a created student WITH a class assignment is a
    // roster write — the target class's enrolledCount follows immediately.
    if (student.classId) {
      recomputeClassEnrolledCounts([student.classId]);
    }
    store.notifyStudents();
    appendAudit({
      action: AuditActions.StudentCreate,
      entityType: "student",
      entityId: student.id,
      actorId: "usr-current",
      actorName: "Session courante",
      diff: { before: null, after: { code: student.code } },
    });
    return Ok(student);
  }

  /**
   * T-421 (IMPORT-119): the mock has NO upsert semantics (a plain insert —
   * duplicates are the caller's problem), so the tracked variant always
   * reports wasInserted: true. Tests that need to simulate the Supabase
   * upsert-match (wasInserted: false) wrap or subclass this method.
   */
  async createStudentTracked(
    parentId: string,
    input: CreateStudentInput,
  ): Promise<Result<{ student: Student; wasInserted: boolean }>> {
    const result = await this.createStudent(parentId, input);
    return result.ok ? Ok({ student: result.value, wasInserted: true }) : result;
  }

  async updateStudent(id: string, updates: UpdateStudentInput, expectedUpdatedAt?: string): Promise<Result<Student>> {
    await delay(180);
    const idx = store.students.findIndex((s) => s.id === id);
    if (idx < 0) return Err(Errors.notFound("Student", id));
    const before = store.students[idx];
    if (expectedUpdatedAt !== undefined && before.updatedAt !== expectedUpdatedAt) {
      return Err(Errors.conflict("Stale student edit", "Cette fiche a changé. Copiez vos modifications puis rouvrez la fiche."));
    }
    // Iteration 6: re-derive gradeLevel if level/gradeYear were updated.
    const newLevel = updates.level ?? before.level;
    const newYear = updates.gradeYear ?? before.gradeYear;
    const newGradeLevel: GradeLevel =
      updates.gradeLevel ?? gradeLevelFromLevelYear(newLevel, newYear);
    const after: Student = {
      ...before,
      ...updates,
      // T-407 (mock/Supabase parity): normalize the classification at the
      // store boundary — the Supabase layer normalizes "general" → NULL at
      // its wire (updateStudent's patch), so the mock's store (its wire)
      // must too, or mock mode drifts from production on every « Générale »
      // selection (the edit modal used to send the literal "general").
      ...(updates.filiereCode !== undefined
        ? { filiereCode: normalizeTrackCode(updates.filiereCode) }
        : {}),
      ...(updates.specialiteCode !== undefined
        ? { specialiteCode: normalizeTrackCode(updates.specialiteCode) }
        : {}),
      level: newLevel,
      gradeYear: newYear,
      gradeLevel: newGradeLevel,
      updatedAt: nowIso(),
    };
    store.students[idx] = after;
    // DATA-064 (T-532, GitHub issue #32 §6): a classId-changing write is a
    // ROSTER write — the affected classes' enrolledCount (the old class of
    // a move AND the new one) recompute through the ONE counting rule and
    // push classes$ in the same cycle, so the class cards / level badges /
    // year-drawer KPIs can never contradict the roster the class-detail
    // page renders (the create-class link loop's "0 élèves" card next to
    // its "N élève(s) affecté(s)" toast was this seam's most visible
    // symptom).
    if (updates.classId !== undefined) {
      recomputeClassEnrolledCounts([before.classId, after.classId]);
    }
    store.notifyStudents();
    appendAudit({
      action: AuditActions.StudentUpdate,
      entityType: "student",
      entityId: id,
      actorId: "usr-current",
      actorName: "Session courante",
      diff: { before, after },
    });
    return Ok(after);
  }

  async deleteStudent(id: string): Promise<Result<void>> {
    await delay(180);
    // FIX (id collisions): only remove when present — the previous filter()
    // was fine, but callers relied on `store.students.length + 1` ids which
    // could collide after a delete. Id generation now uses a max-seq scan
    // (see nextId) so deletes can never cause id reuse.
    const existed = store.students.some((s) => s.id === id);
    if (!existed) return Err(Errors.notFound("Student", id));
    // DATA-064 (T-532): deleting an assigned student is a roster write —
    // its class's enrolledCount follows immediately.
    const deleted = store.students.find((s) => s.id === id);
    store.students = store.students.filter((s) => s.id !== id);
    if (deleted?.classId) {
      recomputeClassEnrolledCounts([deleted.classId]);
    }
    store.notifyStudents();
    appendAudit({
      action: "student.delete",
      entityType: "student",
      entityId: id,
      actorId: "usr-current",
      actorName: "Session courante",
    });
    return Ok(undefined);
  }

  /**
   * Iteration 6: TRUE atomic batch registration with rollback.
   *
   * The plan §18.01 mandates "All multi-record writes wrapped in BEGIN...COMMIT".
   * The previous implementation created the parent first, then iterated student
   * creation — if any student failed, the parent and earlier students persisted.
   *
   * This implementation:
   *   1. Pre-validates ALL student inputs BEFORE writing anything.
   *   2. Snapshots the current state of parents and students arrays.
   *   3. Creates the parent + all students atomically.
   *   4. On ANY failure, rolls back to the snapshot.
   *   5. Writes a single audit entry on success.
   *
   * If rollback occurs, the audit log records the failure (not a success).
   */
  async batchRegister(input: BatchRegistrationInput): Promise<Result<BatchRegistrationResult>> {
    await delay(400);
    // DATA-064 (T-532): the classes whose rosters this batch touches.
    const batchAffectedClassIds = new Set<string>();

    // Step 1: Pre-validate inputs (fail fast, before any mutation).
    if (input.students.length === 0) {
      return Err(Errors.validation("L'inscription groupée requiert au moins un élève"));
    }
    for (let i = 0; i < input.students.length; i++) {
      const s = input.students[i];
      if (!s.firstName?.trim() || !s.lastName?.trim()) {
        return Err(Errors.validation(`Élève ${i + 1}: prénom et nom requis`));
      }
      if (!s.birthDate) {
        return Err(Errors.validation(`Élève ${i + 1}: date de naissance requise`));
      }
    }

    // Step 2: Snapshot state for rollback.
    const parentsSnapshot = [...store.parents];
    const studentsSnapshot = [...store.students];
    const ledgerSnapshot = [...store.ledger];
    const installmentsSnapshot = [...store.installments];

    try {
      const year = input.academicYearStartYear ?? currentSchoolStartYear();
      // Step 3a: the parent — T-437 (STUDENT-501 / ADR-031 §7): an EXISTING
      // parent binds by its ACTUAL code (never a duplicate); the creation
      // path stays the new-parent default. Mock/production parity with the
      // Supabase batchRegister's existingParentCode seam.
      let parent: Parent;
      if (input.existingParentCode) {
        const found = store.parents.find((p) => p.code === input.existingParentCode);
        if (!found) {
          throw {
            code: "ERR_NOT_FOUND",
            message: `Parent ${input.existingParentCode} introuvable`,
            userMessage: `Le parent ${input.existingParentCode} n'existe pas.`,
          };
        }
        parent = found;
      } else {
        const parentResult = await new MockParentRepository().createParent(input.parent);
        if (!parentResult.ok) {
          throw parentResult.error;
        }
        parent = parentResult.value;
      }

      // Step 3b: Create all students.
      const students: Student[] = [];
      for (const sInput of input.students) {
        const seq = nextStudentSeq();
        const gradeLevel: GradeLevel =
          sInput.gradeLevel ?? gradeLevelFromLevelYear(sInput.level, sInput.gradeYear);
        const student: Student = {
          id: `stu-${String(seq).padStart(3, "0")}`,
          tenantId: TENANT_ID,
          code: studentCode(year, seq),
          parentId: parent.id,
          firstName: sInput.firstName,
          middleName: sInput.middleName ?? null,
          lastName: sInput.lastName,
          displayName: sInput.displayName ?? `${sInput.firstName} ${sInput.lastName}`.trim(),
          gender: sInput.gender,
          birthDate: sInput.birthDate,
          enrollmentDate: nowIso(),
          level: sInput.level,
          gradeYear: sInput.gradeYear,
          gradeLevel,
          classId: sInput.classId ?? null,
          photoUrl: null,
          medicalNotes: sInput.medicalNotes ?? null,
          transportTier: sInput.transportTier ?? null,
          // T-407 fix: the classification the wizard's step 2 collected was
          // silently DROPPED here (the Supabase createStudent path persists
          // it since 0107 — mock/production divergence). Normalize through
          // the canonical normalizer ("" / "general" → NULL = untagged).
          filiereCode: normalizeTrackCode(sInput.filiereCode),
          specialiteCode: normalizeTrackCode(sInput.specialiteCode),
          status: "active",
          // T-437 (INV-24a): the origin — mock/production parity (the
          // register_family_batch jsonb thread).
          origin: sInput.origin ?? null,
          paymentPlan: sInput.paymentPlan ?? "tranches",
          createdAt: nowIso(),
          updatedAt: nowIso(),
        };
        store.students.unshift(student);
        students.push(student);
        // DATA-064 (T-532): batch-registered students may carry a class
        // assignment — collect the affected classes for the recompute.
        if (student.classId) {
          batchAffectedClassIds.add(student.classId);
        }
      }
      recomputeClassEnrolledCounts(batchAffectedClassIds);
      store.notifyStudents();

      // Step 3c (FIX — billing persistence): create the charge entries and
      // installment schedule the wizard's step-3/step-4 review promised.
      // Mirrors the Android `LocalStudentRepository.batchRegister` (canonical
      // financial logic): all 5 discount rules evaluated ONCE on the gross
      // annual tuition, then the net is split 40/30/30 (or a single entry for
      // `full_annual`), plus per-student transport tranches and the flat
      // registration fee. Previously NOTHING was persisted — new families
      // started with a zero balance.
      const billing = buildRegistrationBilling(input, parent, students, year);
      if (billing.entries.length > 0) {
        store.ledger = [...store.ledger, ...billing.entries];
        store.notifyLedger();
      }
      if (billing.installments.length > 0) {
        store.installments = [...billing.installments, ...store.installments];
        store.notifyInstallments();
      }

      // Step 4: Audit the successful atomic transaction.
      appendAudit({
        action: AuditActions.BatchRegister,
        entityType: "batch",
        entityId: parent.id,
        actorId: "usr-current",
        actorName: "Session courante",
        diff: {
          before: null,
          after: {
            parentCode: parent.code,
            studentCount: students.length,
            chargeEntries: billing.entries.length,
            installments: billing.installments.length,
            totalCharged: billing.totalCharged,
          },
        },
        note: `Inscription groupée atomique — ${students.length} élève(s) créé(s), ${billing.entries.length} écriture(s) de facturation`,
      });
      // T-314 (event bridge): fire the DEPLOYED `student_enrolled` workflows
      // for each newly created student (REAL entity context + side
      // effects). Fail-safe: never breaks the registration.
      for (const student of students) {
        void dispatchStudentEnrolled(student, "usr-current").catch(() => {
          /* the bridge audit-logs its own failures */
        });
      }
      return Ok({ parent, students });
    } catch (err) {
      // Step 5: ROLLBACK on failure — restore the snapshot.
      store.parents = parentsSnapshot;
      store.students = studentsSnapshot;
      store.ledger = ledgerSnapshot;
      store.installments = installmentsSnapshot;
      store.notifyParents();
      store.notifyStudents();
      store.notifyLedger();
      store.notifyInstallments();
      appendAudit({
        action: AuditActions.BatchRegister,
        entityType: "batch",
        entityId: "failed",
        actorId: "usr-current",
        actorName: "Session courante",
        diff: { before: null, after: null },
        note: `Échec inscription groupée — annulée (rollback). Raison: ${err instanceof Error ? err.message : String(err)}`,
      });
      if (err && typeof err === "object" && "code" in err) {
        return Err(err as AppError);
      }
      return Err(Errors.unknown(err));
    }
  }

  async promote(studentIds: string[], _academicYear: string): Promise<Result<Student[]>> {
    await delay(300);
    const promoted = store.students
      .filter((s) => studentIds.includes(s.id))
      .map((s) => ({ ...s, updatedAt: nowIso() }));
    appendAudit({
      action: AuditActions.StudentPromote,
      entityType: "student",
      entityId: studentIds.join(","),
      actorId: "usr-current",
      actorName: "Session courante",
      diff: { before: null, after: { count: promoted.length } },
    });
    return Ok(promoted);
  }

  /**
   * SYNC-110/T-372 — attach ONE document (mock mode: the in-memory student
   * store; Supabase mode: the canonical `student_documents` table). Mirrors
   * the Supabase contract: the storage path is required (the vault upload
   * runs BEFORE this call), the id is allocated here, and the observable
   * student stream re-emits so the Documents tab re-renders.
   */
  async addStudentDocument(
    studentId: string,
    input: StudentDocumentDraft,
  ): Promise<Result<StudentDocument>> {
    await delay(120);
    const idx = store.students.findIndex((s) => s.id === studentId);
    if (idx < 0) return Err(Errors.notFound("Student", studentId));
    const student = store.students[idx];
    const doc: StudentDocument = {
      id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      fileName: input.fileName,
      category: input.category,
      note: input.note ?? null,
      storagePath: input.storagePath,
      uploadedBy: input.uploadedBy,
      uploadedAt: nowIso(),
      mimeType: input.mimeType ?? null,
      sizeBytes: input.sizeBytes ?? null,
    };
    store.students[idx] = {
      ...student,
      documents: [...(student.documents ?? []), doc],
      updatedAt: nowIso(),
    };
    store.notifyStudents();
    return Ok(doc);
  }

  /**
   * SYNC-110/T-372 — remove ONE document with honest zero-match semantics
   * (a missing id is a notFound Result, never a silent success — the same
   * contract the Supabase DELETE probes by matched-row count, §15.30b).
   */
  async removeStudentDocument(studentId: string, documentId: string): Promise<Result<void>> {
    await delay(120);
    const idx = store.students.findIndex((s) => s.id === studentId);
    if (idx < 0) return Err(Errors.notFound("Student", studentId));
    const student = store.students[idx];
    const before = student.documents ?? [];
    const next = before.filter((d) => d.id !== documentId);
    if (next.length === before.length) {
      return Err(Errors.notFound("StudentDocument", documentId));
    }
    store.students[idx] = {
      ...student,
      documents: next,
      updatedAt: nowIso(),
    };
    store.notifyStudents();
    return Ok(undefined);
  }
}

/**
 * Max-seq id allocation — avoids reusing ids after deletions.
 * Scans `stu-XXX` ids and returns max(seq) + 1 (min 1).
 */
function nextStudentSeq(): number {
  let max = 0;
  for (const s of store.students) {
    const m = /^stu-(\d+)$/.exec(s.id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max + 1;
}

/**
 * Build the billing artifacts (charge entries + installments) for a batch
 * registration — E2.4: the CANONICAL construction (the ONE domain engine
 * `computeStudentDevisPlan` on the per-year pricingBasis — the SAME plans
 * `buildRegistrationBillingWires` maps onto the live RPC wires; mock and
 * live produce the SAME installment plan for the same wizard input,
 * DUP-037 dead). The per-student FI + the era's V1/2V/v3 stickers + the
 * per-town transport tranches, the remise on V1 only, the full-annual
 * collapse, and the prior-debt carry — the workbook's own model.
 */
function buildRegistrationBilling(
  input: BatchRegistrationInput,
  parent: import("../../../domain/model/parent").Parent,
  students: readonly Student[],
  year: number,
): { entries: LedgerEntry[]; installments: Installment[]; totalCharged: number } {
  const includeTransport = input.includeTransport ?? true;
  const includeRegistration = input.includeRegistration ?? true;
  const actorId = "usr-current";
  const actorName = "Session courante";
  const at = nowIso();
  const [due1, due2, due3] = getOfficialTuitionDueDates(year);
  const entries: LedgerEntry[] = [];
  const installments: Installment[] = [];
  const basis = resolveDevisPricingBasis(year);
  // Era A: the default config IS the year's seed (its populated rows win —
  // the same precedence the wires apply). Era B: the basis is the pricing of
  // record (R-2); the era-A-seeded global config never overwrites it.
  const effectiveConfig = basis.academicYearStartYear === 2026 ? defaultPricingConfig : null;

  students.forEach((student, index) => {
    const wizardStudent: CreateStudentInput | undefined = input.students[index];
    const remise = Math.max(0, wizardStudent?.remise ?? 0);
    const chargeStickerPrice = wizardStudent?.chargeStickerPrice ?? false;
    const paymentPlan = student.paymentPlan ?? "tranches";

    const destination =
      (student.transportTier as import("../../../domain/model/parent").TransportDestination | null)
      ?? parent.transportDestination;
    const plan = computeStudentDevisPlan(
      {
        gradeLevel: student.gradeLevel,
        remise,
        chargeStickerPrice,
        transportDestination: destination,
        includeTransport,
        pricingConfig: effectiveConfig,
      },
      basis,
      { includeRegistration },
    );

    // === The per-student FI (the unfolded worlds — the workbook's per-row
    // R-column model; era B folds it into V1 inside the engine) ===
    const rows: { amount: number; num: number; label: string; due: string; isFi: boolean }[] = [];
    if (includeRegistration && !plan.fiFoldedIntoFirstTranche && plan.fi > 0) {
      rows.push({ amount: plan.fi, num: 0, label: "Frais d'inscription (FI)", due: due1, isFi: true });
    }

    // === The tuition tranches (the era's stickers, remise on V1; the
    // full-annual collapse mirrors the wires' single Année complète row) ===
    if (plan.scolarite > 0 || plan.fi > 0) {
      if (paymentPlan === "full_annual") {
        rows.push({
          amount: plan.tuitionTranches[0] + plan.tuitionTranches[1] + plan.tuitionTranches[2],
          num: 1,
          label: "Année complète",
          due: due1,
          isFi: false,
        });
      } else {
        const labels = ["Tranche 1 (V1)", "Tranche 2 (2V)", "Tranche 3 (v3)"] as const;
        const dues = [due1, due2, due3];
        for (let t = 0; t < 3; t++) {
          rows.push({ amount: plan.tuitionTranches[t], num: t + 1, label: labels[t], due: dues[t], isFi: false });
        }
      }
    }

    for (const t of rows) {
      if (t.amount <= 0) continue;
      const isFi = t.isFi;
      entries.push(
        createChargeEntry({
          tenantId: TENANT_ID,
          parentId: parent.id,
          studentId: student.id,
          category: isFi ? "other" : "tuition",
          amount: t.amount,
          sourceType: "installment",
          sourceId: `reg-${student.id}-${isFi ? "fi" : `t${t.num}`}`,
          description: `${t.label} — ${isFi ? "Inscription" : "Scolarité"} ${year} (${student.gradeLevel})`,
          actorId,
          actorName,
          at,
          metadata: {
            tranche: t.num,
            gradeLevel: student.gradeLevel,
            paymentPlan,
            scolarite: plan.scolarite,
            remise,
            chargeStickerPrice,
            fiFoldedIntoFirstTranche: plan.fiFoldedIntoFirstTranche,
            pricingBasis: plan.basisCode,
          },
        }),
      );
      installments.push(makeInstallment(
        `reg-ins-${student.id}-${isFi ? "fi" : `t${t.num}`}`, parent.id, student.id,
        isFi ? "other" : "tuition",
        t.label, t.amount, t.due,
      ));
    }

    // === Transport: per-student destination, else the parent's zone (the
    // basis matrix — the same numbers the config seed carries) ===
    if (includeTransport && destination) {
      plan.transportTranches.forEach((amountDue, i) => {
        if (amountDue <= 0) return;
        const due = [due1, due2, due3][i];
        entries.push(
          createChargeEntry({
            tenantId: TENANT_ID,
            parentId: parent.id,
            studentId: student.id,
            category: "transport",
            amount: amountDue,
            sourceType: "installment",
            sourceId: `reg-${student.id}-transport-t${i + 1}`,
            description: `Transport ${year} — Tranche ${i + 1} (${destination})`,
            actorId,
            actorName,
            at,
            metadata: { tranche: i + 1, destination },
          }),
        );
        installments.push(makeInstallment(
          `reg-ins-${student.id}-transport-t${i + 1}`, parent.id, student.id, "transport",
          `Transport T${i + 1}`, amountDue, due,
        ));
      });
    }
  });

  // Prior balances (REMBOURSEMENT credit / DETTES debt) at intake:
  if ((input.priorDebt ?? 0) > 0) {
    entries.push(
      createChargeEntry({
        tenantId: TENANT_ID,
        parentId: parent.id,
        studentId: null,
        category: "tuition",
        amount: input.priorDebt ?? 0,
        sourceType: "manual_entry",
        sourceId: `reg-${parent.id}-dettes`,
        description: `Dettes antérieures (report d'année) ${year}`,
        actorId,
        actorName,
        at,
        metadata: { type: "prior_debt" },
      }),
    );
  }

  const totalCharged = entries.reduce((s, e) => s + e.amount, 0);
  return { entries, installments, totalCharged };
}

function makeInstallment(
  id: string,
  parentId: string,
  studentId: string,
  category: Installment["category"],
  label: string,
  amountDue: number,
  dueDate: string,
): Installment {
  return {
    id,
    parentId,
    studentId,
    category,
    label,
    amountDue,
    amountPaid: 0,
    amountPending: 0,
    dueDate,
    paidDate: null,
    status: "unpaid",
  };
}

/** Singleton instance — exported for the barrel re-export in `mock-repositories.ts`. */
export const mockStudentRepository: StudentRepository = new MockStudentRepository();

// Re-export Observable so consumers of this file don't need a second import.
export type { Observable };
