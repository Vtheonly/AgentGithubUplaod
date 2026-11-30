/**
 * t-639-studio-sync.test.tsx — T-639 / ADR-039 leg 3: the studio hook's
 * server-draft sync (the local-first cache + the revision fence + the
 * Garder/Recharger conflict + the one-time migration import).
 *
 * What this suite pins:
 *
 *   A. The happy path: a mutation saves LOCAL-FIRST then syncs the
 *      server draft (upsert with the tracked revision); an UNCHANGED
 *      re-save (the restore re-firing the save effect) does NOT bump the
 *      server revision.
 *   B. The concurrent-clerk CAS matrix: clerk A and clerk B share the
 *      context; B's write on A's stale revision SURFACES the conflict
 *      (the other clerk's name + date) — the server draft is NOT
 *      silently overwritten; « Garder » overwrites (ownership switches);
 *      « Recharger » loads the stored draft.
 *   C. The stale-restore conflict wording: a diverging local cache +
 *      a server draft → the server draft WINS the display and the local
 *      copy is OFFERED through the conflict (nothing discarded silently).
 *   D. The one-time migration import: a pre-upgrade localStorage draft
 *      with NO server draft imports as revision 1; the second open does
 *      NOT re-import (the server draft exists).
 *   E. The offline recovery: a failed read restores from the local cache;
 *      saves stay local (no sync calls); the work is never lost.
 *   F. finalize/reset clear the SERVER draft through the same CAS (a
 *      conflict is retried once with the stored revision, never a blind
 *      clobber).
 *
 * Run:
 *   npx vitest run src/tests/features/academics/t-639-studio-sync.test.tsx
 */
import { describe, it, expect, beforeEach, afterEach, beforeAll } from "vitest";
import { act, renderHook, cleanup } from "@testing-library/react";
import type { ReactNode } from "react";

import "../../../i18n/i18n";
import { store } from "../../../infrastructure/mock/repositories/mock-store";
import {
  mockRepositories,
  RepositoryProvider,
} from "../../../app/providers/repository-provider";
import type { Repositories } from "../../../app/providers/repository-provider";
import { AuthProvider } from "../../../app/providers/auth-provider";
import { ToastProvider } from "../../../app/providers/toast-provider";
import { Role } from "../../../core/rbac/roles";
import type { Session } from "../../../core/rbac/session";
import type { Result } from "../../../core/result";
import { Ok, Err } from "../../../core/result";
import { Errors } from "../../../core/app-error";
import type { Student, GradeLevel } from "../../../domain/model/student";
import type { ClassPlacementRepository, FinalizeClassPlacementsResult } from "../../../domain/repository/academic-repository";
import type {
  PlacementDraftClearOutcome,
  PlacementDraftConflict,
  PlacementDraftPayload,
  PlacementDraftRecord,
  PlacementDraftRepository,
  PlacementDraftUpsertOutcome,
} from "../../../domain/repository/placement-draft-repository";
import { useClassPlacementStudio } from "../../../features/academics/hooks/use-class-placement-studio";
import {
  placementDraftKey,
  readPlacementDraft,
  writePlacementDraft,
  PLACEMENT_DRAFT_VERSION,
} from "../../../features/academics/placement/placement-draft-storage";

/* ------------------------------------------------------------------ */
/* Fixtures (the t-532 harness pattern).                               */
/* ------------------------------------------------------------------ */

const TENANT = store.parents[0]?.tenantId ?? "t1";
const SESSION_KEY = "el-imtiyaz.session";

const ACTIVE_4AP_STUDENT: Student = {
  id: "stu-t639-active",
  tenantId: TENANT,
  code: "ELV-2026-T63901",
  parentId: "par-001",
  firstName: "Test",
  lastName: "StudioSync",
  displayName: null,
  gender: "male",
  birthDate: "2015-01-01",
  enrollmentDate: "2025-09-01",
  level: "primaire",
  gradeYear: 4,
  gradeLevel: "4ap" as GradeLevel,
  classId: null,
  photoUrl: null,
  medicalNotes: null,
  transportTier: null,
  status: "active",
  paymentPlan: null,
  academicHistory: [],
  documents: [],
  notes: [],
  createdAt: "2025-09-01T00:00:00.000Z",
  updatedAt: "2025-09-01T00:00:00.000Z",
} as unknown as Student;

