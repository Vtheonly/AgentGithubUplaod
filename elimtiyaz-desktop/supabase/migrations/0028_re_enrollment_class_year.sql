-- ACAD-515. Keep the existing invoker RPC contracts and financial writes.
-- Stamp missing class names at history creation before promotion clears the
-- student's current placement. Never rewrite already stored history.
create function public.stamp_history_class_name() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
    if new.class_id is not null and nullif(btrim(new.class_name),'') is null then
        select coalesce(c.name,c.code) into new.class_name from public.classes c
          join public.academic_years y on y.id=c.academic_year_id and y.tenant_id=c.tenant_id
         where c.id=new.class_id and c.tenant_id=new.tenant_id and y.code=new.academic_year;
    end if;
    return new;
end;
$$;
create trigger stamp_history_class_name before insert on public.student_academic_histories
for each row execute function public.stamp_history_class_name();

create or replace function public.fn_generate_re_enrollment_candidates(p_source_academic_year_id uuid, p_target_academic_year_id uuid, p_actor_profile_id uuid DEFAULT NULL::uuid, p_actor_name text DEFAULT NULL::text, p_tenant_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
declare
    v_tenant uuid := public.fn_resolve_reenrollment_tenant(p_tenant_id);
    v_source public.academic_years;
    v_target public.academic_years;
    v_frozen_count integer;
    v_total integer := 0;
    v_inserted integer := 0;
begin
    if p_source_academic_year_id is null or p_target_academic_year_id is null then
        raise exception 'fn_generate_re_enrollment_candidates: p_source_academic_year_id et p_target_academic_year_id sont requis'
          using errcode = '22023';
    end if;

    select * into v_source from public.academic_years ay
     where ay.id = p_source_academic_year_id and ay.tenant_id = v_tenant;
    if v_source.id is null then
        raise exception 'fn_generate_re_enrollment_candidates: année source introuvable dans le tenant'
          using errcode = '23503';
    end if;

    select * into v_target from public.academic_years ay
     where ay.id = p_target_academic_year_id and ay.tenant_id = v_tenant;
    if v_target.id is null then
        raise exception 'fn_generate_re_enrollment_candidates: année cible introuvable dans le tenant (créez-la dans Années scolaires d''abord)'
          using errcode = '23503';
    end if;

    if v_source.id = v_target.id then
        raise exception 'fn_generate_re_enrollment_candidates: l''année cible doit différer de l''année source (%)', v_source.code
          using errcode = '22023';
    end if;

    -- The freeze guard (INV-23b): a frozen list is FINAL — no new candidates.
    select count(*) into v_frozen_count
      from public.re_enrollments re
     where re.tenant_id = v_tenant
       and re.target_academic_year_id = v_target.id
       and re.frozen_at is not null;
    if v_frozen_count > 0 then
        raise exception 'fn_generate_re_enrollment_candidates: la liste % → % est FIGÉE (%) — aucune génération possible', v_source.code, v_target.code, v_frozen_count
          using errcode = '55006';
    end if;

    select count(*) into v_total
      from public.re_enrollments re
     where re.tenant_id = v_tenant
       and re.target_academic_year_id = v_target.id;

    -- INV-22a: candidates = the active roster + the FINALIZED source-year
    -- results from student_academic_histories (the promotion flow's writer).
    -- INV-22b: history-less candidates surface final_decision = NULL (the
    -- honest « non finalisé » state). INV-22c: expected level — promoted →
    -- the student's CURRENT grade (0059 already advanced it); repeated → the
    -- source grade (0059 left the row untouched); no history → the canonical
    -- academic_levels progression.
    with roster as (
        select s.id as student_id,
               s.grade_level_code,
               s.class_id
          from public.students s
         where s.tenant_id = v_tenant
           and s.deleted_at is null
           and s.is_active
           and s.enrollment_status in ('active', 'enrolled')
    ),
    hist as (
        select h.student_id, h.grade_code, h.class_id as hist_class_id,
               h.class_name as hist_class_name, h.gpa, h.decision
          from public.student_academic_histories h
         where h.tenant_id = v_tenant
           and h.academic_year = v_source.code
    ),
    snap as (
        select r.student_id,
               r.grade_level_code,
               coalesce(hc.grade_code, r.grade_level_code) as source_grade,
               coalesce(hc.hist_class_id, r.class_id)      as source_class_id,
               coalesce(hc.hist_class_name, cc.name, cc.code) as source_class_name,
               hc.decision as final_decision,
               hc.gpa      as final_average,
               case
                 when hc.decision = 'promoted' then r.grade_level_code
                 when hc.decision = 'repeated' then hc.grade_code
                 else coalesce(nx.next_grade, r.grade_level_code)
               end as expected_grade
          from roster r
          left join hist hc on hc.student_id = r.student_id
          left join public.classes cc on cc.id = coalesce(hc.hist_class_id, r.class_id)
            and cc.tenant_id = v_tenant and cc.academic_year_id = v_source.id
          left join lateral (
              select al2.grade_code as next_grade
                from public.academic_levels al1
                join lateral (
                    select aln.grade_code
                      from public.academic_levels aln
                     where aln.tenant_id = v_tenant
                       and aln.is_active
                       and aln.sort_order > al1.sort_order
                     order by aln.sort_order
                     limit 1
                ) al2 on true
               where al1.tenant_id = v_tenant
                 and al1.grade_code = r.grade_level_code
               limit 1
          ) nx on true
    )
    insert into public.re_enrollments (
        tenant_id, student_id,
        source_academic_year_id, target_academic_year_id,
        source_grade_level_code, source_class_id, source_class_name,
        final_decision, final_average, expected_grade_level_code,
        status
    )
    select v_tenant, sn.student_id,
           v_source.id, v_target.id,
           sn.source_grade, sn.source_class_id, sn.source_class_name,
           sn.final_decision, sn.final_average, sn.expected_grade,
           'waiting'
      from snap sn
      on conflict (tenant_id, student_id, target_academic_year_id) do update set
           -- Regeneration REFRESHES the finalized snapshot for rows still
           -- WAITING (generate-before-finalize → finalize → regenerate picks
           -- up the results, INV-22b); DECIDED rows are frozen facts (the
           -- decision was taken on the data the school saw at the time).
           source_grade_level_code = excluded.source_grade_level_code,
           source_class_id = excluded.source_class_id,
           source_class_name = excluded.source_class_name,
           final_decision = excluded.final_decision,
           final_average = excluded.final_average,
           expected_grade_level_code = excluded.expected_grade_level_code,
           updated_at = now()
         where public.re_enrollments.status = 'waiting';

    GET DIAGNOSTICS v_inserted = ROW_COUNT;

    -- The AFTER count (rows now materialized for the target year).
    select count(*) into v_total
      from public.re_enrollments re
     where re.tenant_id = v_tenant
       and re.target_academic_year_id = v_target.id;

    perform public.write_audit_log(
        p_tenant_id   := v_tenant,
        p_action      := 're_enrollment.candidates_generated',
        p_entity_type := 're_enrollment',
        p_entity_id   := null,
        p_actor_id    := p_actor_profile_id,
        p_actor_name  := p_actor_name,
        p_after_json  := jsonb_build_object(
                             'source_academic_year', v_source.code,
                             'target_academic_year', v_target.code,
                             'candidates_written', v_inserted,
                             'total_rows', v_total
                         ),
        p_note        := format('Candidats de réinscription générés pour %s → %s : %s écriture(s) (insertions + rafraîchissements en attente), %s au total.',
                                v_source.code, v_target.code, v_inserted, v_total)
    );

    return jsonb_build_object(
        'ok', true,
        'source_academic_year', v_source.code,
        'target_academic_year', v_target.code,
        'candidates_written', v_inserted,
        'total_rows', v_total
    );
end;
$function$
;

create or replace function public.fn_re_enroll_student(p_re_enrollment_id uuid, p_grade_level_code text, p_class_id uuid DEFAULT NULL::uuid, p_payment_plan text DEFAULT 'tranches'::text, p_transport_tier text DEFAULT NULL::text, p_installments jsonb DEFAULT '[]'::jsonb, p_ledger_entries jsonb DEFAULT '[]'::jsonb, p_notes text DEFAULT NULL::text, p_actor_profile_id uuid DEFAULT NULL::uuid, p_actor_name text DEFAULT NULL::text, p_tenant_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
declare
    v_tenant uuid := public.fn_resolve_reenrollment_tenant(p_tenant_id);
    v_row public.re_enrollments;
    v_student public.students;
    v_target public.academic_years;
    v_plan text := coalesce(nullif(btrim(p_payment_plan), ''), 'tranches');
    v_ledger_written integer := 0;
    v_inst_written integer := 0;
    v_e record;
    v_i record;
begin
    -- -----------------------------------------------------------------
    -- 0. Guards: lock the candidate, tenant match, freeze, state.
    -- -----------------------------------------------------------------
    select * into v_row
      from public.re_enrollments re
     where re.id = p_re_enrollment_id
       and re.tenant_id = v_tenant
     for update;
    if v_row.id is null then
        raise exception 'fn_re_enroll_student: candidat introuvable dans le tenant'
          using errcode = '42501';
    end if;

    if v_row.frozen_at is not null then
        raise exception 'fn_re_enroll_student: la liste est FIGÉE depuis % — aucune réinscription possible', v_row.frozen_at
          using errcode = '55006';
    end if;

    if v_row.status not in ('waiting', 'started') then
        raise exception 'fn_re_enroll_student: statut « % » non réinscriptible (waiting | started requis)', v_row.status
          using errcode = '55006';
    end if;

    if v_plan not in ('tranches', 'full_annual') then
        raise exception 'fn_re_enroll_student: p_payment_plan « % » invalide (tranches | full_annual)', p_payment_plan
          using errcode = '22023';
    end if;

    select * into v_target from public.academic_years ay
     where ay.id = v_row.target_academic_year_id and ay.tenant_id = v_tenant;
    if v_target.id is null then
        raise exception 'fn_re_enroll_student: année cible introuvable'
          using errcode = '23503';
    end if;

    -- ACAD-515. Revalidate against the locked candidate even for older
    -- clients. A null selection intentionally leaves placement for later.
    if p_class_id is not null then
        perform 1 from public.classes c
          join public.academic_levels l on l.id = c.academic_level_id and l.tenant_id = c.tenant_id
         where c.id = p_class_id and c.tenant_id = v_tenant
           and c.is_active and c.academic_year_id = v_target.id
           and l.grade_code = btrim(p_grade_level_code)
           and (c.grade_code is null or c.grade_code = l.grade_code)
           for share of c, l;
        if not found then
            raise exception 'Choisissez une classe du niveau et de l’année de réinscription.'
              using errcode = '22023';
        end if;
    end if;

    -- INV-21a: the EXISTING student row — never a duplicate person.
    select * into v_student
      from public.students s
     where s.id = v_row.student_id
       and s.tenant_id = v_tenant
       and s.deleted_at is null
     for update;
    if v_student.id is null then
        raise exception 'fn_re_enroll_student: élève introuvable dans le tenant'
          using errcode = '42501';
    end if;

    -- -----------------------------------------------------------------
    -- 1. The new-year placement (INV-21c: identity/parent/history rows
    --    are NEVER touched — grade/class/plan/transport only).
    -- -----------------------------------------------------------------
    update public.students s
       set grade_level_code = coalesce(nullif(btrim(p_grade_level_code), ''), s.grade_level_code),
           class_id = p_class_id,
           payment_plan = v_plan,
           transport_tier = coalesce(nullif(btrim(coalesce(p_transport_tier, '')), ''), s.transport_tier),
           enrollment_status = 'active',
           updated_at = now()
     where s.id = v_student.id;

    -- -----------------------------------------------------------------
    -- 2. The ledger charges (the register_family_batch wire semantics —
    --    the account_id derived HERE with the REAL uuids).
    -- -----------------------------------------------------------------
    if p_ledger_entries is not null and jsonb_array_length(p_ledger_entries) > 0 then
        insert into public.ledger_entries (
            tenant_id, entry_number, parent_id, student_id, account_id,
            entry_type, amount, category, description, entry_date,
            source_type, source_id, method, receipt_number, payment_status,
            reverses_id, actor_id, actor_name, at, metadata
        )
        select
            v_tenant,
            r.entry_number,
            v_student.parent_id,
            v_student.id,
            'parent:' || v_student.parent_id || ':category:' || r.category ||
              ':student:' || v_student.id,
            r.entry_type,
            r.amount,
            r.category,
            r.description,
            coalesce(nullif(btrim(coalesce(r.entry_date, '')), '')::timestamptz, now()),
            r.source_type,
            r.source_id,
            r.method,
            r.receipt_number,
            r.payment_status,
            r.reverses_id,
            r.actor_id,
            r.actor_name,
            nullif(btrim(coalesce(r.at, '')), '')::timestamptz,
            r.metadata
          from jsonb_to_recordset(p_ledger_entries) as r(
                entry_number    text,
                entry_type      text,
                amount          numeric,
                category        text,
                description     text,
                entry_date      text,
                source_type     text,
                source_id       text,
                method          text,
                receipt_number  text,
                payment_status  text,
                reverses_id     text,
                actor_id        text,
                actor_name      text,
                at              text,
                metadata        jsonb
              )
          on conflict do nothing;

        get diagnostics v_ledger_written = row_count;
    end if;

    -- -----------------------------------------------------------------
    -- 3. The installment tranches (INV-25c: academic_year_id = TARGET —
    --    the charge-belonging year, frozen at write per INV-18b).
    -- -----------------------------------------------------------------
    if p_installments is not null and jsonb_array_length(p_installments) > 0 then
        insert into public.installments (
            tenant_id, parent_id, student_id, category, tranche_number,
            label, amount_due, amount_paid, amount_pending, due_date,
            paid_date, status, academic_cycle, payment_plan,
            is_custom_schedule, custom_schedule_note, source_type, source_id,
            academic_year_id, updated_at
        )
        select
            v_tenant,
            v_student.parent_id,
            v_student.id,
            r.category,
            r.tranche_number,
            r.label,
            r.amount_due,
            coalesce(r.amount_paid, 0),
            coalesce(r.amount_pending, 0),
            nullif(btrim(coalesce(r.due_date, '')), '')::date,
            nullif(btrim(coalesce(r.paid_date, '')), '')::date,
            coalesce(nullif(btrim(coalesce(r.status, '')), ''), 'unpaid'),
            nullif(btrim(coalesce(r.academic_cycle, '')), ''),
            coalesce(nullif(btrim(coalesce(r.payment_plan, '')), ''), 'tranches'),
            coalesce(r.is_custom_schedule, false),
            r.custom_schedule_note,
            r.source_type,
            r.source_id,
            v_target.id,
            now()
          from jsonb_to_recordset(p_installments) as r(
                category             text,
                tranche_number       integer,
                label                text,
                amount_due           numeric,
                amount_paid          numeric,
                amount_pending       numeric,
                due_date             text,
                paid_date            text,
                status               text,
                academic_cycle       text,
                payment_plan         text,
                is_custom_schedule   boolean,
                custom_schedule_note text,
                source_type          text,
                source_id            text
              )
          on conflict do nothing;

        get diagnostics v_inst_written = row_count;
    end if;

    -- -----------------------------------------------------------------
    -- 4. The status flip (INV-23a: re_enrolled is terminal pre-freeze).
    -- -----------------------------------------------------------------
    update public.re_enrollments re
       set status = 're_enrolled',
           target_class_id = p_class_id,
           decided_at = now(),
           decided_by_profile_id = p_actor_profile_id,
           decided_by_name = coalesce(p_actor_name, '—'),
           re_enrolled_at = now(),
           installments_written = v_inst_written,
           notes = coalesce(p_notes, re.notes),
           updated_at = now()
     where re.id = v_row.id;

    -- -----------------------------------------------------------------
    -- 5. ONE audit entry (the 0014 canonical entry point).
    -- -----------------------------------------------------------------
    perform public.write_audit_log(
        p_tenant_id   := v_tenant,
        p_action      := 'student.re_enrolled',
        p_entity_type := 'student',
        p_entity_id   := v_student.id,
        p_actor_id    := p_actor_profile_id,
        p_actor_name  := p_actor_name,
        p_before_json := jsonb_build_object(
                             'status', v_row.status,
                             'grade_level_code', v_student.grade_level_code,
                             'class_id', v_student.class_id
                         ),
        p_after_json  := jsonb_build_object(
                             'target_academic_year', v_target.code,
                             'grade_level_code', coalesce(nullif(btrim(p_grade_level_code), ''), v_student.grade_level_code),
                             'class_id', p_class_id,
                             'installments_written', v_inst_written,
                             'ledger_written', v_ledger_written
                         ),
        p_note        := format('Réinscription %s : %s %s réinscrit pour %s (%s tranche(s) écrite(s)).',
                                v_target.code, v_student.first_name, v_student.last_name, v_target.code, v_inst_written)
    );

    return jsonb_build_object(
        'ok', true,
        're_enrollment_id', v_row.id,
        'student_id', v_student.id,
        'student_code', v_student.student_code,
        'target_academic_year', v_target.code,
        'installments_written', v_inst_written,
        'ledger_written', v_ledger_written
    );
end;
$function$
;
