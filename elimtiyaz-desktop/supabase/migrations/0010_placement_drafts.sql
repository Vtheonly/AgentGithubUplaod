-- ============================================================================
-- 0010_placement_drafts.sql
-- T-639 (executing ADR-039 — the placement-draft shared-write/concurrency
-- contract). The Class Placement Studio's working state (student→class
-- assignments, drafted sections, existing-class patches, target year/grade)
-- becomes a STAFF-SHARED, REVISION-FENCED, SERVER-PERSISTED draft.
--
-- WHAT:
--   (1) Table `placement_drafts` — ONE draft per (tenant_id, academic year
--       code, grade level) — the T-628/T-532 localStorage key triple,
--       promoted to a DB unique constraint. Every revision records the
--       saving clerk (owner_profile_id), saved_at, and a monotonically
--       increasing revision. The payload IS the T-628 validated v1 shape
--       (the `version` field travels inside the jsonb; the client's zod
--       parser is reused verbatim on restore — the server enforces the
--       STRUCTURAL gate only: version/year/grade/array fields consistent
--       with the row key).
--   (2) The CAS RPC trio — compare-and-swap, NEVER blind overwrite
--       (recovery-rules: never silently last-write-win another clerk):
--         upsert_placement_draft(p_year, p_grade, p_expected_revision, p_payload)
--           p_expected_revision = 0 creates (revision 1); N updates ONLY
--           when the stored revision = N (revision N+1, ownership switches
--           to the overwriter). A mismatch raises the DEDICATED SQLSTATE
--           'P040' carrying the stored revision + owner in DETAIL — the
--           studio's Garder/Recharger conflict wording feeds on it.
--         read_placement_draft(p_year, p_grade) — the row + revision +
--           owner DISPLAY NAME + saved_at (the conflict banner's « modifié
--           par {nom} le {date} »), NULL when absent.
--         clear_placement_draft(p_year, p_grade, p_expected_revision) —
--           the finalize/reset clear, SAME CAS discipline (a stale clear
--           cannot clobber a newer draft; clearing an already-absent row
--           is the idempotent success the finalize path needs).
--   (3) GATES INSIDE the write RPCs (never trusting client roles — the
--       §15.18 discipline): authenticated staff + `manage_school_years`
--       (the SAME permission the studio UI already gates on), tenant from
--       current_tenant_id(), actor from current_user_profile_id().
--       Every draft save writes a write_audit_log entry (the §7.6 trail,
--       reason « brouillon de constitution des classes »).
--
-- GATES HONORED: no RLS weakened (new table only; the append-only chain
-- keeps 0001..0009 byte-untouched); no financial path touched; the write
-- lane is EXCLUSIVELY the CAS RPCs — no insert/update/delete table grants
-- exist, so the blind-overwrite class dies at the storage boundary.
-- Local verification ONLY (OPS-015/G2 — the PGlite chain); the live apply
-- is owner-gated exactly like 0006..0009.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- (1) The table
-- ----------------------------------------------------------------------------
create table public.placement_drafts (
  tenant_id uuid not null,
  academic_year_code text not null,
  grade_level text not null,
  revision bigint not null,
  owner_profile_id uuid,
  payload jsonb not null,
  saved_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  constraint placement_drafts_pkey PRIMARY KEY (tenant_id, academic_year_code, grade_level),
  constraint placement_drafts_grade_level_check CHECK (grade_level = ANY (ARRAY[
    'prescolaire_1'::text, 'prescolaire_2'::text,
    '1ap'::text, '2ap'::text, '3ap'::text, '4ap'::text, '5ap'::text,
    '1am'::text, '2am'::text, '3am'::text, '4am'::text,
    '1ere_annee'::text, '2eme_annee'::text, '3eme_annee'::text])),
  constraint placement_drafts_revision_positive_check CHECK (revision >= 1)
);

comment on table public.placement_drafts is 'T-639 / ADR-039: the Class Placement Studio''s staff-shared working state — ONE draft per (tenant, target academic year, target grade level), revision-fenced (compare-and-swap writes only). The authoritative placement remains the server rows written by finalizePlacements; the draft is pre-commit working state.';
comment on column public.placement_drafts.revision is 'Monotonically increasing, starts at 1. Writes are compare-and-swap: upsert/clear succeed only when p_expected_revision matches the stored revision (0 = create).';
comment on column public.placement_drafts.owner_profile_id is 'The saving clerk''s user_profiles id (ownership switches to the overwriter on every accepted write).';
comment on column public.placement_drafts.payload is 'The T-628 validated version-1 draft shape (version/targetYearCode/targetGradeLevel/assignedMap/customClassDrafts/modifiedClassPatches/savedAt) — re-validated client-side on EVERY restore regardless of source.';

