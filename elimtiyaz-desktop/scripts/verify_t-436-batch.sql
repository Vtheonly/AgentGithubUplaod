-- Synthetic rollback-only acceptance. Use a disposable local stack.
begin;
do $verify$
declare
  school uuid := gen_random_uuid();
  actor uuid := gen_random_uuid();
  profile uuid;
  period uuid;
  rows_written integer;
begin
  insert into public.tenants(id,name,slug) values(school,'Year test','year-'||school::text);
  insert into public.academic_years(tenant_id,code,label,start_date,end_date,term_structure,is_current,is_archived)
    values(school,'2026-2027','Original','2026-09-01','2027-06-30','trimester',true,false) returning id into period;
  insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',now());
  update public.user_profiles set tenant_id=school,status='active' where auth_user_id=actor returning id into profile;
  insert into public.role_assignments(tenant_id,user_profile_id,role_id)
    select school,profile,id from public.roles where code='super_admin';
  perform set_config('request.jwt.claims',json_build_object('role','authenticated','sub',actor)::text,true);
  set local role authenticated;
  select out_installments_written into rows_written from public.register_family_batch(school,
    '{"parent_code":"T436-B","first_name":"Local","last_name":"Trial","primary_phone":"0550000002"}',
    '[{"student_code":"T436-S","first_name":"Local","last_name":"Pupil","enrollment_status":"active","grade_level_code":"1ap"}]',
    '[]',
    '[{"student_ref":0,"category":"tuition","tranche_number":2,"amount_due":54500,"due_date":"2026-12-15","label":"T2","source_type":"bulk_import","source_id":"T436-S:tuition:T2"},
      {"student_ref":0,"category":"tuition","tranche_number":3,"amount_due":65500,"due_date":"2027-03-15","label":"T3","source_type":"bulk_import","source_id":"T436-S:tuition:T3"}]');
  if rows_written is distinct from 2 or (select count(*) from public.installments
       where tenant_id=school and academic_year_id=period) <> 2 then
    raise exception 'Batch did not stamp both tuition dates';
  end if;
  update public.installments set due_date='2027-08-20' where tenant_id=school and tranche_number=2;
  if not exists (select from public.installments where tenant_id=school and academic_year_id=period
      and due_date='2027-08-20' and amount_due=54500) then
    raise exception 'Moving the due date changed a frozen year';
  end if;
  if (public.workstation_state()->>'actor')::uuid is distinct from profile
     or (public.workstation_state()->>'school')::uuid is distinct from school
     or jsonb_array_length(public.workstation_snapshot()->'installments') <> 2 then
    raise exception 'Snapshot owner or rows incorrect';
  end if;
  reset role;
  insert into public.workbook_progress(tenant_id,attempt,digest) values(school,gen_random_uuid(),repeat('1',64));
  set local role authenticated;
  if (public.workstation_state()->>'ready')::boolean is not false then
    raise exception 'Pending generation visible';
  end if;
  begin
    perform public.workstation_snapshot();
    raise exception 'Pending export allowed';
  exception when sqlstate '55000' then null;
  end;
  reset role;
end $verify$;
rollback;
