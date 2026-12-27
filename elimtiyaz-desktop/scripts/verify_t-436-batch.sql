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
  -- M4. Real bounce records target entry_number, imported reversals can
  -- target the UUID and older rows can use the dedicated FK.
  insert into public.ledger_entries(tenant_id,parent_id,entry_number,account_id,entry_type,amount,at)
  select school,p.id,'pay-'||v.n,'tuition','payment',-100*v.n,
      '2027-10-01'::timestamptz + v.n * interval '1 day'
  from public.parents p cross join generate_series(1,4) v(n) where p.tenant_id=school;
  insert into public.ledger_entries(tenant_id,parent_id,entry_number,account_id,entry_type,amount,
      reverses_id,reverses_entry_id,description,at)
  select school,e.parent_id,'undo-'||e.entry_number,'tuition','reversal',-e.amount,
    case e.entry_number when 'pay-2' then e.entry_number when 'pay-3' then e.id::text end,
    case when e.entry_number='pay-4' then e.id end,'Local correction','2027-10-09'
  from public.ledger_entries e where e.tenant_id=school and e.entry_number in ('pay-2','pay-3','pay-4');
  if (select entry_date from public.ledger_entries where tenant_id=school and entry_number='pay-1')
      is distinct from '2027-10-02'::timestamptz then
    raise exception 'Implicit current timestamp overwrote an effective payment date';
  end if;
  if not exists (select from public.compute_debt_aging_rows(school,'2028-01-01')
      where subsequent_year_payment_count=1 and subsequent_year_payment_total=100
      and last_payment_at='2027-10-02'::timestamptz and outstanding_amount=120000) then
    raise exception 'Aging still counts a reversal or uses the import date';
  end if;
  set local role authenticated;
  if (select count(*) from jsonb_array_elements(public.workstation_snapshot()->'ledger') u
      join public.ledger_entries src on src.id::text=u->>'reverses_id' and src.tenant_id=school
      where u->>'entry_type'='reversal' and src.entry_type='payment') <> 3 then
    raise exception 'Offline snapshot lost a reversal link';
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