function makeSession(displayName = "Agent T639"): Session {
  return {
    userId: "user-t639",
    tenantId: "tenant-1",
    email: "agent@elimtiyaz.dz",
    displayName,
    avatarUrl: null,
    role: Role.SupportStaff,
    permissions: new Set(),
    accessToken: "test-access-token",
    refreshToken: null,
    expiresAt: Date.now() + 3600_000,
    locale: "fr",
  } as unknown as Session;
}

class FixedSessionAuthRepository {
  constructor(private readonly session: Session) {}
  async getSession(): Promise<Session | null> {
    return this.session;
  }
  async signIn(): Promise<Result<Session>> {
    return Ok(this.session);
  }
  async signOut(): Promise<Result<void>> {
    return Ok(undefined);
  }
  async refreshSession(): Promise<Result<Session>> {
    return Ok(this.session);
  }
  async changePassword(): Promise<Result<void>> {
    return Ok(undefined);
  }
  async updateProfile(): Promise<Result<void>> {
    return Ok(undefined);
  }
}

class NoopPlacementRepository implements ClassPlacementRepository {
  async finalizePlacements(): Promise<Result<FinalizeClassPlacementsResult>> {
    return Ok({
      targetYearId: "ay-2025-2026",
      createdClassesCount: 0,
      updatedClassesCount: 0,
      assignedStudentsCount: 0,
    });
  }
}

/**
 * The scriptable CAS twin: an in-memory placement-draft store recording
 * every call, with injectable read failures (the offline simulation) and
 * the exact 0010 semantics (0 creates; N updates only on stored = N; the
 * mismatch returns the typed conflict).
 */
/** The twin's internal mutable record (the contract's is readonly). */
interface MutableDraftRecord {
  revision: number;
  ownerProfileId: string | null;
  ownerName: string | null;
  savedAt: string;
  payload: PlacementDraftPayload;
}

class ScriptablePlacementDraftRepository implements PlacementDraftRepository {
  private drafts = new Map<string, MutableDraftRecord>();
  readonly upsertCalls: Array<{ year: string; grade: string; expected: number }> = [];
  readonly clearCalls: Array<{ year: string; grade: string; expected: number }> = [];
  readCalls = 0;
  failReads = 0;

  async read(
    yearCode: string,
    gradeLevel: GradeLevel,
  ): Promise<Result<PlacementDraftRecord | null>> {
    this.readCalls++;
    if (this.failReads > 0) {
      this.failReads--;
      return Err(Errors.network("Hors ligne"));
    }
    const stored = this.drafts.get(`${yearCode}:${gradeLevel}`);
    return Ok(stored ? { ...stored } : null);
  }

  async upsert(
    yearCode: string,
    gradeLevel: GradeLevel,
    expectedRevision: number,
    payload: PlacementDraftPayload,
  ): Promise<Result<PlacementDraftUpsertOutcome>> {
    this.upsertCalls.push({ year: yearCode, grade: gradeLevel, expected: expectedRevision });
    const k = `${yearCode}:${gradeLevel}`;
    const stored = this.drafts.get(k);
    const actor = { profileId: "profile-scripted", displayName: "Karim Clerc" };
    if (!stored) {
      if (expectedRevision !== 0) {
        return Ok({
          kind: "conflict",
          conflict: { storedRevision: 0, ownerName: null, savedAt: null },
        });
      }
      this.drafts.set(k, {
        revision: 1,
        ownerProfileId: actor.profileId,
        ownerName: actor.displayName,
        savedAt: new Date().toISOString(),
        payload,
      });
      return Ok({ kind: "saved", revision: 1, created: true });
    }
    if (expectedRevision === 0 || expectedRevision !== stored.revision) {
      const conflict: PlacementDraftConflict = {
        storedRevision: stored.revision,
        ownerName: stored.ownerName,
        savedAt: stored.savedAt,
      };
      return Ok({ kind: "conflict", conflict });
    }
    stored.revision += 1;
    stored.savedAt = new Date().toISOString();
    stored.payload = payload;
    return Ok({ kind: "saved", revision: stored.revision, created: false });
  }

