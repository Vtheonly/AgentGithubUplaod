-- A confirmed decision can exist without a computable mark. Existing zeroes
-- remain untouched: their provenance cannot be reconstructed reliably.
alter table public.student_academic_histories alter column gpa drop not null;

-- Preserve the deployed grants, search paths, audit and transactional writers.
-- Fail the migration if an upstream body has drifted.
do $migration$
declare
  promote text := pg_get_functiondef('public.execute_batch_promotion(jsonb,uuid,text,uuid)'::regprocedure);
  review text := pg_get_functiondef('public.fn_confirm_promotion_cycle_class(uuid,uuid,jsonb,boolean,uuid,text,uuid)'::regprocedure);
  generate_list text := pg_get_functiondef('public.fn_generate_re_enrollment_candidates(uuid,uuid,uuid,text,uuid)'::regprocedure);
  old_gpa constant text := $sql$COALESCE((v_decision ->> 'gpa')::numeric, 0)$sql$;
  old_check constant text := $sql$select array_agg(d ->> 'student_id') into v_declared_ids$sql$;
  old_source constant text := 'coalesce(hc.hist_class_id, r.class_id)      as source_class_id';
  old_year constant text := 'if v_source.id = v_target.id then';
  old_filter constant text := 'and a.academic_year = v_cycle.source_academic_year';
begin
  if strpos(generate_list,old_source)=0 or
     strpos(promote,old_gpa)=0 or strpos(review,old_check)=0 or
     strpos(review,old_filter)=0 or strpos(generate_list,old_year)=0 then
    raise exception 'Unexpected promotion or re-enrollment function definition';
  end if;
  execute replace(promote,old_gpa,$sql$(v_decision ->> 'gpa')::numeric$sql$);
  review := replace(review,old_check,$sql$
    if exists (
      select 1 from jsonb_array_elements(p_decisions) d
      left join public.students s on s.id=(d->>'student_id')::uuid
        and s.tenant_id=v_tenant and s.is_active and s.deleted_at is null
        and s.class_id=p_class_id
      where s.id is null or (d->>'academic_year') is distinct from v_cycle.source_academic_year
        or (d->>'class_id')::uuid is distinct from p_class_id
        or (d->>'grade_code') is distinct from s.grade_level_code
    ) or exists (
      select 1 from jsonb_array_elements(p_decisions) d
      group by (d->>'student_id')::uuid having count(*)>1
    ) then
      raise exception 'Effectif ou année modifié. Rechargez la classe avant de confirmer.' using errcode='22023';
    end if;
    select array_agg((d ->> 'student_id')::uuid) into v_declared_ids$sql$);
  execute replace(review,old_filter,old_filter||' and a.class_id=p_class_id and a.tenant_id=v_tenant');
  -- A class already assigned in the destination year is never a source class.
  generate_list := replace(generate_list,old_source,
    'coalesce(hc.hist_class_id, cc.id) as source_class_id');
  execute replace(generate_list,old_year,$sql$
    if exists (select 1 from public.re_enrollments r where r.tenant_id=v_tenant
      and r.target_academic_year_id=v_target.id and r.source_academic_year_id<>v_source.id)
    then
      raise exception 'La liste cible existe déjà pour une autre année source.' using errcode='22023';
    end if;
    if v_source.start_date >= v_target.start_date or v_target.is_archived then
      raise exception 'Choisissez une année cible ouverte et postérieure à l’année source.' using errcode='22023';
    end if;
    if v_source.id = v_target.id then$sql$);
end
$migration$;
