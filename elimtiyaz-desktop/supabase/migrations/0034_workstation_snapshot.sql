-- T-661. No privileged workbook headers or generation identifiers in
-- ordinary views. Even a writer gets the same barrier as other operators.
create function public.workstation_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare school uuid := public.current_tenant_id();
  actor uuid := public.current_user_profile_id();
begin
  if auth.uid() is null or school is null or actor is null or not exists (
    select from public.user_profiles where id=actor and auth_user_id=auth.uid()
      and tenant_id=school and status='active'
  ) then raise insufficient_privilege; end if;
  return jsonb_build_object('school',school,'actor',actor,
    'ready',not exists(select from public.workbook_progress where tenant_id=school and completed_at is null),
    'published',(select max(completed_at) from public.workbook_progress where tenant_id=school));
end $$;
revoke all on function public.workstation_state() from public,anon;
grant execute on function public.workstation_state() to authenticated;

-- One MVCC snapshot, explicit projection, RLS on every query. No Auth,
-- login credentials, attachment URLs, medical, salary or bank details.
create function public.workstation_snapshot() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare state jsonb := public.workstation_state();
  school uuid := (state->>'school')::uuid;
begin
  if public.has_any_role(array['super_admin']) is not true then raise insufficient_privilege; end if;
  if (state->>'ready')::boolean is not true then raise exception 'Import inachevé' using errcode='55000'; end if;
  return jsonb_build_object(
    'school',school, 'actor',state->'actor', 'captured',statement_timestamp(),
    'years',array(select to_jsonb(y) from (select id,code,start_date,end_date from public.academic_years
      where tenant_id=school order by id) y),
    'classes',array(select to_jsonb(c) from (select id,name,grade_code,academic_year_id from public.classes
      where tenant_id=school and is_active order by id) c),
    'families',array(select to_jsonb(p) from (select id,first_name,last_name,display_name,primary_phone,address,occupation,deleted_at
      from public.parents where tenant_id=school order by id) p),
    'students',array(select to_jsonb(s) from (select id,parent_id,first_name,last_name,display_name,class_id,grade_level_code,deleted_at
      from public.students where tenant_id=school order by id) s),
    'payments',array(select to_jsonb(p) from (select id,parent_id,amount,method,status,receipt_number,collected_at,academic_year_id
      from public.payments where tenant_id=school order by id) p),
    'ledger',array(select to_jsonb(e) from (select id,parent_id,student_id,account_id,category,entry_type,amount,method,
      receipt_number,payment_status,reverses_id,at,source_type,source_id from public.ledger_entries where tenant_id=school order by id) e),
    'installments',array(select to_jsonb(i) from (select id,parent_id,student_id,category,label,tranche_number,
      amount_due,amount_paid,amount_pending,due_date,paid_date,status,academic_year_id
      from public.installments where tenant_id=school order by id) i),
    'allocations',array(select to_jsonb(a) from (select id,payment_id,installment_id,allocated_amount,academic_year_id
      from public.payment_allocations where tenant_id=school order by id) a)
  );
end $$;
revoke all on function public.workstation_snapshot() from public,anon;
grant execute on function public.workstation_snapshot() to authenticated;
