// ============================================================================
// FILE: src/infrastructure/supabase/repositories/supabase-timetable-repository.ts
// ============================================================================
/**
 * The Supabase TimetableRepository — T-404 (ADR-020, migrations 0109/0110).
 *
 * Persistence for: timetable_configurations, rooms, timetable_constraints,
 * timetable_versions, timetable_entries. Generation consumes the canonical
 * domain + the solver registry; manual adjustments run the canonical
 * validator (calc/timetable/constraints.ts) BEFORE any write — the DB
 * unique indexes are the final backstop (0109 §5b).
 *
 * Publish goes through the canonical fn_timetable_publish RPC (0109 §7);
 * every mutation writes an audit entry via write_audit_log (0014).
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Result } from "../../../core/result";
import { Ok, Err } from "../../../core/result";
import { Errors } from "../../../core/app-error";
import { supabaseErrorToAppError } from "../supabase-client";
import { SubjectBehavior } from "../../mock/subject-behavior";
import { getTenantId, isUuid, paginateKeyset } from "./supabase-shared-repositories";
import type { Observable } from "../../../domain/repository/repository";
import type {
  ActorContext,
  CreateRoomInput,
  CreateTimetableConstraintInput,
  GenerateTimetableOptions,
  MoveTimetableEntryInput,
  SaveTimetableConfigurationInput,
  TimetableRepository,
  UpdateRoomInput,
  UpdateTimetableConstraintInput,
} from "../../../domain/repository/timetable-repository";
import { assertTransitionAllowed } from "../../../domain/repository/timetable-repository";
import type {
  Room,
  RoomType,
  TimetableConfiguration,
  TimetableConstraint,
  TimetableDay,
  TimetablePeriod,
  TimetableBreak,
  TimetableProblem,
  TimetableScheduleEntry,
  TimetableSlotAssignment,
  TimetableVersion,
  TimetableVersionStatus,
} from "../../../domain/model/timetable";
import {
  parseTimetableDay,
  ROOM_TYPES,
  slotAssignmentFromEntry,
  TIMETABLE_CONSTRAINT_KINDS,
} from "../../../domain/model/timetable";
import { publicationErrors, blockingMoveViolations, validateTimetable } from "../../../domain/calc/timetable/constraints";
import {
  analyzeTimetableFeasibility,
  feasibilityErrorMessage,
  persistedValidationError,
  validatePersistedSolution,
} from "../../../domain/calc/timetable/feasibility";
import {
  getTimetableSolver,
  GREEDY_SOLVER_ID,
} from "../../../domain/calc/timetable/solver";
import { timetableAcademicInputs } from "../../../domain/calc/timetable/academic-inputs";
import { createGenerationProgressForwarder } from "../../../domain/calc/timetable/generation-progress";

// ============================================================================
// Row mappers (0109 wire shapes → canonical domain)
// ============================================================================

function mapConfigurationRow(row: Record<string, any>): TimetableConfiguration {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    academicYearId: row.academic_year_id,
    label: row.label,
    schoolDays: (row.school_days ?? []).map(
      (d: string) => parseTimetableDay(d) ?? "monday",
    ),
    periods: (row.periods ?? []).map((p: Record<string, any>) => ({
      index: Number(p.index),
      label: String(p.label ?? `S${p.index}`),
      startMinutes: Number(p.startMinutes),
      endMinutes: Number(p.endMinutes),
    })),
    breaks: (row.breaks ?? []).map((b: Record<string, any>) => ({
      afterPeriodIndex: Number(b.afterPeriodIndex),
      label: String(b.label ?? "Pause"),
      startMinutes: Number(b.startMinutes),
      endMinutes: Number(b.endMinutes),
    })),
    defaultLessonMinutes: Number(row.default_lesson_minutes ?? 60),
    maxPeriodsPerDay: Number(row.max_periods_per_day ?? 8),
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapRoomRow(row: Record<string, any>): Room {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    code: row.code,
    name: row.name,
    roomType: (ROOM_TYPES as readonly string[]).includes(row.room_type)
      ? (row.room_type as RoomType)
      : "other",
    capacity: row.capacity != null ? Number(row.capacity) : null,
    building: row.building ?? null,
    floorLabel: row.floor_label ?? null,
    isActive: Boolean(row.is_active),
    notes: row.notes ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapConstraintRow(row: Record<string, any>): TimetableConstraint {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    academicYearId: row.academic_year_id,
    scope: row.scope,
    entityId: row.entity_id ?? null,
    kind: (TIMETABLE_CONSTRAINT_KINDS as readonly string[]).includes(row.kind)
      ? (row.kind as TimetableConstraint["kind"])
      : "free_day",
    severity: row.severity === "soft" ? "soft" : "hard",
    params: row.params ?? {},
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapVersionRow(row: Record<string, any>): TimetableVersion {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    academicYearId: row.academic_year_id,
    versionNumber: Number(row.version_number),
    status: row.status as TimetableVersionStatus,
    label: row.label ?? null,
    solverId: row.solver_id,
    solverBuild: row.solver_build ?? null,
    generationParams: row.generation_params ?? {},
    statistics: row.statistics ?? {},
    hardViolationCount: Number(row.hard_violation_count ?? 0),
    softViolationCount: Number(row.soft_violation_count ?? 0),
    unplacedCount: Number(row.unplaced_count ?? 0),
    createdBy: row.created_by ?? null,
    createdByName: row.created_by_name ?? null,
    reviewedBy: row.reviewed_by ?? null,
    reviewedAt: row.reviewed_at ?? null,
    reviewNote: row.review_note ?? null,
    approvedBy: row.approved_by ?? null,
    approvedAt: row.approved_at ?? null,
    publishedBy: row.published_by ?? null,
    publishedAt: row.published_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapEntryRow(row: Record<string, any>): TimetableScheduleEntry {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    academicYearId: row.academic_year_id,
    versionId: row.version_id,
    classId: row.class_id,
    subjectId: row.subject_id,
    teacherId: row.teacher_id ?? null,
    roomId: row.room_id ?? null,
    day: parseTimetableDay(row.day) ?? "monday",
    periodIndex: Number(row.period_index),
    startMinutes: Number(row.start_minutes),
    endMinutes: Number(row.end_minutes),
    lessonGroup: Number(row.lesson_group ?? 1),
    isLocked: Boolean(row.is_locked),
    source: row.source === "manual" ? "manual" : "generated",
    notes: row.notes ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ============================================================================
// The repository
// ============================================================================

export class SupabaseTimetableRepository implements TimetableRepository {
  private readonly configSubject =
    new SubjectBehavior<Map<string, TimetableConfiguration | null>>(new Map());
  private readonly roomsSubject = new SubjectBehavior<Room[]>([]);
  private readonly constraintsSubject =
    new SubjectBehavior<Map<string, TimetableConstraint[]>>(new Map());
  private readonly versionsSubject =
    new SubjectBehavior<Map<string, TimetableVersion[]>>(new Map());
  private readonly entriesSubject =
    new SubjectBehavior<Map<string, TimetableScheduleEntry[]>>(new Map());
  private readonly published = new Map<string, SubjectBehavior<TimetableScheduleEntry[]>>();
  private readonly publishedRequests = new Map<string, number>();

  constructor(private readonly client: SupabaseClient, eager = true) {
    if (eager) void this.refreshRooms();
  }

  // ── Refresh helpers ─────────────────────────────────────────────────────

  private async refreshConfiguration(academicYearId: string): Promise<void> {
    const { data } = await this.client
      .from("timetable_configurations")
      .select("*")
      .eq("academic_year_id", academicYearId)
      .eq("is_active", true)
      .maybeSingle();
    const map = new Map(this.configSubject.get());
    map.set(academicYearId, data ? mapConfigurationRow(data) : null);
    this.configSubject.set(map);
  }

  async refreshRooms(): Promise<void> {
    const { data } = await this.client
      .from("rooms")
      .select("*")
      .order("code");
    this.roomsSubject.set((data ?? []).map(mapRoomRow));
  }

  private async refreshConstraints(academicYearId: string): Promise<void> {
    const { data } = await this.client
      .from("timetable_constraints")
      .select("*")
      .eq("academic_year_id", academicYearId)
      .order("created_at");
    const map = new Map(this.constraintsSubject.get());
    map.set(academicYearId, (data ?? []).map(mapConstraintRow));
    this.constraintsSubject.set(map);
  }

  private async refreshVersions(academicYearId: string): Promise<void> {
    const { data } = await this.client
      .from("timetable_versions")
      .select("*")
      .eq("academic_year_id", academicYearId)
      .order("version_number", { ascending: false });
    const map = new Map(this.versionsSubject.get());
    map.set(academicYearId, (data ?? []).map(mapVersionRow));
    this.versionsSubject.set(map);
    if (this.published.has(academicYearId)) await this.refreshPublished(academicYearId);
  }

  // Truncated versions can hide collisions or lose locked and carried lessons.
  private async readEntries(versionId: string): Promise<Result<TimetableScheduleEntry[]>> {
    try {
      const rows = await paginateKeyset<{ id: string }>(async after => {
        let query = this.client.from("timetable_entries").select("*")
          .eq("version_id", versionId).order("id").limit(1000);
        if (after) query = query.gt("id", after);
        const { data, error } = await query;
        return { data, error };
      });
      return Ok(rows.map(mapEntryRow).sort((a,b) => a.periodIndex - b.periodIndex));
    } catch {
      return Err(Errors.validation("Lecture de l’emploi du temps incomplète. Réessayez."));
    }
  }

  private async refreshEntries(versionIds: string[]): Promise<void> {
    for (const versionId of versionIds) {
      const read = await this.readEntries(versionId);
      if (read.ok) this.entriesSubject.set(new Map(this.entriesSubject.get()).set(versionId, read.value));
    }
  }

  private async audit(
    action: string,
    entityType: string,
    entityId: string | null,
    actor: ActorContext,
    after: Record<string, unknown> | null,
    note: string,
  ): Promise<void> {
    const tenantId = getTenantId();
    if (!tenantId) return;
    await this.client.rpc("write_audit_log", {
      p_tenant_id: tenantId,
      p_action: action,
      p_entity_type: entityType,
      p_entity_id: isUuid(entityId ?? "") ? entityId : null,
      p_actor_id: isUuid(actor.actorId) ? actor.actorId : null,
      p_actor_name: actor.actorName,
      p_after_json: after,
      p_note: note,
    });
  }

  // ========================================================================
  // Configuration
  // ========================================================================

  observeConfiguration(
    academicYearId: string,
  ): Observable<TimetableConfiguration | null> {
    const sub = new SubjectBehavior<TimetableConfiguration | null>(
      this.configSubject.get().get(academicYearId) ?? null,
    );
    this.configSubject.subscribe((map) => {
      sub.set(map.get(academicYearId) ?? null);
    });
    void this.refreshConfiguration(academicYearId);
    return sub;
  }

  async saveConfiguration(
    input: SaveTimetableConfigurationInput,
    actor: ActorContext,
  ): Promise<Result<TimetableConfiguration>> {
    const tenantId = getTenantId();
    if (!tenantId) {
      return Err(Errors.validation("saveConfiguration: no active tenant context"));
    }
    if (input.periods.length === 0) {
      return Err(Errors.validation("La configuration doit définir au moins une période."));
    }
    const periods = [...input.periods]
      .sort((a, b) => a.index - b.index)
      .map((p) => ({
        index: p.index,
        label: p.label,
        startMinutes: p.startMinutes,
        endMinutes: p.endMinutes,
      }));
    const breaks = input.breaks.map((b) => ({
      afterPeriodIndex: b.afterPeriodIndex,
      label: b.label,
      startMinutes: b.startMinutes,
      endMinutes: b.endMinutes,
    }));

    const { data: existing } = await this.client
      .from("timetable_configurations")
      .select("id")
      .eq("academic_year_id", input.academicYearId)
      .eq("is_active", true)
      .maybeSingle();

    const payload = {
      label: input.label,
      school_days: [...input.schoolDays],
      periods,
      breaks,
      default_lesson_minutes: input.defaultLessonMinutes,
      max_periods_per_day: input.maxPeriodsPerDay,
      is_active: input.isActive ?? true,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = existing
      ? await this.client
          .from("timetable_configurations")
          .update(payload)
          .eq("id", existing.id)
          .select()
          .single()
      : await this.client
          .from("timetable_configurations")
          .insert({
            tenant_id: tenantId,
            academic_year_id: input.academicYearId,
            ...payload,
          })
          .select()
          .single();

    if (error) return Err(supabaseErrorToAppError(error));
    await this.refreshConfiguration(input.academicYearId);
    const saved = mapConfigurationRow(data);
    await this.audit(
      "timetable.configuration_save",
      "timetable_configuration",
      saved.id,
      actor,
      { label: saved.label, schoolDays: saved.schoolDays.length },
      `Configuration d'emploi du temps enregistrée (${saved.label}).`,
    );
    return Ok(saved);
  }

  // ========================================================================
  // Rooms
  // ========================================================================

  observeRooms(): Observable<Room[]> {
    void this.refreshRooms();
    return this.roomsSubject;
  }

  async createRoom(input: CreateRoomInput, actor: ActorContext): Promise<Result<Room>> {
    const tenantId = getTenantId();
    if (!tenantId) return Err(Errors.validation("createRoom: no active tenant context"));
    const { data, error } = await this.client
      .from("rooms")
      .insert({
        tenant_id: tenantId,
        code: input.code,
        name: input.name,
        room_type: input.roomType,
        capacity: input.capacity ?? null,
        building: input.building ?? null,
        floor_label: input.floorLabel ?? null,
        notes: input.notes ?? null,
      })
      .select()
      .single();
    if (error) return Err(supabaseErrorToAppError(error));
    await this.refreshRooms();
    const room = mapRoomRow(data);
    await this.audit(
      "timetable.room_create",
      "room",
      room.id,
      actor,
      { code: room.code, roomType: room.roomType },
      `Salle créée : ${room.code} — ${room.name}.`,
    );
    return Ok(room);
  }

  async updateRoom(
    id: string,
    input: UpdateRoomInput,
    actor: ActorContext,
  ): Promise<Result<Room>> {
    const { data, error } = await this.client
      .from("rooms")
      .update({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.roomType !== undefined ? { room_type: input.roomType } : {}),
        ...(input.capacity !== undefined ? { capacity: input.capacity } : {}),
        ...(input.building !== undefined ? { building: input.building } : {}),
        ...(input.floorLabel !== undefined ? { floor_label: input.floorLabel } : {}),
        ...(input.isActive !== undefined ? { is_active: input.isActive } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select()
      .single();
    if (error) return Err(supabaseErrorToAppError(error));
    await this.refreshRooms();
    const room = mapRoomRow(data);
    await this.audit(
      "timetable.room_update",
      "room",
      room.id,
      actor,
      { code: room.code },
      `Salle modifiée : ${room.code}.`,
    );
    return Ok(room);
  }

  async deleteRoom(id: string, actor: ActorContext): Promise<Result<void>> {
    const { error } = await this.client.from("rooms").delete().eq("id", id);
    if (error) return Err(supabaseErrorToAppError(error));
    await this.refreshRooms();
    await this.audit("timetable.room_delete", "room", id, actor, null, "Salle supprimée.");
    return Ok(undefined);
  }

  // ========================================================================
  // Constraints
  // ========================================================================

  observeConstraints(
    academicYearId: string,
  ): Observable<TimetableConstraint[]> {
    const sub = new SubjectBehavior<TimetableConstraint[]>(
      this.constraintsSubject.get().get(academicYearId) ?? [],
    );
    this.constraintsSubject.subscribe((map) => {
      sub.set(map.get(academicYearId) ?? []);
    });
    void this.refreshConstraints(academicYearId);
    return sub;
  }

  async createClassClosures(
    academicYearId: string,
    rows: readonly { classId: string; day: string; periodIndex?: number }[],
    actor: ActorContext,
  ): Promise<Result<void>> {
    const tenant = getTenantId();
    if (!tenant) return Err(Errors.validation("Aucun établissement actif."));
    if (!rows.length) return Ok(undefined);
    // One statement: a rejected row must never leave a half-closed grade.
    const { data, error } = await this.client.from("timetable_constraints")
      .insert(rows.map(({ classId, day, periodIndex }) => ({
        tenant_id: tenant, academic_year_id: academicYearId, scope: "class",
        entity_id: classId, severity: "hard",
        kind: periodIndex == null ? "free_day" : "unavailable_period",
        params: periodIndex == null ? { day } : { day, periodIndex },
      }))).select("id");
    if (error) return Err(supabaseErrorToAppError(error));
    await this.refreshConstraints(academicYearId);
    if (data?.length) await this.audit("timetable.constraint_create", "timetable_constraint",
      data[0].id, actor, { ids: data.map(row => row.id), academicYearId },
      "Création groupée d’indisponibilités de classes.");
    return Ok(undefined);
  }

  async createConstraint(
    input: CreateTimetableConstraintInput,
    actor: ActorContext,
  ): Promise<Result<TimetableConstraint>> {
    const tenantId = getTenantId();
    if (!tenantId) return Err(Errors.validation("createConstraint: no active tenant context"));
    const { data, error } = await this.client
      .from("timetable_constraints")
      .insert({
        tenant_id: tenantId,
        academic_year_id: input.academicYearId,
        scope: input.scope,
        entity_id: input.entityId ?? null,
        kind: input.kind,
        severity: input.severity ?? "hard",
        params: input.params ?? {},
      })
      .select()
      .single();
    if (error) return Err(supabaseErrorToAppError(error));
    await this.refreshConstraints(input.academicYearId);
    const constraint = mapConstraintRow(data);
    await this.audit(
      "timetable.constraint_create",
      "timetable_constraint",
      constraint.id,
      actor,
      { kind: constraint.kind, scope: constraint.scope },
      `Contrainte ${constraint.kind} (${constraint.severity}) créée.`,
    );
    return Ok(constraint);
  }

  async updateConstraint(
    id: string,
    input: UpdateTimetableConstraintInput,
    actor: ActorContext,
  ): Promise<Result<TimetableConstraint>> {
    const { data, error } = await this.client
      .from("timetable_constraints")
      .update({
        ...(input.severity !== undefined ? { severity: input.severity } : {}),
        ...(input.params !== undefined ? { params: input.params } : {}),
        ...(input.isActive !== undefined ? { is_active: input.isActive } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select()
      .single();
    if (error) return Err(supabaseErrorToAppError(error));
    await this.refreshConstraints(mapConstraintRow(data).academicYearId);
    const constraint = mapConstraintRow(data);
    await this.audit(
      "timetable.constraint_update",
      "timetable_constraint",
      constraint.id,
      actor,
      { kind: constraint.kind },
      `Contrainte ${constraint.kind} modifiée.`,
    );
    return Ok(constraint);
  }

  async deleteConstraint(id: string, actor: ActorContext): Promise<Result<void>> {
    const { error } = await this.client
      .from("timetable_constraints")
      .delete()
      .eq("id", id);
    if (error) return Err(supabaseErrorToAppError(error));
    await this.audit(
      "timetable.constraint_delete",
      "timetable_constraint",
      id,
      actor,
      null,
      "Contrainte supprimée.",
    );
    return Ok(undefined);
  }

  // ========================================================================
  // Versions + entries
  // ========================================================================

  observeVersions(academicYearId: string): Observable<TimetableVersion[]> {
    const sub = new SubjectBehavior<TimetableVersion[]>(
      this.versionsSubject.get().get(academicYearId) ?? [],
    );
    this.versionsSubject.subscribe((map) => {
      sub.set(map.get(academicYearId) ?? []);
    });
    void this.refreshVersions(academicYearId);
    return sub;
  }

  observeEntries(versionId: string): Observable<TimetableScheduleEntry[]> {
    const sub = new SubjectBehavior<TimetableScheduleEntry[]>(
      this.entriesSubject.get().get(versionId) ?? [],
    );
    this.entriesSubject.subscribe((map) => {
      sub.set(map.get(versionId) ?? []);
    });
    void this.refreshEntries([versionId]);
    return sub;
  }

  async readPublishedEntries(academicYearId: string): Promise<Result<TimetableScheduleEntry[]>> {
    if (!academicYearId) return Ok([]);
    try {
      const { data, error } = await this.client.from("timetable_versions").select("id")
        .eq("academic_year_id", academicYearId).eq("status", "published").maybeSingle();
      if (error) return Err(supabaseErrorToAppError(error));
      return data ? this.readEntries(data.id) : Ok([]);
    } catch {
      return Err(Errors.validation("Impossible de lire la version publiée."));
    }
  }

  private async refreshPublished(year: string): Promise<void> {
    const request = (this.publishedRequests.get(year) ?? 0) + 1;
    this.publishedRequests.set(year, request);
    const result = await this.readPublishedEntries(year);
    if (result.ok && this.publishedRequests.get(year) === request) this.published.get(year)?.set(result.value);
  }

  observePublishedEntries(academicYearId: string): Observable<TimetableScheduleEntry[]> {
    let stream = this.published.get(academicYearId);
    if (!stream) {
      stream = new SubjectBehavior<TimetableScheduleEntry[]>([]);
      this.published.set(academicYearId, stream);
    }
    void this.refreshPublished(academicYearId);
    return stream;
  }

  // ========================================================================
  // Problem assembly (the canonical academic tables → TimetableProblem)
  // ========================================================================

  private async loadProblem(
    academicYearId: string,
  ): Promise<Result<TimetableProblem>> {
    const tenantId = getTenantId();
    if (!tenantId) {
      return Err(Errors.validation("loadProblem: no active tenant context"));
    }

    // A failed read is an operational failure, never evidence of missing resources.
    // Keyset pagination keeps large rosters/curricula complete (PostgREST caps pages at 1000).
    type InputRow = Record<string, any> & { id: string };
    const readAll = (table: string, columns = "*", filters: {
      eq?: readonly (readonly [string, string | boolean])[];
      in?: readonly [string, readonly string[]];
      isNull?: string;
    } = {}) => paginateKeyset<InputRow>(async after => {
      let q = this.client.from(table).select(columns).order("id").limit(1000);
      for (const [column, value] of filters.eq ?? []) q = q.eq(column, value);
      if (filters.in) q = q.in(filters.in[0], [...filters.in[1]]);
      if (filters.isNull) q = q.is(filters.isNull, null);
      if (after) q = q.gt("id", after);
      const result = await q;
      return { data: result.data as InputRow[] | null, error: result.error };
    });
    try {
      const { data: cfgRow, error: cfgError } = await this.client.from("timetable_configurations")
        .select("*").eq("academic_year_id", academicYearId).eq("is_active", true).maybeSingle();
      if (cfgError) throw cfgError;
      if (!cfgRow) {
        const message = "Aucune configuration d'emploi du temps active pour cette année scolaire — configurez jours et périodes d'abord.";
        return Err(Errors.validation(message, message));
      }
      const [classRows, roomRows, constraintRows, csRows] = await Promise.all([
        readAll("classes", "id, code, name, capacity", { eq: [["academic_year_id", academicYearId], ["is_active", true]] }),
        readAll("rooms", "*", { eq: [["is_active", true]] }),
        readAll("timetable_constraints", "*", { eq: [["academic_year_id", academicYearId], ["is_active", true]] }),
        // No personnel embed: names come from the existing personnel source (SCHED-103).
        readAll("class_subjects", "id, class_id, subject_id, teacher_id, weekly_hours, consecutive_periods, required_room_type, subjects(code, name_fr), classes!inner(academic_year_id, is_active)", {
          eq: [["classes.academic_year_id", academicYearId], ["classes.is_active", true], ["is_active", true]],
        }),
      ]);
      const classIds = classRows.map(c => c.id);
      const teacherIds = [...new Set(csRows.map(r => r.teacher_id).filter((id): id is string => typeof id === "string" && id.length > 0))];
      const [studentRows, personRows] = await Promise.all([
        classIds.length ? readAll("students", "id, class_id", { in: ["class_id", classIds], isNull: "deleted_at" }) : Promise.resolve([]),
        teacherIds.length ? readAll("personnel", "id, first_name, last_name", { in: ["id", teacherIds], eq: [["is_active", true], ["staff_category", "teaching"]], isNull: "deleted_at" }) : Promise.resolve([]),
      ]);
      const enrolled = new Map<string, number>();
      for (const row of studentRows) if (row.class_id) enrolled.set(row.class_id, (enrolled.get(row.class_id) ?? 0) + 1);
      return Ok({
        configuration: mapConfigurationRow(cfgRow),
        rooms: roomRows.map(mapRoomRow), constraints: constraintRows.map(mapConstraintRow),
        ...timetableAcademicInputs({
          classes: classRows.map(c => ({ id: c.id, code: c.code, name: c.name ?? c.code, capacity: c.capacity == null ? null : Number(c.capacity), enrolledCount: enrolled.get(c.id) ?? 0 })),
          assignments: csRows.map(r => ({ classId: r.class_id, subjectId: r.subject_id, teacherId: r.teacher_id ?? null, weeklyHours: Number(r.weekly_hours), consecutivePeriods: Number(r.consecutive_periods ?? 1), requiredRoomType: r.required_room_type ?? null })),
          subjects: csRows.map(r => ({ id: r.subject_id, name: r.subjects?.name_fr ?? r.subjects?.code ?? "Matière non renseignée" })),
          teachers: personRows.map(p => ({ id: p.id, name: `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() })),
        }),
      });
    } catch (err) {
      const issue = err as { code?: string; message?: string };
      return Err({ ...supabaseErrorToAppError({ ...issue, message: issue?.message ?? "Timetable input read failed" }),
        userMessage: "Le chargement des données de l'emploi du temps a échoué. Réessayez avant de modifier les affectations ou les contraintes." });
    }
  }

  // ========================================================================
  // Generation
  // ========================================================================

  async generateTimetable(
    options: GenerateTimetableOptions,
    actor: ActorContext,
  ): Promise<Result<TimetableVersion>> {
    const tenantId = getTenantId();
    if (!tenantId) {
      return Err(Errors.validation("generateTimetable: no active tenant context"));
    }
    // T-409: REAL progress from the actual run — loading → solver → saving.
    // The terminal 100% is emitted ONLY after the version + entries are
    // persisted (complete()); failure paths never emit it.
    const forwarder = options.onProgress
      ? createGenerationProgressForwarder(options.onProgress)
      : null;
    options.onProgress?.({
      stage: "loading",
      processed: 0,
      total: 0,
      message: "Chargement des données…",
    });
    const problemResult = await this.loadProblem(options.academicYearId);
    if (!problemResult.ok) return problemResult;
    const baseProblem = problemResult.value;

    const solver = getTimetableSolver(options.solverId ?? GREEDY_SOLVER_ID);
    if (!solver) {
      return Err(
        Errors.notFound("TimetableSolver", options.solverId ?? GREEDY_SOLVER_ID),
      );
    }

    // ── T-441 — SINGLE-CLASS / PARTIAL regeneration scoping. ──────────────
    // classIds selects the classes to (re)generate; every OTHER class's
    // entries are carried from the reference version (fromVersionId if
    // given, else the published version) and pre-occupy the busy grids so
    // the regenerated classes can never conflict with them.
    const selectedClassIds =
      options.classIds && options.classIds.length > 0
        ? [...new Set(options.classIds)]
        : null;
    let referenceVersionId: string | null = null;
    const carried: TimetableSlotAssignment[] = [];
    /** Original row flags of carried entries (is_locked / source), keyed by
     *  the entry's identity — preserved on re-insertion. */
    const carriedFlags = new Map<
      string,
      { isLocked: boolean; source: "manual" | "generated" }
    >();

    if (selectedClassIds) {
      const unknown = selectedClassIds.filter(
        (id) => !baseProblem.classes.some((c) => c.id === id),
      );
      if (unknown.length > 0) {
        return Err(
          Errors.validation(
            `Classes inconnues pour cette année scolaire : ${unknown.join(", ")}.`,
          ),
        );
      }
      // Resolve the reference version: fromVersionId, else the published.
      if (options.fromVersionId) {
        referenceVersionId = options.fromVersionId;
      } else {
        const { data: publishedRow, error: publishedError } = await this.client
          .from("timetable_versions")
          .select("id")
          .eq("academic_year_id", options.academicYearId)
          .eq("status", "published")
          .maybeSingle();
        if (publishedError) return Err(supabaseErrorToAppError(publishedError));
        referenceVersionId = publishedRow?.id ?? null;
      }
    }

    // One snapshot for pins, preferences and carried classes.
    const locked: TimetableSlotAssignment[] = [];
    const preferred: TimetableSlotAssignment[] = [];
    const lockSourceId = referenceVersionId ?? options.fromVersionId ?? null;
    if (lockSourceId) {
      const read = await this.readEntries(lockSourceId);
      if (!read.ok) return read;
      const selected = selectedClassIds ? new Set(selectedClassIds) : null;
      for (const entry of read.value) {
        if (entry.academicYearId !== options.academicYearId) {
          return Err(Errors.validation("La version de référence appartient à une autre année scolaire."));
        }
        const slot = slotAssignmentFromEntry(entry);
        preferred.push(slot);
        if (selected && !selected.has(slot.classId)) {
          carried.push(slot);
          const key = `${slot.classId}|${slot.subjectId}|${slot.day}|${slot.periodIndex}`;
          carriedFlags.set(key, { isLocked: entry.isLocked, source: entry.source });
        } else if (entry.isLocked) locked.push(slot);
      }
    }

    const problem: TimetableProblem = {
      ...baseProblem,
      lockedEntries: locked,
      preferredEntries: preferred,
      ...(selectedClassIds
        ? { carriedEntries: carried, regenerateClassIds: selectedClassIds }
        : {}),
    };

    // ── T-441 GATE 1 — FEASIBILITY PRE-ANALYSIS (fail-closed, explicit). ─
    // SCHED-115: the analysis runs on the ASSEMBLED problem — the same
    // scoped, pinned problem the solver below consumes (locked pins and
    // carried entries included, `regenerateClassIds` honored). Impossible
    // constraints are reported with PRECISE reasons (class / subject /
    // teacher / room / day / period / constraint / pin) BEFORE any version
    // is created — never a fake or silently-relaxed timetable.
    const feasibility = analyzeTimetableFeasibility(problem);
    if (feasibility.length > 0) {
      return Err(Errors.validation(feasibilityErrorMessage(feasibility)));
    }

    // T-409: prefer the yielding drain so the renderer can repaint real
    // progress; adapters without solveAsync fall back to the sync solve.
    const solveOptions = forwarder?.solverOptions;
    const solution = solver.solveAsync
      ? await solver.solveAsync(problem, solveOptions)
      : solver.solve(problem, solveOptions);

    // ── T-441 GATE 2 — FAIL-CLOSED PERSISTENCE. ───────────────────────────
    // The owner contract: the generated timetable must NEVER contain
    // conflicts, overlaps, unmet weekly hours, rest-day lessons or any
    // invalid placement. If the solver could not produce a COMPLETE,
    // conflict-free schedule, generation FAILS with the precise report —
    // no draft version is persisted (never a partial/invalid timetable).
    if (solution.unplaced.length > 0 || solution.statistics.hardViolationCount > 0) {
      const lines: string[] = [];
      for (const u of solution.unplaced) {
        lines.push(
          `${lines.length + 1}. ${u.requirement.subjectName} — ${u.requirement.className} : ${u.reason}`,
        );
      }
      for (const v of solution.violations.filter((v) => v.severity === "hard")) {
        lines.push(`${lines.length + 1}. [Conflit] ${v.message}`);
      }
      return Err(
        Errors.validation(
          [
            // SCHED-115: Gate 1 proved nothing impossible to reach this
            // branch — the header must distinguish the solver's BOUNDED
            // deterministic-search exhaustion from Gate 1's proven
            // mathematical impossibility, and tell the clerk the honest
            // next step.
            "Génération incomplète — aucune impossibilité mathématique n'a été détectée par l'analyse préalable, mais le solveur n'a pas réussi à produire un emploi du temps complet et sans conflit (limite de la recherche déterministe, pas une preuve d'impossibilité). Essayez un périmètre plus réduit (une seule classe) ou allégez volumes horaires et indisponibilités :",
            ...lines,
          ].join("\n"),
        ),
      );
    }

    // Version number: max + 1 for the year.
    const { data: maxRow } = await this.client
      .from("timetable_versions")
      .select("version_number")
      .eq("academic_year_id", options.academicYearId)
      .order("version_number", { ascending: false })
      .limit(1);
    const versionNumber = (maxRow && maxRow.length > 0 ? Number(maxRow[0].version_number) : 0) + 1;

    forwarder?.beginSaving();

    const now = new Date().toISOString();
    const { data: versionRow, error: versionError } = await this.client
      .from("timetable_versions")
      .insert({
        tenant_id: tenantId,
        academic_year_id: options.academicYearId,
        version_number: versionNumber,
        status: "draft",
        label: options.label ?? `Essai ${versionNumber}`,
        solver_id: solver.id,
        solver_build: solver.build,
        generation_params: {
          fromVersionId: options.fromVersionId ?? null,
          referenceVersionId,
          classIds: selectedClassIds ?? null,
          carriedEntries: carried.length,
          lockedEntries: locked.length,
          feasibilityChecked: true,
        },
        statistics: {
          ...solution.statistics,
          violations: solution.violations.map((v) => ({
            severity: v.severity,
            kind: v.kind,
            message: v.message,
          })),
        },
        hard_violation_count: solution.statistics.hardViolationCount,
        soft_violation_count: solution.statistics.softViolationCount,
        unplaced_count: solution.statistics.unplacedCount,
        created_by: isUuid(actor.actorId) ? actor.actorId : null,
        created_by_name: actor.actorName,
        created_at: now,
        updated_at: now,
      })
      .select()
      .single();
    if (versionError) return Err(supabaseErrorToAppError(versionError));
    const version = mapVersionRow(versionRow);

    // Entries (batched insert).
    const periodByIndex = new Map(
      problem.configuration.periods.map((p) => [p.index, p]),
    );
    const rows = solution.entries.map((slot) => {
      const period = periodByIndex.get(slot.periodIndex);
      const isLockedPin = locked.some(
        (l) =>
          l.classId === slot.classId &&
          l.subjectId === slot.subjectId &&
          l.day === slot.day &&
          l.periodIndex === slot.periodIndex,
      );
      const carriedKey = `${slot.classId}|${slot.subjectId}|${slot.day}|${slot.periodIndex}`;
      const carriedFlag = carriedFlags.get(carriedKey);
      return {
        tenant_id: tenantId,
        academic_year_id: options.academicYearId,
        version_id: version.id,
        class_id: slot.classId,
        subject_id: slot.subjectId,
        teacher_id: slot.teacherId,
        room_id: slot.roomId,
        day: slot.day,
        period_index: slot.periodIndex,
        start_minutes: period?.startMinutes ?? 0,
        end_minutes: period?.endMinutes ?? 0,
        lesson_group: slot.lessonGroup,
        is_locked: carriedFlag ? carriedFlag.isLocked : isLockedPin,
        source: carriedFlag
          ? carriedFlag.source
          : isLockedPin
            ? "manual"
            : "generated",
      };
    });
    // Insert in chunks (PostgREST payload limits).
    const CHUNK = 200;
    for (let i = 0; i < rows.length; i += CHUNK) {
      const { error: entryError } = await this.client
        .from("timetable_entries")
        .insert(rows.slice(i, i + CHUNK));
      if (entryError) return Err(supabaseErrorToAppError(entryError));
    }

    // ── T-441 GATE 3 — INDEPENDENT POST-PERSIST VALIDATION. ──────────────
    // Never trust the generator's in-memory output: RELOAD the persisted
    // rows and re-run the canonical validator + coverage check against
    // them. Any discrepancy (row loss, corrupt day/period, conflict,
    // unmet hours) rolls the version BACK and fails the generation.
    const persistedCheck = await this.validatePersistedEntries(
      problem,
      version.id,
      solution.entries.length,
    );
    if (!persistedCheck.ok) {
      await this.rollbackDraftVersion(version.id);
      return Err(persistedCheck.error);
    }

    await this.refreshVersions(options.academicYearId);
    await this.refreshEntries([version.id]);
    // T-409: the terminal 100% — only NOW, with the trial actually persisted
    // AND independently re-validated from the database rows.
    forwarder?.complete(
      versionNumber,
      solution.statistics.placedPeriods,
      solution.statistics.requiredPeriods,
    );
    await this.audit(
      "timetable.version_generate",
      "timetable_version",
      version.id,
      actor,
      {
        versionNumber,
        solverId: solver.id,
        classIds: selectedClassIds ?? null,
        carriedEntries: carried.length,
        placed: solution.statistics.placedPeriods,
        unplaced: solution.statistics.unplacedCount,
        hardViolations: solution.statistics.hardViolationCount,
        persistedRevalidated: true,
      },
      `Génération d'emploi du temps (essai ${versionNumber}, solveur ${solver.id}${selectedClassIds ? ` — ${selectedClassIds.length} classe(s)` : " — école entière"}) : ${solution.statistics.placedPeriods} périodes placées, 0 non placées, validation indépendante OK.`,
    );
    return Ok(version);
  }

  // ========================================================================
  // T-441 — the independent post-persist validation + rollback
  // ========================================================================

  /**
   * Re-load the PERSISTED entries of a freshly generated draft version and
   * validate them INDEPENDENTLY of the solver's in-memory solution, through
   * the canonical validatePersistedSolution layer (T-441 Gate 3): row count,
   * duplicates, hard violations (teacher/class/room clashes, free days,
   * unavailability, room fit, grid bounds) and weekly-hours coverage.
   */
  private async validatePersistedEntries(
    problem: TimetableProblem,
    versionId: string,
    expectedCount: number,
  ): Promise<Result<true>> {
    const read = await this.readEntries(versionId);
    if (!read.ok) return read;
    const slots = read.value.map(slotAssignmentFromEntry);
    const errors = validatePersistedSolution(problem, slots, expectedCount);
    if (errors.length > 0) {
      return Err(Errors.validation(persistedValidationError(errors)));
    }
    return Ok(true);
  }

  /** Delete a freshly created DRAFT version + its entries (Gate 3 rollback). */
  private async rollbackDraftVersion(versionId: string): Promise<void> {
    await this.client.from("timetable_entries").delete().eq("version_id", versionId);
    await this.client.from("timetable_versions").delete().eq("id", versionId);
  }

  // ========================================================================
  // Workflow
  // ========================================================================

  private async transition(
    versionId: string,
    to: TimetableVersionStatus,
    actor: ActorContext,
    note?: string | null,
    action: string = "timetable.version_transition",
  ): Promise<Result<TimetableVersion>> {
    const { data: row, error } = await this.client
      .from("timetable_versions")
      .select("*")
      .eq("id", versionId)
      .maybeSingle();
    if (error) return Err(supabaseErrorToAppError(error));
    if (!row) return Err(Errors.notFound("TimetableVersion", versionId));
    const current = mapVersionRow(row);
    const guard = assertTransitionAllowed(current.status, to);
    if (guard) return Err(Errors.validation(guard));

    const now = new Date().toISOString();
    const { data: updated, error: updateError } = await this.client
      .from("timetable_versions")
      .update({
        status: to,
        ...(to === "in_review" || to === "rejected"
          ? {
              reviewed_by: isUuid(actor.actorId) ? actor.actorId : null,
              reviewed_at: now,
              review_note: note ?? null,
            }
          : {}),
        ...(to === "approved"
          ? {
              approved_by: isUuid(actor.actorId) ? actor.actorId : null,
              approved_at: now,
            }
          : {}),
        updated_at: now,
      })
      .eq("id", versionId)
      .select()
      .single();
    if (updateError) return Err(supabaseErrorToAppError(updateError));
    await this.refreshVersions(current.academicYearId);
    const version = mapVersionRow(updated);
    await this.audit(
      action,
      "timetable_version",
      version.id,
      actor,
      { from: current.status, to },
      `Version ${version.versionNumber} : ${current.status} → ${to}.`,
    );
    return Ok(version);
  }

  async submitForReview(
    versionId: string,
    actor: ActorContext,
    note?: string | null,
  ): Promise<Result<TimetableVersion>> {
    return this.transition(versionId, "in_review", actor, note, "timetable.version_submit_review");
  }

  async approveVersion(
    versionId: string,
    actor: ActorContext,
    note?: string | null,
  ): Promise<Result<TimetableVersion>> {
    return this.transition(versionId, "approved", actor, note, "timetable.version_approve");
  }

  async rejectVersion(
    versionId: string,
    actor: ActorContext,
    note?: string | null,
  ): Promise<Result<TimetableVersion>> {
    return this.transition(versionId, "rejected", actor, note, "timetable.version_reject");
  }

  async publishVersion(
    versionId: string,
    actor: ActorContext,
  ): Promise<Result<TimetableVersion>> {
    const snapshot = await this.loadProblemForCopy(versionId);
    if (!snapshot.ok) return snapshot;
    const problem = await this.loadProblem(snapshot.value.source.academicYearId);
    if (!problem.ok) return problem;
    const issues = publicationErrors(problem.value, snapshot.value.entries);
    if (issues.length) return Err(Errors.validation(issues.slice(0,5).join(" ")));
    // The canonical RPC (0109 §7): atomic approved→published + archive.
    const { data, error } = await this.client.rpc("fn_timetable_publish", {
      p_version_id: versionId,
      p_actor_profile_id: isUuid(actor.actorId) ? actor.actorId : null,
      p_actor_name: actor.actorName,
    });
    if (error) return Err(supabaseErrorToAppError(error));
    const res = data as { ok?: boolean; message?: string };
    if (!res || res.ok !== true) {
      return Err(
        Errors.validation(res?.message ?? "La publication a échoué."),
      );
    }
    const { data: row, error: readError } = await this.client
      .from("timetable_versions")
      .select("*")
      .eq("id", versionId)
      .maybeSingle();
    if (readError) return Err(supabaseErrorToAppError(readError));
    if (!row) return Err(Errors.notFound("TimetableVersion", versionId));
    const version = mapVersionRow(row);
    await this.refreshVersions(version.academicYearId);
    return Ok(version);
  }

  async duplicateVersionToDraft(
    versionId: string,
    actor: ActorContext,
    label?: string | null,
  ): Promise<Result<TimetableVersion>> {
    const problemResult = await this.loadProblemForCopy(versionId);
    if (!problemResult.ok) return problemResult;
    const { source, entries } = problemResult.value;

    const tenantId = getTenantId();
    if (!tenantId) return Err(Errors.validation("duplicateVersionToDraft: no active tenant context"));

    const { data: maxRow } = await this.client
      .from("timetable_versions")
      .select("version_number")
      .eq("academic_year_id", source.academicYearId)
      .order("version_number", { ascending: false })
      .limit(1);
    const versionNumber =
      (maxRow && maxRow.length > 0 ? Number(maxRow[0].version_number) : 0) + 1;
    const now = new Date().toISOString();

    const { data: versionRow, error: versionError } = await this.client
      .from("timetable_versions")
      .insert({
        tenant_id: tenantId,
        academic_year_id: source.academicYearId,
        version_number: versionNumber,
        status: "draft",
        label: label ?? `Copie de ${source.label ?? `v${source.versionNumber}`}`,
        solver_id: source.solverId,
        solver_build: source.solverBuild,
        generation_params: { duplicatedFrom: source.id },
        statistics: source.statistics,
        hard_violation_count: source.hardViolationCount,
        soft_violation_count: source.softViolationCount,
        unplaced_count: source.unplacedCount,
        created_by: isUuid(actor.actorId) ? actor.actorId : null,
        created_by_name: actor.actorName,
        created_at: now,
        updated_at: now,
      })
      .select()
      .single();
    if (versionError) return Err(supabaseErrorToAppError(versionError));
    const copy = mapVersionRow(versionRow);

    const rows = entries.map((e) => ({
      tenant_id: tenantId,
      academic_year_id: e.academicYearId,
      version_id: copy.id,
      class_id: e.classId,
      subject_id: e.subjectId,
      teacher_id: e.teacherId,
      room_id: e.roomId,
      day: e.day,
      period_index: e.periodIndex,
      start_minutes: e.startMinutes,
      end_minutes: e.endMinutes,
      lesson_group: e.lessonGroup,
      is_locked: e.isLocked,
      source: e.source,
      notes: e.notes,
    }));
    const CHUNK = 200;
    for (let i = 0; i < rows.length; i += CHUNK) {
      const { error: entryError } = await this.client
        .from("timetable_entries")
        .insert(rows.slice(i, i + CHUNK));
      if (entryError) return Err(supabaseErrorToAppError(entryError));
    }

    await this.refreshVersions(source.academicYearId);
    await this.refreshEntries([copy.id]);
    await this.audit(
      "timetable.version_duplicate",
      "timetable_version",
      copy.id,
      actor,
      { fromVersionId: source.id, entries: rows.length },
      `Version ${source.versionNumber} dupliquée en brouillon ${versionNumber}.`,
    );
    return Ok(copy);
  }

  private async loadProblemForCopy(
    versionId: string,
  ): Promise<Result<{ source: TimetableVersion; entries: TimetableScheduleEntry[] }>> {
    const { data: row, error: readError } = await this.client
      .from("timetable_versions")
      .select("*")
      .eq("id", versionId)
      .maybeSingle();
    if (readError) return Err(supabaseErrorToAppError(readError));
    if (!row) return Err(Errors.notFound("TimetableVersion", versionId));
    const source = mapVersionRow(row);
    const read = await this.readEntries(versionId);
    if (!read.ok) return read;
    return Ok({ source, entries: read.value });
  }

  // ========================================================================
  // Manual adjustment (live validation)
  // ========================================================================

  private async loadProblemForValidation(
    academicYearId: string,
  ): Promise<Result<TimetableProblem>> {
    // The SAME problem assembly as generation — one canonical read model.
    return this.loadProblem(academicYearId);
  }

  async moveEntry(
    entryId: string,
    input: MoveTimetableEntryInput,
    actor: ActorContext,
  ): Promise<Result<TimetableScheduleEntry>> {
    const { data: row, error: entryError } = await this.client
      .from("timetable_entries")
      .select("*")
      .eq("id", entryId)
      .maybeSingle();
    if (entryError) return Err(supabaseErrorToAppError(entryError));
    if (!row) return Err(Errors.notFound("TimetableEntry", entryId));
    const before = mapEntryRow(row);

    const { data: versionRow, error: versionError } = await this.client
      .from("timetable_versions")
      .select("id, academic_year_id, status")
      .eq("id", before.versionId)
      .maybeSingle();
    if (versionError) return Err(supabaseErrorToAppError(versionError));
    if (!versionRow) return Err(Errors.notFound("TimetableVersion", before.versionId));
    if (versionRow.status === "published" || versionRow.status === "archived") {
      return Err(
        Errors.validation(
          "Les versions publiées/archivées sont figées — dupliquez la version en brouillon pour l'ajuster.",
        ),
      );
    }

    const after: TimetableScheduleEntry = {
      ...before,
      ...(input.day !== undefined ? { day: input.day } : {}),
      ...(input.periodIndex !== undefined ? { periodIndex: input.periodIndex } : {}),
      ...(input.roomId !== undefined ? { roomId: input.roomId } : {}),
      ...(input.teacherId !== undefined ? { teacherId: input.teacherId } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
    };

    // LIVE VALIDATION — the canonical engine over the candidate schedule.
    const problemResult = await this.loadProblemForValidation(
      versionRow.academic_year_id,
    );
    if (!problemResult.ok) return problemResult;
    {
      const read = await this.readEntries(before.versionId);
      if (!read.ok) return read;
      if (!read.value.some(r => r.id === entryId)) return Err(Errors.notFound("TimetableEntry", entryId));
      const candidate = read.value.filter(r => r.id !== entryId).map(slotAssignmentFromEntry);
      const hard = blockingMoveViolations(
        problemResult.value, candidate, slotAssignmentFromEntry(before),
        slotAssignmentFromEntry(after), versionRow.status === "draft",
      );
      if (hard.length > 0) {
        return Err(Errors.validation(hard.map((v) => v.message).join(" ")));
      }
    }

    const period = problemResult.value.configuration.periods.find(
      (p) => p.index === after.periodIndex,
    );

    const { data: updated, error } = await this.client
      .from("timetable_entries")
      .update({
        day: after.day,
        period_index: after.periodIndex,
        ...(period ? { start_minutes: period.startMinutes, end_minutes: period.endMinutes } : {}),
        room_id: after.roomId,
        teacher_id: after.teacherId,
        notes: after.notes,
        is_locked: true,
        source: "manual",
        updated_at: new Date().toISOString(),
      })
      .eq("id", entryId)
      .select()
      .single();
    if (error) return Err(supabaseErrorToAppError(error));
    const entry = mapEntryRow(updated);
    await this.refreshEntries([before.versionId]);
    await this.audit(
      "timetable.entry_move",
      "timetable_entry",
      entry.id,
      actor,
      { from: `${before.day}#p${before.periodIndex}`, to: `${after.day}#p${after.periodIndex}` },
      `Cours déplacé (${before.day} p${before.periodIndex} → ${after.day} p${after.periodIndex}).`,
    );
    return Ok(entry);
  }

  async createEntry(
    versionId: string,
    input: {
      classId: string;
      subjectId: string;
      teacherId?: string | null;
      roomId?: string | null;
      day: TimetableDay;
      periodIndex: number;
      notes?: string | null;
    },
    actor: ActorContext,
  ): Promise<Result<TimetableScheduleEntry>> {
    const tenantId = getTenantId();
    if (!tenantId) return Err(Errors.validation("createEntry: no active tenant context"));
    const { data: versionRow } = await this.client
      .from("timetable_versions")
      .select("id, academic_year_id, status")
      .eq("id", versionId)
      .maybeSingle();
    if (!versionRow) return Err(Errors.notFound("TimetableVersion", versionId));
    if (versionRow.status === "published" || versionRow.status === "archived") {
      return Err(
        Errors.validation(
          "Les versions publiées/archivées sont figées — dupliquez la version en brouillon pour l'ajuster.",
        ),
      );
    }

    const problemResult = await this.loadProblemForValidation(
      versionRow.academic_year_id,
    );
    if (!problemResult.ok) return problemResult;
    const period = problemResult.value.configuration.periods.find(p => p.index === input.periodIndex);
    {
      const read = await this.readEntries(versionId);
      if (!read.ok) return read;
      const candidate = read.value.map(slotAssignmentFromEntry);
      candidate.push({
        classId: input.classId,
        subjectId: input.subjectId,
        teacherId: input.teacherId ?? null,
        roomId: input.roomId ?? null,
        day: input.day,
        periodIndex: input.periodIndex,
        lessonGroup: 0,
      });
      const hard = validateTimetable(problemResult.value, candidate).filter(
        (v) => v.severity === "hard",
      );
      if (hard.length > 0) {
        return Err(Errors.validation(hard.map((v) => v.message).join(" ")));
      }
    }

    const now = new Date().toISOString();
    const { data, error } = await this.client
      .from("timetable_entries")
      .insert({
        tenant_id: tenantId,
        academic_year_id: versionRow.academic_year_id,
        version_id: versionId,
        class_id: input.classId,
        subject_id: input.subjectId,
        teacher_id: input.teacherId ?? null,
        room_id: input.roomId ?? null,
        day: input.day,
        period_index: input.periodIndex,
        start_minutes: period?.startMinutes ?? 0,
        end_minutes: period?.endMinutes ?? 0,
        lesson_group: 0,
        is_locked: true,
        source: "manual",
        notes: input.notes ?? null,
        created_at: now,
        updated_at: now,
      })
      .select()
      .single();
    if (error) return Err(supabaseErrorToAppError(error));
    const entry = mapEntryRow(data);
    await this.refreshEntries([versionId]);
    await this.audit(
      "timetable.entry_create",
      "timetable_entry",
      entry.id,
      actor,
      { day: entry.day, periodIndex: entry.periodIndex },
      `Cours ajouté manuellement (${entry.day} p${entry.periodIndex}).`,
    );
    return Ok(entry);
  }

  async setEntryLocked(
    entryId: string,
    locked: boolean,
    actor: ActorContext,
  ): Promise<Result<TimetableScheduleEntry>> {
    const { data, error } = await this.client
      .from("timetable_entries")
      .update({ is_locked: locked, updated_at: new Date().toISOString() })
      .eq("id", entryId)
      .select()
      .single();
    if (error) return Err(supabaseErrorToAppError(error));
    const entry = mapEntryRow(data);
    await this.refreshEntries([entry.versionId]);
    await this.audit(
      "timetable.entry_lock",
      "timetable_entry",
      entry.id,
      actor,
      { locked },
      locked ? "Cours épinglé (conservé à la régénération)." : "Épingle retirée.",
    );
    return Ok(entry);
  }

  async deleteEntry(entryId: string, actor: ActorContext): Promise<Result<void>> {
    const { data: row } = await this.client
      .from("timetable_entries")
      .select("id, version_id")
      .eq("id", entryId)
      .maybeSingle();
    if (!row) return Err(Errors.notFound("TimetableEntry", entryId));
    const { data: versionRow } = await this.client
      .from("timetable_versions")
      .select("status")
      .eq("id", row.version_id)
      .maybeSingle();
    if (versionRow && (versionRow.status === "published" || versionRow.status === "archived")) {
      return Err(
        Errors.validation(
          "Les versions publiées/archivées sont figées — dupliquez la version en brouillon pour l'ajuster.",
        ),
      );
    }
    const { error } = await this.client
      .from("timetable_entries")
      .delete()
      .eq("id", entryId);
    if (error) return Err(supabaseErrorToAppError(error));
    await this.refreshEntries([row.version_id]);
    await this.audit(
      "timetable.entry_delete",
      "timetable_entry",
      entryId,
      actor,
      null,
      "Cours supprimé manuellement.",
    );
    return Ok(undefined);
  }
}