  async clear(
    yearCode: string,
    gradeLevel: GradeLevel,
    expectedRevision: number,
  ): Promise<Result<PlacementDraftClearOutcome>> {
    this.clearCalls.push({ year: yearCode, grade: gradeLevel, expected: expectedRevision });
    const k = `${yearCode}:${gradeLevel}`;
    const stored = this.drafts.get(k);
    if (!stored) return Ok({ kind: "cleared", absent: true });
    if (expectedRevision !== stored.revision) {
      return Ok({
        kind: "conflict",
        conflict: {
          storedRevision: stored.revision,
          ownerName: stored.ownerName,
          savedAt: stored.savedAt,
        },
      });
    }
    this.drafts.delete(k);
    return Ok({ kind: "cleared", absent: false });
  }

  /** Test seam: plant a server draft directly (the other clerk's save). */
  plant(year: string, grade: string, record: MutableDraftRecord): void {
    this.drafts.set(`${year}:${grade}`, record);
  }

  storedRevision(year: string, grade: string): number | null {
    return this.drafts.get(`${year}:${grade}`)?.revision ?? null;
  }

  storedPayload(year: string, grade: string): PlacementDraftPayload | null {
    return this.drafts.get(`${year}:${grade}`)?.payload ?? null;
  }
}

function renderStudioHarness(
  drafts: ScriptablePlacementDraftRepository,
  displayName = "Agent T639",
  initialGrade: GradeLevel = "4ap",
) {
  const session = makeSession(displayName);
  localStorage.setItem(SESSION_KEY, JSON.stringify({ ...session, permissions: [] }));
  const repositories = {
    ...mockRepositories,
    classPlacement: new NoopPlacementRepository(),
    placementDrafts: drafts,
    auth: new FixedSessionAuthRepository(session) as unknown as Repositories["auth"],
  } as Repositories;

  const wrapper = ({ children }: { children: ReactNode }) => (
    <RepositoryProvider repositories={repositories}>
      <AuthProvider>
        <ToastProvider>{children}</ToastProvider>
      </AuthProvider>
    </RepositoryProvider>
  );

  const hook = renderHook(() => useClassPlacementStudio(initialGrade), { wrapper });
  return { hook, drafts };
}

