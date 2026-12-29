// ============================================================================
// FILE: src/features/academics/hooks/use-class-placement-studio.ts
// ============================================================================
import { nextSchoolYearCode } from "../../../domain/calc/academics/school-year";
import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { useRepositories } from "../../../app/providers/repository-provider";
import { useObservable } from "../../../shared/hooks/use-observable";
import { useToast } from "../../../app/providers/toast-provider";
import { useAuth } from "../../../app/providers/auth-provider";
import type { GradeLevel } from "../../../domain/model/student";
import {
  academicLevelFromGradeLevel,
  gradeYearFromGradeLevel,
  GRADE_LEVELS,
  GRADE_LEVEL_LABELS_FR,
} from "../../../domain/model/student";
import { normalizeTrackCode } from "../../../domain/model/filiere";
import type { AcademicClass } from "../../../domain/model/academic";
import {
  buildPlacementCandidatesPool,
  computeClassCompositionSummary,
  analyzeCohortBalance,
  autoBalancePlacements,
  validatePlacementFinalization,
  type PlacementCandidate,
  type ClassDraft,
  type ClassCompositionSummary,
  type BalanceAnalysisResult,
  type PlacementPoolSummary,
} from "../../../domain/calc/academics/class-placement";
import {
  placementDraftKey,
  readPlacementDraft,
  writePlacementDraft,
  clearPlacementDraft,
  PLACEMENT_DRAFT_VERSION,
} from "../placement/placement-draft-storage";
// T-639 (ADR-039): the draft's server home — the 0010 CAS seam. The
// localStorage layer below becomes the OFFLINE CACHE of the server draft
// (saves write locally first — work is never lost — then sync with the
// revision fence; a mismatch surfaces the Garder/Recharger choice,
// never a silent last-write-win).
import type {
  PlacementDraftConflict,
  PlacementDraftPayload,
} from "../../../domain/repository/placement-draft-repository";

/** What the hook exposes about a restored draft (the UI-346 reprise banner). */
export interface RestoredPlacementDraftInfo {
  readonly savedAt: string;
  /** T-639 (ADR-039): the saving clerk's name (the shared-draft trail). */
  readonly ownerName: string | null;
  readonly assignmentCount: number;
  readonly draftSectionCount: number;
}

/** The ADR-039 conflict choice surfaced to the UI: the stored revision's
 * evidence + the LOCAL payload « Garder » would push (the modal's two
 * buttons; nothing is discarded silently — the local copy rides the
 * conflict until the clerk chooses). */
export interface PlacementDraftConflictChoice {
  readonly conflict: PlacementDraftConflict;
  /** What « Garder votre version » pushes over the stored revision. */
  readonly localPayload: PlacementDraftPayload;
}