create index placement_drafts_tenant_idx on public.placement_drafts (tenant_id);

alter table public.placement_drafts enable row level security;

-- Staff read (the studio's audience — every authenticated employee of the
-- tenant; the same 9-role set profile_has_staff_role models). NO write
-- policies exist: every write rides the CAS RPCs below.
create policy placement_drafts_select on public.placement_drafts
  for select
  to authenticated
  using (
    tenant_id = public.current_tenant_id()
    and public.profile_has_staff_role(public.current_user_profile_id())
  );

grant select on public.placement_drafts to authenticated;

-- ----------------------------------------------------------------------------
-- (2a) read_placement_draft — the staff-gated reader (row + revision +
--      owner display name, for the restored-draft banner and the conflict
--      wording)
-- ----------------------------------------------------------------------------
create or replace function public.read_placement_draft(p_year text, p_grade text)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $function$
declare
    v_tenant uuid := public.current_tenant_id();
    v_profile uuid := public.current_user_profile_id();
    v_row public.placement_drafts%rowtype;
begin
    if auth.uid() is null or v_profile is null then
        raise exception 'read_placement_draft: authenticated staff context required'
            using errcode = '42501';
    end if;
    if v_tenant is null then
        raise exception 'read_placement_draft: no active tenant for this caller'
            using errcode = '23502';
    end if;
    if not public.profile_has_staff_role(v_profile) then
        raise exception 'read_placement_draft: surface du personnel'
            using errcode = '42501';
    end if;
    if p_grade not in (
        'prescolaire_1', 'prescolaire_2',
        '1ap', '2ap', '3ap', '4ap', '5ap',
        '1am', '2am', '3am', '4am',
        '1ere_annee', '2eme_annee', '3eme_annee'
    ) then
        raise exception 'read_placement_draft: niveau scolaire inconnu : %', p_grade
            using errcode = '22023';
    end if;

    select d.* into v_row
      from public.placement_drafts d
     where d.tenant_id = v_tenant
       and d.academic_year_code = p_year
       and d.grade_level = p_grade;

    if not found then
        return null; -- the honest "no draft for this context"
    end if;

    return jsonb_build_object(
        'revision', v_row.revision,
        'ownerProfileId', v_row.owner_profile_id,
        'ownerName', (
            select u.display_name from public.user_profiles u
             where u.id = v_row.owner_profile_id
        ),
        'savedAt', v_row.saved_at,
        'payload', v_row.payload
    );
end;
$function$
;

comment on function read_placement_draft(text,text) is 'T-639 / ADR-039: the staff-gated reader for the placement draft of (tenant, year, grade) — returns revision + owner display name + saved_at + payload, NULL when absent. Tenant-scoped server-side (the client sends no identity).';