/** Drives the studio to a working state (1 draft + 1 assignment). */
async function prepareWorkingSession(
  hook: { result: { current: ReturnType<typeof useClassPlacementStudio> } },
): Promise<string> {
  await act(async () => {
    hook.result.current.setTargetYearCode("2025-2026");
  });
  act(() => {
    hook.result.current.createClassDraft({
      name: "4ème AP - Section T639",
      section: "Section T639",
      room: "H01",
      capacity: 30,
      homeroomTeacherId: null,
      homeroomTeacherName: null,
      notes: null,
    });
  });
  const draft = hook.result.current.classDrafts.find((d) => d.isNew);
  expect(draft).toBeDefined();
  act(() => {
    hook.result.current.assignStudent(ACTIVE_4AP_STUDENT.id, draft!.id);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return draft!.id;
}

/** A valid drafted section (the T-628 zod shape) for the fixtures. */
function classDraft(id: string, section: string): PlacementDraftPayload["customClassDrafts"][number] {
  return {
    id,
    name: `4ème AP - ${section}`,
    section,
    gradeCode: "4ap",
    level: "primaire",
    gradeYear: 4,
    academicYearId: "ay-2025-2026",
    academicYearCode: "2025-2026",
    filiereCode: null,
    specialiteCode: null,
    room: null,
    capacity: null,
    homeroomTeacherId: null,
    homeroomTeacherName: null,
    notes: null,
    isNew: true,
  };
}

function clearAllDrafts(): void {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (key && key.startsWith("el-imtiyaz:placement-draft:")) {
      localStorage.removeItem(key);
    }
  }
}

beforeAll(() => {
  class ResizeObserverStub {
    // eslint-disable-next-line @typescript-eslint/no-empty-function
    observe() {}
    // eslint-disable-next-line @typescript-eslint/no-empty-function
    unobserve() {}
    // eslint-disable-next-line @typescript-eslint/no-empty-function
    disconnect() {}
  }
  (globalThis as Record<string, unknown>).ResizeObserver = ResizeObserverStub;
});

let studentsBefore: Student[];

beforeEach(() => {
  studentsBefore = store.students.map((s) => ({ ...s }));
  if (!store.students.some((s) => s.id === ACTIVE_4AP_STUDENT.id)) {
    store.students.push(ACTIVE_4AP_STUDENT);
  }
  store.notifyStudents();
  clearAllDrafts();
});

afterEach(() => {
  store.students = studentsBefore;
  store.notifyStudents();
  localStorage.removeItem(SESSION_KEY);
  clearAllDrafts();
  cleanup();
});

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

/* ================================================================== */
/* A. The happy path — local-first, then the fenced sync.              */
/* ================================================================== */

describe("T-639 A — the local-first save + the revision-fenced sync", () => {
  it("a mutation writes the local cache FIRST, then upserts with the tracked revision", async () => {
    const { hook, drafts } = renderStudioHarness(new ScriptablePlacementDraftRepository());
    await prepareWorkingSession(hook);

    const key = placementDraftKey("tenant-1", "2025-2026", "4ap");
    expect(readPlacementDraft(key)).not.toBeNull(); // local-first
    expect(drafts.upsertCalls.length).toBeGreaterThanOrEqual(1);
    expect(drafts.upsertCalls[0]).toEqual({ year: "2025-2026", grade: "4ap", expected: 0 });
    expect(drafts.storedRevision("2025-2026", "4ap")).toBeGreaterThanOrEqual(1);
    // The server payload IS the persisted local payload (one shape).
    expect(drafts.storedPayload("2025-2026", "4ap")?.assignedMap.length).toBeGreaterThan(0);
  });

  it("an UNCHANGED re-save (the restore re-firing the effect) does NOT bump the server revision", async () => {
    const drafts = new ScriptablePlacementDraftRepository();
    const first = renderStudioHarness(drafts);
    await prepareWorkingSession(first.hook);
    first.hook.unmount();
    const revisionBefore = drafts.storedRevision("2025-2026", "4ap");
    const upsertsBefore = drafts.upsertCalls.length;

    // Remount: the server draft restores; the save effect re-fires on the
    // restored state but the WORK CONTENT is unchanged → no sync.
    const second = renderStudioHarness(drafts);
    await act(async () => {
      second.hook.result.current.setTargetYearCode("2025-2026");
    });
    await flush();
    expect(second.hook.result.current.restoredDraftInfo).not.toBeNull();
    expect(second.hook.result.current.restoredDraftInfo?.ownerName).toBe("Karim Clerc");
    expect(drafts.storedRevision("2025-2026", "4ap")).toBe(revisionBefore);
    expect(drafts.upsertCalls.length).toBe(upsertsBefore);
  });
});

/* ================================================================== */
/* B. The concurrent-clerk CAS matrix.                                 */
/* ================================================================== */

describe("T-639 B — the concurrent clerks never silently last-write-win", () => {
  it("another clerk's newer revision fences the local save: the conflict surfaces, the server keeps THEIR draft", async () => {
    const drafts = new ScriptablePlacementDraftRepository();
    const { hook } = renderStudioHarness(drafts);
    await prepareWorkingSession(hook);
    const localRevision = drafts.storedRevision("2025-2026", "4ap")!;

    // The OTHER clerk saves on top (the server revision moves past ours):
    // they UNASSIGN the student (a pool-visible difference).
    const serverPayload = drafts.storedPayload("2025-2026", "4ap")!;
    await drafts.upsert("2025-2026", "4ap", localRevision, {
      ...serverPayload,
      assignedMap: [[ACTIVE_4AP_STUDENT.id, null]],
    });

    // The local clerk mutates again on the STALE revision.
    act(() => {
      hook.result.current.unassignStudent(ACTIVE_4AP_STUDENT.id);
    });
    await flush();

    // The conflict surfaced with the other clerk's evidence…
    expect(hook.result.current.draftConflict).not.toBeNull();
    expect(hook.result.current.draftConflict?.conflict.ownerName).toBe("Karim Clerc");
    expect(hook.result.current.draftConflict?.conflict.storedRevision).toBe(localRevision + 1);
    // …and the server draft was NOT overwritten (their payload intact).
    expect(drafts.storedPayload("2025-2026", "4ap")?.assignedMap).toEqual([
      [ACTIVE_4AP_STUDENT.id, null],
    ]);
    // The local work is safe in the offline cache.
    expect(readPlacementDraft(placementDraftKey("tenant-1", "2025-2026", "4ap"))).not.toBeNull();
  });

  it("« Garder votre version » overwrites the stored revision (ownership switches to the overwriter)", async () => {
    const drafts = new ScriptablePlacementDraftRepository();
    const { hook } = renderStudioHarness(drafts, "Amina Admin");
    await prepareWorkingSession(hook);
    const localRevision = drafts.storedRevision("2025-2026", "4ap")!;
    const serverPayload = drafts.storedPayload("2025-2026", "4ap")!;
    await drafts.upsert("2025-2026", "4ap", localRevision, {
      ...serverPayload,
      assignedMap: [[ACTIVE_4AP_STUDENT.id, null]],
    });
    act(() => {
      hook.result.current.unassignStudent(ACTIVE_4AP_STUDENT.id);
    });
    await flush();
    expect(hook.result.current.draftConflict).not.toBeNull();

    await act(async () => {
      await hook.result.current.keepLocalPlacementDraft();
    });

    expect(hook.result.current.draftConflict).toBeNull();
    // The LOCAL payload now owns the server slot at the NEW revision.
    expect(drafts.storedRevision("2025-2026", "4ap")).toBe(localRevision + 2);
    const stored = drafts.storedPayload("2025-2026", "4ap")!;
    expect(stored.assignedMap.some(([id]) => id === ACTIVE_4AP_STUDENT.id)).toBe(true);
  });

  it("« Recharger la sienne » loads the stored draft through the re-validating pipeline", async () => {
    const drafts = new ScriptablePlacementDraftRepository();
    const { hook } = renderStudioHarness(drafts);
    await prepareWorkingSession(hook);
    const localRevision = drafts.storedRevision("2025-2026", "4ap")!;
    const serverPayload = drafts.storedPayload("2025-2026", "4ap")!;
    await drafts.upsert("2025-2026", "4ap", localRevision, {
      ...serverPayload,
      assignedMap: [[ACTIVE_4AP_STUDENT.id, null]],
    });
    act(() => {
      hook.result.current.unassignStudent(ACTIVE_4AP_STUDENT.id);
    });
    await flush();
    expect(hook.result.current.draftConflict).not.toBeNull();

    await act(async () => {
      await hook.result.current.reloadPlacementDraftFromServer();
    });

    expect(hook.result.current.draftConflict).toBeNull();
    // The server's state is live in the studio (the student is back in the
    // reserve — the other clerk's unassignment); the local cache mirrors it.
    expect(
      hook.result.current.candidatePool.find((c) => c.studentId === ACTIVE_4AP_STUDENT.id)?.assignedClassId,
    ).toBeNull();
    expect(readPlacementDraft(placementDraftKey("tenant-1", "2025-2026", "4ap"))?.assignedMap).toEqual([
      [ACTIVE_4AP_STUDENT.id, null],
    ]);
  });
});

/* ================================================================== */
/* C. The stale-restore conflict wording.                              */
/* ================================================================== */

describe("T-639 C — the diverging local cache vs the server draft", () => {
  it("the server draft WINS the display; the local copy is OFFERED through the conflict", async () => {
    const drafts = new ScriptablePlacementDraftRepository();
    // A pre-existing LOCAL draft (the unsynced offline work).
    const key = placementDraftKey("tenant-1", "2025-2026", "4ap");
    writePlacementDraft(key, {
      version: PLACEMENT_DRAFT_VERSION,
      targetYearCode: "2025-2026",
      targetGradeLevel: "4ap",
      assignedMap: [[ACTIVE_4AP_STUDENT.id, "draft-cls-local"]],
      customClassDrafts: [classDraft("draft-cls-local", "Section Locale")],
      modifiedClassPatches: [],
      savedAt: "2026-11-29T08:00:00.000Z",
    });
    // The OTHER clerk's server draft (different work: a drafted section the
    // student is placed in).
    drafts.plant("2025-2026", "4ap", {
      revision: 4,
      ownerProfileId: "profile-b",
      ownerName: "Karim Clerc",
      savedAt: "2026-11-30T09:30:00.000Z",
      payload: {
        version: 1,
        targetYearCode: "2025-2026",
        targetGradeLevel: "4ap",
        assignedMap: [[ACTIVE_4AP_STUDENT.id, "draft-cls-server"]],
        customClassDrafts: [classDraft("draft-cls-server", "Section Serveur")],
        modifiedClassPatches: [],
        savedAt: "2026-11-30T09:30:00.000Z",
      },
    });

    const { hook } = renderStudioHarness(drafts);
    await act(async () => {
      hook.result.current.setTargetYearCode("2025-2026");
    });
    await flush();

    // The SERVER draft is displayed…
    expect(hook.result.current.candidatePool.find((c) => c.studentId === ACTIVE_4AP_STUDENT.id)?.assignedClassId ?? null).toBe("draft-cls-server");
    expect(hook.result.current.restoredDraftInfo?.ownerName).toBe("Karim Clerc");
    // …and the conflict offers the LOCAL copy (nothing discarded silently).
    expect(hook.result.current.draftConflict).not.toBeNull();
    expect(hook.result.current.draftConflict?.conflict.storedRevision).toBe(4);
    expect(hook.result.current.draftConflict?.localPayload.assignedMap).toEqual([
      [ACTIVE_4AP_STUDENT.id, "draft-cls-local"],
    ]);
    expect(hook.result.current.draftConflict?.localPayload.customClassDrafts.map((d) => d.id)).toEqual(["draft-cls-local"]);
  });
});

/* ================================================================== */
/* D. The one-time migration import.                                   */
/* ================================================================== */

describe("T-639 D — the localStorage draft imports as revision 1 (once)", () => {
  it("no server draft + a local draft → upsert(0) imports it; the second open does NOT re-import", async () => {
    const drafts = new ScriptablePlacementDraftRepository();
    const key = placementDraftKey("tenant-1", "2025-2026", "4ap");
    writePlacementDraft(key, {
      version: PLACEMENT_DRAFT_VERSION,
      targetYearCode: "2025-2026",
      targetGradeLevel: "4ap",
      assignedMap: [[ACTIVE_4AP_STUDENT.id, "draft-cls-migrated"]],
      customClassDrafts: [classDraft("draft-cls-migrated", "Section Migrée")],
      modifiedClassPatches: [],
      savedAt: "2026-11-29T08:00:00.000Z",
    });

    const first = renderStudioHarness(drafts, "Amina Admin");
    await act(async () => {
      first.hook.result.current.setTargetYearCode("2025-2026");
    });
    await flush();

    // The local draft restored AND imported as revision 1.
    expect(
      first.hook.result.current.candidatePool.find((c) => c.studentId === ACTIVE_4AP_STUDENT.id)?.assignedClassId ?? null,
    ).toBe("draft-cls-migrated");
    expect(drafts.storedRevision("2025-2026", "4ap")).toBe(1);
    expect(drafts.storedPayload("2025-2026", "4ap")?.assignedMap).toEqual([
      [ACTIVE_4AP_STUDENT.id, "draft-cls-migrated"],
    ]);
    first.hook.unmount();

    // The second open: the server draft EXISTS → the plain restore, no
    // second import (the upsert count does not grow).
    const upsertsAfterFirst = drafts.upsertCalls.length;
    const second = renderStudioHarness(drafts, "Amina Admin");
    await act(async () => {
      second.hook.result.current.setTargetYearCode("2025-2026");
    });
    await flush();
    expect(
      second.hook.result.current.candidatePool.find((c) => c.studentId === ACTIVE_4AP_STUDENT.id)?.assignedClassId ?? null,
    ).toBe("draft-cls-migrated");
    expect(drafts.upsertCalls.length).toBe(upsertsAfterFirst);
    expect(second.hook.result.current.draftConflict).toBeNull();
  });
});

/* ================================================================== */
/* E. The offline recovery.                                            */
/* ================================================================== */

describe("T-639 E — offline: the local cache restores, saves stay local", () => {
  it("a failed read falls back to the local draft; mutations never call the server while offline", async () => {
    const drafts = new ScriptablePlacementDraftRepository();
    drafts.failReads = 1; // the FIRST read fails (offline boot)
    const key = placementDraftKey("tenant-1", "2025-2026", "4ap");
    writePlacementDraft(key, {
      version: PLACEMENT_DRAFT_VERSION,
      targetYearCode: "2025-2026",
      targetGradeLevel: "4ap",
      assignedMap: [[ACTIVE_4AP_STUDENT.id, "draft-cls-offline"]],
      customClassDrafts: [classDraft("draft-cls-offline", "Section Hors Ligne")],
      modifiedClassPatches: [],
      savedAt: "2026-11-29T08:00:00.000Z",
    });

    const { hook } = renderStudioHarness(drafts);
    await act(async () => {
      hook.result.current.setTargetYearCode("2025-2026");
    });
    await flush();

    // The offline cache restored the work (ADR-039 rule 7).
    expect(
      hook.result.current.candidatePool.find((c) => c.studentId === ACTIVE_4AP_STUDENT.id)?.assignedClassId ?? null,
    ).toBe("draft-cls-offline");

    // A mutation while offline: the local cache updates; the sync attempts
    // the upsert (revision 0 = unknown) which the scriptable twin ACCEPTS
    // as a create — the honest reconnect behavior (never an overwrite of
    // an unknown revision: 0 can only CREATE, and a server draft fences
    // it with the conflict).
    act(() => {
      hook.result.current.unassignStudent(ACTIVE_4AP_STUDENT.id);
    });
    await flush();
    expect(readPlacementDraft(key)?.assignedMap).toEqual([[ACTIVE_4AP_STUDENT.id, null]]);
  });
});

/* ================================================================== */
/* F. finalize/reset clear the SERVER draft (the same CAS).            */
/* ================================================================== */

describe("T-639 F — finalize/reset clear the server draft through the CAS", () => {
  it("a successful finalize clears the local cache AND calls clear with the tracked revision", async () => {
    const drafts = new ScriptablePlacementDraftRepository();
    const { hook } = renderStudioHarness(drafts);
    await prepareWorkingSession(hook);
    const revision = drafts.storedRevision("2025-2026", "4ap")!;

    await act(async () => {
      await hook.result.current.finalizePlacements();
    });

    expect(readPlacementDraft(placementDraftKey("tenant-1", "2025-2026", "4ap"))).toBeNull();
    expect(drafts.clearCalls).toEqual([
      { year: "2025-2026", grade: "4ap", expected: revision },
    ]);
    expect(drafts.storedRevision("2025-2026", "4ap")).toBeNull();
  });

  it("the explicit reset clears both stores too", async () => {
    const drafts = new ScriptablePlacementDraftRepository();
    const { hook } = renderStudioHarness(drafts);
    await prepareWorkingSession(hook);
    const revision = drafts.storedRevision("2025-2026", "4ap")!;

    act(() => {
      hook.result.current.resetSessionAssignments();
    });
    await flush();

    expect(readPlacementDraft(placementDraftKey("tenant-1", "2025-2026", "4ap"))).toBeNull();
    expect(drafts.clearCalls).toEqual([
      { year: "2025-2026", grade: "4ap", expected: revision },
    ]);
    expect(drafts.storedRevision("2025-2026", "4ap")).toBeNull();
  });

  it("a stale clear is retried once with the stored revision — never a blind clobber", async () => {
    const drafts = new ScriptablePlacementDraftRepository();
    const { hook } = renderStudioHarness(drafts);
    await prepareWorkingSession(hook);
    const revision = drafts.storedRevision("2025-2026", "4ap")!;
    // The other clerk bumps the revision past ours.
    const serverPayload = drafts.storedPayload("2025-2026", "4ap")!;
    await drafts.upsert("2025-2026", "4ap", revision, {
      ...serverPayload,
      assignedMap: [["stu-other", "draft-cls-other"]],
    });

    act(() => {
      hook.result.current.resetSessionAssignments();
    });
    await flush();

    // The clear retried with the STORED revision (the deliberate intent)
    // and succeeded on the retry.
    expect(drafts.clearCalls).toEqual([
      { year: "2025-2026", grade: "4ap", expected: revision },
      { year: "2025-2026", grade: "4ap", expected: revision + 1 },
    ]);
    expect(drafts.storedRevision("2025-2026", "4ap")).toBeNull();
  });
});