export function useClassPlacementStudio(initialGradeLevel: GradeLevel = "1ap") {
  const repos = useRepositories();
  const toast = useToast();
  const { session } = useAuth();

  const allStudents = useObservable(() => repos.students.observe(), []);
  const allClasses = useObservable(() => repos.classes.observe(), []);
  const allAcademicYears = useObservable(
    () => repos.academicYears.observeAll(),
    [],
  );
  const allSubjects = useObservable(() => repos.subjects.observe(), []);
  const configurations = useObservable(() => repos.subjects.observeConfigurations(), []);
  const allAssessments = useObservable(() => repos.grades.observeAll(), []);
  const allPersonnel = useObservable(() => repos.personnel.observe(), []);

  // Determine current & default target academic year
  const currentYear = allAcademicYears.find(y => y.isCurrent && !y.isArchived);
  const [selectedYear, setTargetYearCode] = useState<string>("");
  const targetYearCode = selectedYear || nextSchoolYearCode(currentYear?.code) || "";
  const [targetGradeLevel, setTargetGradeLevel] =
    useState<GradeLevel>(initialGradeLevel);

  // In-session temporary assignments map: studentId -> classId (or null for unassigned)
  const [assignedMap, setAssignedMap] = useState<Map<string, string | null>>(
    new Map(),
  );

  // In-session newly created class drafts
  const [customClassDrafts, setCustomClassDrafts] = useState<ClassDraft[]>([]);

  // In-session modified existing classes (room, homeroom teacher, capacity)
  const [modifiedClassPatches, setModifiedClassPatches] = useState<
    Map<string, Partial<ClassDraft>>
  >(new Map());

  const [isSubmitting, setIsSubmitting] = useState(false);

  // ------------------------------------------------------------------
  // UI-346 (T-532, GitHub issue #32 §4 — the "Free List"): the draft
  // persistence. The studio's working state survives navigation, tab
  // switches and application restarts — keyed per tenant + target year +
  // target grade so concurrent contexts never collide. The restore is
  // RE-VALIDATED against the live data (below); finalize and the explicit
  // reset CLEAR the draft (a completed workflow leaves nothing stale).
  //
  // T-639 (ADR-039): the draft is now STAFF-SHARED and SERVER-PERSISTED
  // (the 0010 CAS seam). This localStorage layer is the OFFLINE CACHE of
  // the server draft: saves write locally FIRST (work is never lost),
  // then sync with the revision fence; a revision mismatch surfaces the
  // Garder/Recharger conflict choice — never a silent last-write-win.
  // ------------------------------------------------------------------
  const tenantKey = session?.tenantId ?? "default";
  const draftKey = useMemo(
    () => placementDraftKey(tenantKey, targetYearCode, targetGradeLevel),
    [tenantKey, targetYearCode, targetGradeLevel],
  );
  /** The latest-ref pattern: the save effect writes under the CURRENT key
   * even when the context change and the state change land in the same
   * commit. */
  const draftKeyRef = useRef(draftKey);
  draftKeyRef.current = draftKey;
  /** Gate: nothing is written before the restore for the current key has
   * settled (else the initial empty state would clobber the draft). */
  const draftReadyRef = useRef(false);
  /** True while a restored draft awaits its re-validation pass (STATE, not a
   * ref: the validation must run in the commit AFTER the restored values
   * land — a ref flips synchronously and let the validation effect run in
   * the SAME commit with the PRE-restore closure, dropping every assignment
   * to a drafted section as a "vanished class"). */
  const [pendingValidation, setPendingValidation] = useState(false);
  const [restoredDraftInfo, setRestoredDraftInfo] =
    useState<RestoredPlacementDraftInfo | null>(null);

  // T-639: the server-side revision fence + the serialized sync queue +
  // the restore epoch (a context switch cancels the in-flight restore).
  const draftRevisionRef = useRef(0);
  const restoreEpochRef = useRef(0);
  /** The work-content of the last payload known to be on the server (or
   * freshly restored): an unchanged re-save skips the server round-trip
   * (a remount must not bump the revision or spam the audit trail). */
  const lastSyncedWorkRef = useRef<string | null>(null);
  /** The ADR-039 conflict choice (the modal's data). */
  const [draftConflict, setDraftConflict] =
    useState<PlacementDraftConflictChoice | null>(null);

  /** The draft's WORK CONTENT (everything but savedAt — the identity of a
   * draft for divergence/skip decisions). */
  const workContent = (p: PlacementDraftPayload): string =>
    JSON.stringify([
      p.assignedMap,
      p.customClassDrafts,
      p.modifiedClassPatches,
    ]);

  const hasDraftWork = (p: PlacementDraftPayload | null): p is PlacementDraftPayload =>
    !!p &&
    (p.assignedMap.length > 0 ||
      p.customClassDrafts.length > 0 ||
      p.modifiedClassPatches.length > 0);

  /** The pending server-sync operation (the LATEST one wins — a rapid
   * mutation burst coalesces into a single in-flight round-trip; a clear
   * supersedes a pending save and vice versa). */
  const pendingSyncOpRef = useRef<
    | {
        kind: "upsert";
        key: string;
        year: string;
        grade: GradeLevel;
        payload: PlacementDraftPayload;
        content: string;
      }
    | {
        kind: "clear";
        key: string;
        year: string;
        grade: GradeLevel;
        expected: number;
      }
    | null
  >(null);
  const syncInFlightRef = useRef(false);

  /** THE COALESCING PUMP — exactly one server round-trip in flight; the
   * latest pending op runs next with the revision the previous round-trip
   * learned (a rapid burst of mutations can never race two creates into a
   * spurious create/create conflict). A op for a SUPERSEDED context (the
   * key changed before the pump reached it) is dropped — the new context's
   * own restore owns its state. The pump STOPS on a surfaced conflict (the
   * clerk must choose; further saves would keep conflicting). */
  const pumpDraftSync = useCallback((): void => {
    if (syncInFlightRef.current) return; // the running pump picks the pending op up
    syncInFlightRef.current = true;
    const pump = async (): Promise<void> => {
      try {
        for (;;) {
          const op = pendingSyncOpRef.current;
          pendingSyncOpRef.current = null;
          if (!op) break;
          if (draftKeyRef.current !== op.key) continue; // superseded context
          if (op.kind === "upsert") {
            const r = await repos.placementDrafts.upsert(
              op.year,
              op.grade,
              draftRevisionRef.current,
              op.payload,
            );
            if (draftKeyRef.current !== op.key) continue;
            if (r.ok && r.value.kind === "saved") {
              draftRevisionRef.current = r.value.revision;
              lastSyncedWorkRef.current = op.content;
            } else if (r.ok && r.value.kind === "conflict") {
              setDraftConflict({ conflict: r.value.conflict, localPayload: op.payload });
              break; // the clerk must choose
            }
            // Err (offline): the work is safe in the local cache; the next
            // save (or the reconnect restore) retries the sync.
          } else {
            if (op.expected <= 0) continue; // nothing was ever synced
            const r = await repos.placementDrafts.clear(op.year, op.grade, op.expected);
            if (draftKeyRef.current !== op.key) continue;
            if (r.ok && r.value.kind === "conflict") {
              // A stale clear never clobbers a newer draft — retry once
              // with the stored revision (the deliberate finalize/reset
              // intent), then surface honestly if it still fences.
              const retry = await repos.placementDrafts.clear(
                op.year,
                op.grade,
                r.value.conflict.storedRevision,
              );
              if (draftKeyRef.current !== op.key) continue;
              if (retry.ok && retry.value.kind === "conflict") {
                toast.showInfo(
                  "Brouillon non effacé",
                  "Ce brouillon a été modifié par un autre agent après votre action ; il n'a pas été effacé.",
                );
              }
            }
          }
        }
      } finally {
        syncInFlightRef.current = false;
      }
    };
    void pump();
  }, [repos, toast]);

  // The RESTORE — runs on every context (key) change: the SERVER draft is
  // the truth (ADR-039); the localStorage draft is the offline cache and
  // the one-time migration source. A draft for the new context replaces
  // the in-memory state; NO draft means a FRESH session for that context.
  useEffect(() => {
    const epoch = ++restoreEpochRef.current;
    draftReadyRef.current = false;
    setDraftConflict(null);
    if (!targetYearCode) return;
    const key = draftKey;
    const year = targetYearCode;
    const grade = targetGradeLevel;
    const local = readPlacementDraft(key);

    const applyDraft = (
      payload: PlacementDraftPayload,
      info: { savedAt: string; ownerName: string | null },
    ) => {
      setAssignedMap(new Map(payload.assignedMap));
      setCustomClassDrafts(payload.customClassDrafts.map((d) => ({ ...d })));
      setModifiedClassPatches(new Map(payload.modifiedClassPatches));
      setRestoredDraftInfo({
        savedAt: info.savedAt,
        ownerName: info.ownerName,
        assignmentCount: payload.assignedMap.filter(([, cId]) => cId !== null).length,
        draftSectionCount: payload.customClassDrafts.length,
      });
      setPendingValidation(true);
    };

    const applyFresh = () => {
      setAssignedMap(new Map());
      setCustomClassDrafts([]);
      setModifiedClassPatches(new Map());
      setRestoredDraftInfo(null);
      setPendingValidation(false);
    };

    const run = async () => {
      // Nothing to revalidate until a draft actually lands.
      setPendingValidation(false);
      const r = await repos.placementDrafts.read(year, grade);
      if (epoch !== restoreEpochRef.current) return; // a newer context won

      if (r.ok && r.value) {
        // The server draft is the truth.
        const server = r.value;
        draftRevisionRef.current = server.revision;
        lastSyncedWorkRef.current = workContent(server.payload);
        if (hasDraftWork(local) && workContent(local) !== lastSyncedWorkRef.current) {
          // ADR-039 rule 8: the server draft WINS the display; the local
          // copy is OFFERED through the conflict wording (nothing is
          // discarded silently).
          applyDraft(server.payload, {
            savedAt: server.savedAt,
            ownerName: server.ownerName,
          });
          setDraftConflict({
            conflict: {
              storedRevision: server.revision,
              ownerName: server.ownerName,
              savedAt: server.savedAt,
            },
            localPayload: local,
          });
        } else {
          applyDraft(server.payload, {
            savedAt: server.savedAt,
            ownerName: server.ownerName,
          });
        }
      } else if (r.ok && hasDraftWork(local)) {
        // No server draft + a local one: the ONE-TIME MIGRATION IMPORT
        // (ADR-039 rule 8) — the localStorage draft becomes revision 1.
        // Idempotent by construction: once imported, the server draft
        // exists and this path never runs again for the context.
        const imported = await repos.placementDrafts.upsert(
          year,
          grade,
          0,
          local,
        );
        if (epoch !== restoreEpochRef.current) return;
        if (imported.ok && imported.value.kind === "saved") {
          draftRevisionRef.current = imported.value.revision;
          lastSyncedWorkRef.current = workContent(local);
          applyDraft(local, {
            savedAt: local.savedAt,
            ownerName: session?.displayName ?? null,
          });
        } else if (imported.ok && imported.value.kind === "conflict") {
          // Another clerk created the draft concurrently — re-read and
          // offer the same choice.
          const again = await repos.placementDrafts.read(year, grade);
          if (epoch !== restoreEpochRef.current) return;
          if (again.ok && again.value) {
            draftRevisionRef.current = again.value.revision;
            lastSyncedWorkRef.current = workContent(again.value.payload);
            applyDraft(again.value.payload, {
              savedAt: again.value.savedAt,
              ownerName: again.value.ownerName,
            });
            setDraftConflict({
              conflict: {
                storedRevision: again.value.revision,
                ownerName: again.value.ownerName,
                savedAt: again.value.savedAt,
              },
              localPayload: local,
            });
          } else {
            draftRevisionRef.current = 0;
            lastSyncedWorkRef.current = null;
            applyDraft(local, {
              savedAt: local.savedAt,
              ownerName: session?.displayName ?? null,
            });
          }
        } else {
          // The import failed (offline / no write permission): the local
          // draft remains the working state as the offline cache — the
          // revision is unknown (0) and the first save retries the sync.
          draftRevisionRef.current = 0;
          lastSyncedWorkRef.current = null;
          applyDraft(local, {
            savedAt: local.savedAt,
            ownerName: session?.displayName ?? null,
          });
        }
      } else if (!r.ok && hasDraftWork(local)) {
        // The read failed (offline): the offline cache restores the work
        // (ADR-039 rule 7 — a local draft that never synced stays
        // readable; the revision is unknown, so the reconnect sync either
        // creates or conflicts, never blindly overwrites).
        draftRevisionRef.current = 0;
        lastSyncedWorkRef.current = null;
        applyDraft(local, {
          savedAt: local.savedAt,
          ownerName: session?.displayName ?? null,
        });
      } else {
        draftRevisionRef.current = 0;
        lastSyncedWorkRef.current = null;
        applyFresh();
      }
      draftReadyRef.current = true;
    };

    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  // The SAVE — every state mutation persists the working draft LOCAL-FIRST
  // (work is never lost), then syncs the server draft through the revision
  // fence; an emptied state (post-finalize / post-reset) CLEARS the draft
  // instead of writing an empty husk. An UNCHANGED re-save (the restore
  // itself re-fires this effect) skips the server round-trip.
  useEffect(() => {
    if (!draftReadyRef.current) return;
    const key = draftKeyRef.current;
    const year = targetYearCode;
    const grade = targetGradeLevel;
    const hasWork =
      assignedMap.size > 0 ||
      customClassDrafts.length > 0 ||
      modifiedClassPatches.size > 0;
    if (!hasWork) {
      clearPlacementDraft(key);
      lastSyncedWorkRef.current = null;
      const expected = draftRevisionRef.current;
      draftRevisionRef.current = 0;
      pendingSyncOpRef.current = {
        kind: "clear",
        key,
        year,
        grade,
        expected,
      };
      pumpDraftSync();
      return;
    }
    const payload: PlacementDraftPayload = {
      version: PLACEMENT_DRAFT_VERSION,
      targetYearCode: year,
      targetGradeLevel: grade,
      assignedMap: Array.from(assignedMap.entries()),
      customClassDrafts,
      modifiedClassPatches: Array.from(modifiedClassPatches.entries()),
      savedAt: new Date().toISOString(),
    };
    writePlacementDraft(key, payload); // LOCAL-FIRST — never lost
    const content = workContent(payload);
    if (content === lastSyncedWorkRef.current) return; // unchanged re-save
    pendingSyncOpRef.current = {
      kind: "upsert",
      key,
      year,
      grade,
      payload,
      content,
    };
    pumpDraftSync();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assignedMap, customClassDrafts, modifiedClassPatches]);

  // T-639: the conflict CHOICES — Garder (overwrite the stored revision
  // with the local working state; ownership switches) and Recharger
  // (discard the local state, load the stored draft). Both re-validate
  // through the SAME restore pipeline (a chosen draft is exactly as
  // untrusted as any other restored source).
  const keepLocalPlacementDraft = useCallback(async () => {
    const choice = draftConflict;
    if (!choice) return;
    const year = targetYearCode;
    const grade = targetGradeLevel;
    const payload = choice.localPayload;
    const r = await repos.placementDrafts.upsert(
      year,
      grade,
      choice.conflict.storedRevision,
      payload,
    );
    if (!r.ok) {
      toast.showError(
        "Brouillon non conservé",
        "La version du serveur n'a pas pu être remplacée. Votre travail reste enregistré sur cet appareil.",
      );
      return;
    }
    if (r.value.kind === "conflict") {
      // The stored revision moved again — re-surface with the new evidence.
      setDraftConflict({ conflict: r.value.conflict, localPayload: payload });
      return;
    }
    draftRevisionRef.current = r.value.revision;
    lastSyncedWorkRef.current = workContent(payload);
    setDraftConflict(null);
    // Adopt the kept local state through the same validated pipeline.
    setAssignedMap(new Map(payload.assignedMap));
    setCustomClassDrafts(payload.customClassDrafts.map((d) => ({ ...d })));
    setModifiedClassPatches(new Map(payload.modifiedClassPatches));
    setRestoredDraftInfo({
      savedAt: payload.savedAt,
      ownerName: session?.displayName ?? null,
      assignmentCount: payload.assignedMap.filter(([, cId]) => cId !== null).length,
      draftSectionCount: payload.customClassDrafts.length,
    });
    setPendingValidation(true);
    writePlacementDraft(draftKeyRef.current, payload);
    toast.showInfo(
      "Votre version conservée",
      "Votre brouillon a remplacé celui de l'autre agent.",
    );
  }, [draftConflict, targetYearCode, targetGradeLevel, repos, toast, session]);

  const reloadPlacementDraftFromServer = useCallback(async () => {
    const choice = draftConflict;
    if (!choice) return;
    setDraftConflict(null);
    const year = targetYearCode;
    const grade = targetGradeLevel;
    const r = await repos.placementDrafts.read(year, grade);
    if (!r.ok || !r.value) {
      toast.showInfo(
        "Brouillon rechargé",
        "Aucun brouillon du serveur n'a pu être lu ; votre travail local reste enregistré sur cet appareil.",
      );
      return;
    }
    const server = r.value;
    draftRevisionRef.current = server.revision;
    lastSyncedWorkRef.current = workContent(server.payload);
    setAssignedMap(new Map(server.payload.assignedMap));
    setCustomClassDrafts(server.payload.customClassDrafts.map((d) => ({ ...d })));
    setModifiedClassPatches(new Map(server.payload.modifiedClassPatches));
    setRestoredDraftInfo({
      savedAt: server.savedAt,
      ownerName: server.ownerName,
      assignmentCount: server.payload.assignedMap.filter(([, cId]) => cId !== null).length,
      draftSectionCount: server.payload.customClassDrafts.length,
    });
    setPendingValidation(true);
    writePlacementDraft(draftKeyRef.current, server.payload);
  }, [draftConflict, targetYearCode, targetGradeLevel, repos, toast]);

  // Target academic year entity (if exists)
  const targetYearEntity = useMemo(
    () => allAcademicYears.find((y) => y.code === targetYearCode) ?? null,
    [allAcademicYears, targetYearCode],
  );

  const targetYearId = targetYearEntity?.id ?? `ay-${targetYearCode}`;

  // Existing classes in repository matching target year and target grade
  const existingTargetClasses = useMemo(() => {
    return allClasses.filter(
      (c) =>
        (c.academicYear === targetYearCode ||
          c.academicYearId === targetYearId) &&
        c.gradeCode === targetGradeLevel &&
        c.isActive,
    );
  }, [allClasses, targetYearCode, targetYearId, targetGradeLevel]);

  // Combined ClassDrafts for current grade level (existing + newly drafted sections)
  const classDrafts = useMemo<ClassDraft[]>(() => {
    const drafts: ClassDraft[] = existingTargetClasses.map((c) => {
      const patch = modifiedClassPatches.get(c.id);
      return {
        id: c.id,
        name: patch?.name ?? c.name,
        section: patch?.section ?? c.section,
        gradeCode: c.gradeCode,
        level: c.level,
        gradeYear: c.gradeYear,
        academicYearId: c.academicYearId,
        academicYearCode: c.academicYear,
        // T-401: the section's classification (existing class → its own;
        // the patch layer deliberately does not change classification).
        filiereCode: c.filiereCode ?? null,
        specialiteCode: c.specialiteCode ?? null,
        room: patch?.room !== undefined ? patch.room : c.room,
        capacity: patch?.capacity !== undefined ? patch.capacity : c.capacity,
        homeroomTeacherId:
          patch?.homeroomTeacherId !== undefined
            ? patch.homeroomTeacherId
            : c.homeroomTeacherId,
        homeroomTeacherName:
          patch?.homeroomTeacherName !== undefined
            ? patch.homeroomTeacherName
            : c.homeroomTeacherName,
        notes: patch?.notes !== undefined ? patch.notes : c.notes,
        isNew: false,
      };
    });

    const newDraftsForGrade = customClassDrafts.filter(
      (d) =>
        d.gradeCode === targetGradeLevel &&
        d.academicYearCode === targetYearCode,
    );

    return [...drafts, ...newDraftsForGrade];
  }, [
    existingTargetClasses,
    modifiedClassPatches,
    customClassDrafts,
    targetGradeLevel,
    targetYearCode,
  ]);

  // Build the complete candidate pool of eligible students for this grade
  const rawCandidatePool = useMemo(() => {
    return buildPlacementCandidatesPool({
      students: allStudents,
      targetGradeLevel,
      targetAcademicYear: targetYearCode,
      existingTargetClasses,
      previousAcademicYearCode: allAcademicYears.find(y => nextSchoolYearCode(y.code) === targetYearCode)?.code,
      configurations,
      previousClasses: allClasses,
      assessments: allAssessments,
      subjects: allSubjects,
    });
  }, [
    allStudents,
    targetGradeLevel,
    targetYearCode,
    existingTargetClasses,
    allAcademicYears,
    configurations,
    allClasses,
    allAssessments,
    allSubjects,
  ]);

  // Merge in-session assignment state with raw candidate pool
  const candidatePool = useMemo<PlacementCandidate[]>(() => {
    return rawCandidatePool.map((c) => {
      if (assignedMap.has(c.studentId)) {
        const sessionAssigned = assignedMap.get(c.studentId) ?? null;
        return {
          ...c,
          assignedClassId: sessionAssigned,
        };
      }
      return c;
    });
  }, [rawCandidatePool, assignedMap]);

  // The RE-VALIDATION (UI-346) — once per restore, gated on the students
  // cache having loaded (an empty pool while loading must never drop a
  // draft): students no longer eligible drop out; assignments to classes
  // that no longer exist (or are inactive) drop back to the reserve
  // HONESTLY — never a silent ghost; patches for deleted classes drop.
  useEffect(() => {
    if (!pendingValidation) return;
    if (allStudents.length === 0) return;
    const poolIds = new Set(rawCandidatePool.map((c) => c.studentId));
    const validClassIds = new Set<string>([
      ...existingTargetClasses.map((c) => c.id),
      ...customClassDrafts.map((d) => d.id),
    ]);
    let droppedStudents = 0;
    let droppedClassTargets = 0;
    const nextAssignments = new Map<string, string | null>();
    for (const [studentId, classId] of assignedMap.entries()) {
      if (!poolIds.has(studentId)) {
        droppedStudents += 1;
        continue;
      }
      if (classId !== null && !validClassIds.has(classId)) {
        droppedClassTargets += 1;
        continue;
      }
      nextAssignments.set(studentId, classId);
    }
    const nextPatches = new Map<string, Partial<ClassDraft>>();
    for (const [classId, patch] of modifiedClassPatches.entries()) {
      if (existingTargetClasses.some((c) => c.id === classId)) {
        nextPatches.set(classId, patch);
      }
    }
    setAssignedMap(nextAssignments);
    setModifiedClassPatches(nextPatches);
    setPendingValidation(false);
    // Nothing survived the re-validation → there is no reprise to announce.
    if (
      nextAssignments.size === 0 &&
      customClassDrafts.length === 0 &&
      nextPatches.size === 0
    ) {
      setRestoredDraftInfo(null);
    }
    if (droppedStudents > 0 || droppedClassTargets > 0) {
      const parts: string[] = [];
      if (droppedStudents > 0) {
        parts.push(`${droppedStudents} élève(s) sorti(s) du registre éligible`);
      }
      if (droppedClassTargets > 0) {
        parts.push(`${droppedClassTargets} affectation(s) vers une classe disparue`);
      }
      toast.showInfo(
        "Session reprise — ajustements",
        `${parts.join(" · ")} : ces éléments obsolètes ont été écartés de la reprise.`,
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingValidation, rawCandidatePool, existingTargetClasses, customClassDrafts, allStudents.length, assignedMap, modifiedClassPatches]);

  const unassignedCandidates = useMemo(
    () => candidatePool.filter((c) => c.assignedClassId === null),
    [candidatePool],
  );

  const getAssignedCandidatesForClass = useCallback(
    (classId: string) => {
      return candidatePool.filter((c) => c.assignedClassId === classId);
    },
    [candidatePool],
  );

  // Composition metrics per class
  const classSummaries = useMemo<ClassCompositionSummary[]>(() => {
    return classDrafts.map((draft) => {
      const assigned = candidatePool.filter(
        (c) => c.assignedClassId === draft.id,
      );
      return computeClassCompositionSummary(draft, assigned);
    });
  }, [classDrafts, candidatePool]);

  // Equilibrium & Balance Analysis
  const balanceAnalysis = useMemo<BalanceAnalysisResult>(() => {
    return analyzeCohortBalance(classSummaries);
  }, [classSummaries]);

  // Pool high-level summary
  const poolSummary = useMemo<PlacementPoolSummary>(() => {
    const totalAssigned = candidatePool.filter(
      (c) => c.assignedClassId !== null,
    ).length;
    const promotedTotal = candidatePool.filter(
      (c) => c.provenance === "promoted",
    ).length;
    const repeatingTotal = candidatePool.filter(
      (c) => c.provenance === "repeating",
    ).length;
    const newStudentTotal = candidatePool.filter(
      (c) => c.provenance === "new_student" || c.provenance === "transferred",
    ).length;

    return {
      targetGradeLevel,
      targetAcademicYear: targetYearCode,
      totalEligibleCount: candidatePool.length,
      totalAssignedCount: totalAssigned,
      totalUnassignedCount: unassignedCandidates.length,
      promotedTotal,
      repeatingTotal,
      newStudentTotal,
      classSummaries,
      balanceAnalysis,
    };
  }, [
    candidatePool,
    targetGradeLevel,
    targetYearCode,
    unassignedCandidates.length,
    classSummaries,
    balanceAnalysis,
  ]);

  // Actions
  const assignStudent = useCallback((studentId: string, classId: string) => {
    setAssignedMap((prev) => new Map(prev).set(studentId, classId));
  }, []);

  const unassignStudent = useCallback((studentId: string) => {
    setAssignedMap((prev) => new Map(prev).set(studentId, null));
  }, []);

  const moveStudent = useCallback((studentId: string, toClassId: string) => {
    setAssignedMap((prev) => new Map(prev).set(studentId, toClassId));
  }, []);

  const bulkAssignStudents = useCallback(
    (studentIds: readonly string[], classId: string) => {
      setAssignedMap((prev) => {
        const next = new Map(prev);
        studentIds.forEach((id) => next.set(id, classId));
        return next;
      });
    },
    [],
  );

  const bulkUnassignStudents = useCallback((studentIds: readonly string[]) => {
    setAssignedMap((prev) => {
      const next = new Map(prev);
      studentIds.forEach((id) => next.set(id, null));
      return next;
    });
  }, []);

  const buildSection = useCallback(
    (input: {
      name?: string;
      section: string;
      room?: string | null;
      capacity?: number | null;
      homeroomTeacherId?: string | null;
      homeroomTeacherName?: string | null;
      notes?: string | null;
      /** T-401: the new section's academic stream (null = untagged). */
      filiereCode?: string | null;
      /** T-401: the new section's spécialité (null = none). */
      specialiteCode?: string | null;
    }) => {
      const level = academicLevelFromGradeLevel(targetGradeLevel);
      const gradeYear = gradeYearFromGradeLevel(targetGradeLevel);
      const derivedName = input.name?.trim()
        ? input.name.trim()
        : `${GRADE_LEVEL_LABELS_FR[targetGradeLevel]} - ${input.section}`;

      const newDraft: ClassDraft = {
        id: `draft-cls-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: derivedName,
        section: input.section,
        gradeCode: targetGradeLevel,
        level,
        gradeYear,
        academicYearId: targetYearId,
        academicYearCode: targetYearCode,
        // T-401: the drafted classification (normalized: "general" → untagged).
        filiereCode: normalizeTrackCode(input.filiereCode),
        specialiteCode: normalizeTrackCode(input.specialiteCode),
        room: input.room ?? null,
        capacity: input.capacity ?? null,
        homeroomTeacherId: input.homeroomTeacherId ?? null,
        homeroomTeacherName: input.homeroomTeacherName ?? null,
        notes: input.notes ?? null,
        isNew: true,
      };

      return newDraft;
    },
    [targetGradeLevel, targetYearId, targetYearCode],
  );

  const createClassDraft = useCallback((input: Parameters<typeof buildSection>[0]) => {
    const draft = buildSection(input);
    setCustomClassDrafts(prev => [...prev, draft]);
    toast.showSuccess("Section ajoutée", `« ${draft.name} » est prête pour l’affectation.`);
  }, [buildSection, toast]);

  // Source omitted means the reserve only. Never reshuffle other sections.
  const distributeSections = (count: number, capacity: number, sourceId?: string) => {
    if (isSubmitting || draftConflict || !targetYearCode) return;
    const source = classDrafts.find(d => d.id === sourceId);
    const pupils = sourceId ? getAssignedCandidatesForClass(sourceId) : unassignedCandidates;
    if ((sourceId && (!source || count !== 2)) || !Number.isSafeInteger(count) ||
        count < 1 || count > pupils.length) {
      toast.showError("Répartition impossible", "Prévoyez au moins un élève par section.");
      return;
    }
    const required = Math.ceil(pupils.length / count);
    if (!Number.isSafeInteger(capacity) || capacity < required) {
      toast.showError("Capacité insuffisante", `Prévoyez au moins ${required} places par section.`);
      return;
    }
    const used = new Set(classDrafts.flatMap(d => [d.section, d.name]).map(s => s.trim().toLowerCase()));
    const drafts: ClassDraft[] = [];
    for (let index = 0; drafts.length < count; index++) {
      let suffix = "";
      for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
        suffix = String.fromCharCode(65 + (n - 1) % 26) + suffix;
      }
      const section = "Section " + suffix;
      if (used.has(suffix.toLowerCase()) || used.has(section.toLowerCase())) continue;
      const draft = buildSection({ section, capacity, filiereCode: source?.filiereCode,
        specialiteCode: source?.specialiteCode });
      if (!used.has(draft.name.toLowerCase())) drafts.push(draft);
    }
    const mapping = autoBalancePlacements(pupils, drafts);
    const check = validatePlacementFinalization({ classes: drafts, candidates: pupils, assignedMap: mapping });
    if (mapping.size !== pupils.length || !check.isValid) {
      toast.showError("Répartition impossible", check.errors[0] ?? "Vérifiez la liste des élèves.");
      return;
    }
    // Retire only a temporary source. Persisted classes remain in the school.
    setCustomClassDrafts(prev => [...prev.filter(d => d.id !== sourceId), ...drafts]);
    if (source?.isNew) setModifiedClassPatches(prev => {
      const next = new Map(prev);
      next.delete(source.id);
      return next;
    });
    setAssignedMap(prev => new Map([...prev, ...mapping]));
    const loads = new Map<string, number>();
    for (const id of mapping.values()) loads.set(id, (loads.get(id) ?? 0) + 1);
    const sizes = drafts.map(d => loads.get(d.id) ?? 0);
    toast.showSuccess(`${pupils.length} élèves répartis`, `Effectifs par section · ${sizes.join(" / ")}`);
  };

  const updateClassDraft = useCallback(
    (classId: string, patch: Partial<ClassDraft>) => {
      setCustomClassDrafts((prev) =>
        prev.map((d) => (d.id === classId ? { ...d, ...patch } : d)),
      );
      setModifiedClassPatches((prev) => {
        const existing = prev.get(classId) ?? {};
        return new Map(prev).set(classId, { ...existing, ...patch });
      });
    },
    [],
  );

  const removeClassDraft = useCallback((classId: string) => {
    setCustomClassDrafts((prev) => prev.filter((d) => d.id !== classId));
    // Unassign any students who were placed in this class
    setAssignedMap((prev) => {
      const next = new Map(prev);
      for (const [sId, cId] of next.entries()) {
        if (cId === classId) next.set(sId, null);
      }
      return next;
    });
  }, []);

  const applyAutoBalance = useCallback(
    (strategy: "balanced" | "gender_first" | "gpa_first" = "balanced") => {
      if (classDrafts.length <= 1) {
        toast.showInfo(
          "Équilibrage impossible",
          "Créez au moins 2 sections pour lancer la répartition automatique.",
        );
        return;
      }
      const mapping = autoBalancePlacements(
        candidatePool,
        classDrafts,
        strategy,
      );
      setAssignedMap((prev) => {
        const next = new Map(prev);
        for (const [studentId, classId] of mapping.entries()) {
          next.set(studentId, classId);
        }
        return next;
      });
      toast.showSuccess(
        "Équilibrage automatique appliqué",
        `${mapping.size} élève(s) répartis de façon homogène entre les ${classDrafts.length} sections.`,
      );
    },
    [classDrafts, candidatePool, toast],
  );

  const resetSessionAssignments = useCallback(() => {
    setAssignedMap(new Map());
    setCustomClassDrafts([]);
    setModifiedClassPatches(new Map());
    setRestoredDraftInfo(null);
    // UI-346: a deliberate reset DISCARDS the persisted draft — the
    // operator explicitly chose to start this context over. T-639: the
    // server draft clears through the SAME CAS discipline (a stale clear
    // never clobbers a newer draft; the honest toast says so).
    const key = draftKeyRef.current;
    const year = targetYearCode;
    const grade = targetGradeLevel;
    const expected = draftRevisionRef.current;
    clearPlacementDraft(key);
    lastSyncedWorkRef.current = null;
    draftRevisionRef.current = 0;
    pendingSyncOpRef.current = { kind: "clear", key, year, grade, expected };
    pumpDraftSync();
    toast.showInfo(
      "Session réinitialisée",
      "Toutes les affectations temporaires ont été réinitialisées.",
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetYearCode, targetGradeLevel, repos, toast]);

  // Final commit to repository
  const finalizePlacements = useCallback(async () => {
    if (!session) {
      toast.showError("Erreur d'authentification", "Vous devez être connecté.");
      return;
    }

    if (!targetYearCode) {
      toast.showError("Année manquante", "Choisissez une année scolaire.");
      return;
    }
    const validation = validatePlacementFinalization({
      classes: classDrafts,
      candidates: candidatePool,
      assignedMap: new Map<string, string>(
        [...assignedMap.entries()].filter(
          (entry): entry is [string, string] => entry[1] !== null,
        ),
      ),
    });

    if (!validation.isValid) {
      toast.showError("Validation échouée", validation.errors[0]);
      return;
    }

    setIsSubmitting(true);
    try {
      // T-370 (ACAD-500): ONE atomic repository call — the whole batch
      // (section creations + existing-section patches + student assignments
      // + the class.placement_finalize audit entry) commits or rolls back
      // together server-side. This replaces the 08f7f13 sequential
      // classes+students loop whose defects were: students pointed at
      // "draft-cls-…" ids that never existed (the created classes' real ids
      // were discarded), every repository Result silently swallowed, and
      // the existing-class patches computed but never persisted.
      const newDraftIds = new Set(
        classDrafts.filter((d) => d.isNew).map((d) => d.id),
      );

      const newClassesPayload = classDrafts
        .filter((d) => d.isNew)
        .map((d) => ({
          clientDraftId: d.id,
          code: `CLS-${d.gradeCode.toUpperCase()}-${d.section.replace(/\s+/g, "").toUpperCase()}-${Date.now().toString(36).slice(-3)}`,
          name: d.name,
          gradeCode: d.gradeCode,
          section: d.section,
          // T-401: the drafted classification (0107 server-side validated).
          filiereCode: d.filiereCode,
          specialiteCode: d.specialiteCode,
          room: d.room,
          capacity: d.capacity,
          homeroomTeacherId: d.homeroomTeacherId,
          homeroomTeacherName: d.homeroomTeacherName,
        }));

      // Patches to EXISTING classes only (the repository contract requires
      // real class ids here — a draft id is a contract violation the server
      // rejects).
      const classesUpdatesPayload = Array.from(
        modifiedClassPatches.entries(),
      )
        .filter(([id]) => !newDraftIds.has(id))
        .map(([id, patch]) => ({
          id,
          ...(patch.room !== undefined ? { room: patch.room } : {}),
          ...(patch.capacity !== undefined ? { capacity: patch.capacity } : {}),
          ...(patch.homeroomTeacherId !== undefined
            ? { homeroomTeacherId: patch.homeroomTeacherId }
            : {}),
          ...(patch.homeroomTeacherName !== undefined
            ? { homeroomTeacherName: patch.homeroomTeacherName }
            : {}),
        }));

      const studentAssignmentsPayload = candidatePool
        .filter((c) => c.assignedClassId !== null)
        .map((c) => ({
          studentId: c.studentId,
          targetClassId: c.assignedClassId!,
          gradeLevel: targetGradeLevel,
          level: academicLevelFromGradeLevel(targetGradeLevel),
          gradeYear: gradeYearFromGradeLevel(targetGradeLevel),
        }));

      const result = await repos.classPlacement.finalizePlacements({
        targetAcademicYearId: targetYearEntity?.id ?? null,
        targetAcademicYearCode: targetYearCode,
        newClasses: newClassesPayload,
        classesToUpdate: classesUpdatesPayload,
        studentAssignments: studentAssignmentsPayload,
        performedBy: session.userId,
        performedByName: session.displayName,
      });

      if (!result.ok) {
        // Honest failure surfacing (the WEAK-019/DATA-013 family rule): the
        // batch either committed atomically or NOTHING landed — never a
        // partial success with a congratulatory toast.
        toast.showError(
          "Échec de la constitution des classes",
          result.error.userMessage,
        );
        return;
      }

      toast.showSuccess(
        "Constitution des classes validée",
        `${result.value.assignedStudentsCount} élève(s) affecté(s), ` +
          `${result.value.createdClassesCount} section(s) créée(s) pour l'année ${targetYearCode}.`,
      );
      setAssignedMap(new Map());
      setCustomClassDrafts([]);
      setModifiedClassPatches(new Map());
      setRestoredDraftInfo(null);
      // UI-346: a FINALIZED workflow leaves no stale draft behind — the
      // committed constitution is now the server's truth (students.class_id).
      // T-639: the server draft clears through the SAME CAS discipline.
      const key = draftKeyRef.current;
      const year = targetYearCode;
      const grade = targetGradeLevel;
      const expected = draftRevisionRef.current;
      clearPlacementDraft(key);
      lastSyncedWorkRef.current = null;
      draftRevisionRef.current = 0;
      pendingSyncOpRef.current = { kind: "clear", key, year, grade, expected };
      pumpDraftSync();
    } finally {
      setIsSubmitting(false);
    }
  }, [
    session,
    classDrafts,
    candidatePool,
    assignedMap,
    targetGradeLevel,
    targetYearEntity,
    targetYearCode,
    modifiedClassPatches,
    repos,
    toast,
    pumpDraftSync,
  ]);

  return {
    targetYearCode,
    setTargetYearCode,
    targetGradeLevel,
    setTargetGradeLevel,
    availableGradeLevels: GRADE_LEVELS,
    availableYears: allAcademicYears,
    personnel: allPersonnel,
    classDrafts,
    candidatePool,
    unassignedCandidates,
    getAssignedCandidatesForClass,
    classSummaries,
    balanceAnalysis,
    poolSummary,
    assignStudent,
    unassignStudent,
    moveStudent,
    bulkAssignStudents,
    bulkUnassignStudents,
    createClassDraft,
    distributeSections,
    updateClassDraft,
    removeClassDraft,
    applyAutoBalance,
    resetSessionAssignments,
    finalizePlacements,
    isSubmitting,
    /** UI-346 (T-532): non-null right after a draft restore — the reprise
     * banner's data (the draft's age + the owner + the restored work's
     * size). */
    restoredDraftInfo,
    /** T-639 (ADR-039): non-null while another clerk's revision fences the
     * local one — the Garder/Recharger conflict choice's data. */
    draftConflict,
    /** T-639: « Garder votre version » — overwrite the stored revision with
     * the local working state (ownership switches to the overwriter). */
    keepLocalPlacementDraft,
    /** T-639: « Recharger la sienne » — discard the local working state and
     * load the stored draft (through the same re-validating pipeline). */
    reloadPlacementDraftFromServer,
  };
}