-- ----------------------------------------------------------------------------
-- (2b) upsert_placement_draft — the compare-and-swap write
-- ----------------------------------------------------------------------------
create or replace function public.upsert_placement_draft(
    p_year text,
    p_grade text,
    p_expected_revision bigint,
    p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
    v_tenant uuid := public.current_tenant_id();
    v_actor uuid := public.current_user_profile_id();
    v_stored bigint;
    v_stored_owner uuid;
begin
    -- The audience + permission gates (the SAME permission the studio UI
    -- already gates on — checked server-side, never trusting the client).
    if auth.uid() is null or v_actor is null then
        raise exception 'upsert_placement_draft: authenticated staff context required'
            using errcode = '42501';
    end if;
    if v_tenant is null then
        raise exception 'upsert_placement_draft: no active tenant for this caller'
            using errcode = '23502';
    end if;
    if not public.has_permission('manage_school_years') then
        raise exception 'upsert_placement_draft: seul le personnel autorisé à gérer les années scolaires peut modifier ce brouillon'
            using errcode = '42501';
    end if;
    if p_grade not in (
        'prescolaire_1', 'prescolaire_2',
        '1ap', '2ap', '3ap', '4ap', '5ap',
        '1am', '2am', '3am', '4am',
        '1ere_annee', '2eme_annee', '3eme_annee'
    ) then
        raise exception 'upsert_placement_draft: niveau scolaire inconnu : %', p_grade
            using errcode = '22023';
    end if;
    if p_expected_revision is null or p_expected_revision < 0 then
        raise exception 'upsert_placement_draft: révision attendue invalide (0 pour créer, N pour mettre à jour)'
            using errcode = '22023';
    end if;

    -- The STRUCTURAL payload gate (the full T-628 zod validation + the
    -- live-pool re-validation run CLIENT-side on every restore — the
    -- server enforces the row-key consistency: the payload must speak
    -- the same year/grade/version as the row it is stored under).
    if coalesce(jsonb_typeof(p_payload), 'null') <> 'object' then
        raise exception 'upsert_placement_draft: le brouillon doit être un objet'
            using errcode = '22023';
    end if;
    if (p_payload ->> 'version') is distinct from '1' then
        raise exception 'upsert_placement_draft: version de brouillon non supportée (%)', p_payload ->> 'version'
            using errcode = '22023';
    end if;
    if (p_payload ->> 'targetYearCode') is distinct from p_year
        or (p_payload ->> 'targetGradeLevel') is distinct from p_grade then
        raise exception 'upsert_placement_draft: le brouillon ne correspond pas au contexte (année/niveau)'
            using errcode = '22023';
    end if;
    if coalesce(jsonb_typeof(p_payload -> 'assignedMap'), 'null') <> 'array'
        or coalesce(jsonb_typeof(p_payload -> 'customClassDrafts'), 'null') <> 'array'
        or coalesce(jsonb_typeof(p_payload -> 'modifiedClassPatches'), 'null') <> 'array' then
        raise exception 'upsert_placement_draft: structure de brouillon invalide (assignedMap/customClassDrafts/modifiedClassPatches)'
            using errcode = '22023';
    end if;

    -- The compare-and-swap (row-locked read; the ONLY write lane).
    select d.revision, d.owner_profile_id
      into v_stored, v_stored_owner
      from public.placement_drafts d
     where d.tenant_id = v_tenant
       and d.academic_year_code = p_year
       and d.grade_level = p_grade
       for update;

    if v_stored is null then
        if p_expected_revision <> 0 then
            -- The caller believed a draft existed (stale knowledge: another
            -- clerk finalized/cleared it) — fail loud, never resurrect.
            raise exception 'upsert_placement_draft: conflit — ce brouillon n''existe plus'
                using errcode = 'P0401',
                      detail = jsonb_build_object(
                          'storedRevision', 0,
                          'ownerName', null,
                          'savedAt', null
                      )::text;
        end if;
        insert into public.placement_drafts (
            tenant_id, academic_year_code, grade_level,
            revision, owner_profile_id, payload, saved_at, updated_at
        ) values (
            v_tenant, p_year, p_grade,
            1, v_actor, p_payload, now(), now()
        );
        perform public.write_audit_log(
            p_tenant_id := v_tenant,
            p_action := 'placement_draft.save',
            p_entity_type := 'placement_draft',
            p_entity_id := null,
            p_actor_id := v_actor,
            p_after_json := jsonb_build_object(
                'year', p_year, 'grade', p_grade, 'revision', 1,
                'origin', 'upsert_placement_draft'
            ),
            p_note := 'brouillon de constitution des classes'
        );
        return jsonb_build_object('saved', true, 'revision', 1, 'created', true);
    end if;

    if p_expected_revision = 0 or p_expected_revision <> v_stored then
        -- The ADR-039 conflict: another clerk saved a newer draft. Fail
        -- loud with the typed code + the stored revision/owner the
        -- studio's Garder/Recharger wording feeds on.
        raise exception 'upsert_placement_draft: conflit — ce brouillon a été modifié par un autre agent'
            using errcode = 'P0401',
                  detail = jsonb_build_object(
                      'storedRevision', v_stored,
                      'ownerName', (
                          select u.display_name from public.user_profiles u
                           where u.id = v_stored_owner
                      ),
                      'savedAt', (
                          select d.saved_at from public.placement_drafts d
                           where d.tenant_id = v_tenant
                             and d.academic_year_code = p_year
                             and d.grade_level = p_grade
                      )
                  )::text;
    end if;

    update public.placement_drafts d
       set revision = v_stored + 1,
           owner_profile_id = v_actor,
           payload = p_payload,
           saved_at = now(),
           updated_at = now()
     where d.tenant_id = v_tenant
       and d.academic_year_code = p_year
       and d.grade_level = p_grade;

    perform public.write_audit_log(
        p_tenant_id := v_tenant,
        p_action := 'placement_draft.save',
        p_entity_type := 'placement_draft',
        p_entity_id := null,
        p_actor_id := v_actor,
        p_after_json := jsonb_build_object(
            'year', p_year, 'grade', p_grade, 'revision', v_stored + 1,
            'origin', 'upsert_placement_draft'
        ),
        p_note := 'brouillon de constitution des classes'
    );

    return jsonb_build_object('saved', true, 'revision', v_stored + 1, 'created', false);
end;
$function$
;

comment on function upsert_placement_draft(text,text,bigint,jsonb) is 'T-639 / ADR-039: the compare-and-swap placement-draft write. p_expected_revision = 0 creates (revision 1); N updates ONLY when the stored revision equals N (revision N+1, ownership switches to the overwriter). A mismatch raises SQLSTATE P0401 with the stored revision + owner in DETAIL — never a silent last-write-win. Gated on manage_school_years server-side; audited on every save.';

-- ----------------------------------------------------------------------------
-- (2c) clear_placement_draft — the finalize/reset clear (same CAS)
-- ----------------------------------------------------------------------------
create or replace function public.clear_placement_draft(
    p_year text,
    p_grade text,
    p_expected_revision bigint
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
    v_tenant uuid := public.current_tenant_id();
    v_actor uuid := public.current_user_profile_id();
    v_stored bigint;
begin
    if auth.uid() is null or v_actor is null then
        raise exception 'clear_placement_draft: authenticated staff context required'
            using errcode = '42501';
    end if;
    if v_tenant is null then
        raise exception 'clear_placement_draft: no active tenant for this caller'
            using errcode = '23502';
    end if;
    if not public.has_permission('manage_school_years') then
        raise exception 'clear_placement_draft: seul le personnel autorisé à gérer les années scolaires peut modifier ce brouillon'
            using errcode = '42501';
    end if;
    if p_grade not in (
        'prescolaire_1', 'prescolaire_2',
        '1ap', '2ap', '3ap', '4ap', '5ap',
        '1am', '2am', '3am', '4am',
        '1ere_annee', '2eme_annee', '3eme_annee'
    ) then
        raise exception 'clear_placement_draft: niveau scolaire inconnu : %', p_grade
            using errcode = '22023';
    end if;
    if p_expected_revision is null or p_expected_revision < 0 then
        raise exception 'clear_placement_draft: révision attendue invalide'
            using errcode = '22023';
    end if;

    select d.revision into v_stored
      from public.placement_drafts d
     where d.tenant_id = v_tenant
       and d.academic_year_code = p_year
       and d.grade_level = p_grade
       for update;

    -- Already absent: the idempotent success the finalize path needs
    -- (another clerk's finalize already cleared this context).
    if v_stored is null then
        return jsonb_build_object('cleared', true, 'absent', true);
    end if;

    if p_expected_revision <> v_stored then
        raise exception 'clear_placement_draft: conflit — ce brouillon a été modifié par un autre agent'
            using errcode = 'P0401',
                  detail = jsonb_build_object(
                      'storedRevision', v_stored,
                      'ownerName', (
                          select u.display_name from public.user_profiles u
                           where u.id = (
                               select d.owner_profile_id from public.placement_drafts d
                                where d.tenant_id = v_tenant
                                  and d.academic_year_code = p_year
                                  and d.grade_level = p_grade
                           )
                      ),
                      'savedAt', (
                          select d.saved_at from public.placement_drafts d
                           where d.tenant_id = v_tenant
                             and d.academic_year_code = p_year
                             and d.grade_level = p_grade
                      )
                  )::text;
    end if;

    delete from public.placement_drafts d
     where d.tenant_id = v_tenant
       and d.academic_year_code = p_year
       and d.grade_level = p_grade;

    perform public.write_audit_log(
        p_tenant_id := v_tenant,
        p_action := 'placement_draft.clear',
        p_entity_type := 'placement_draft',
        p_entity_id := null,
        p_actor_id := v_actor,
        p_after_json := jsonb_build_object(
            'year', p_year, 'grade', p_grade,
            'origin', 'clear_placement_draft'
        ),
        p_note := 'brouillon de constitution des classes'
    );

    return jsonb_build_object('cleared', true, 'absent', false);
end;
$function$
;

comment on function clear_placement_draft(text,text,bigint) is 'T-639 / ADR-039: the finalize/reset placement-draft clear — the SAME compare-and-swap discipline (a stale clear cannot clobber a newer draft); clearing an already-absent row is the idempotent success. Gated on manage_school_years server-side; audited.';

-- ----------------------------------------------------------------------------
-- (3) The grants — explicit and narrow (the §15.104 lesson: revoke PUBLIC
--     AND anon, then grant the intended audiences). The write lane is the
--     RPCs ONLY: no table write grants exist.
-- ----------------------------------------------------------------------------
revoke all on function public.read_placement_draft(text, text) from public, anon;
grant execute on function public.read_placement_draft(text, text) to authenticated;

revoke all on function public.upsert_placement_draft(text, text, bigint, jsonb) from public, anon;
grant execute on function public.upsert_placement_draft(text, text, bigint, jsonb) to authenticated, service_role;

revoke all on function public.clear_placement_draft(text, text, bigint) from public, anon;
grant execute on function public.clear_placement_draft(text, text, bigint) to authenticated, service_role;
