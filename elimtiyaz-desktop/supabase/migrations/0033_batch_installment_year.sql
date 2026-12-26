-- T-436 DATA-056 M5. Only change the batch INSERT. Keep the existing
-- authorization, identity, idempotency and grants. Never re-date old debt.
do $migration$
declare
  body text := pg_get_functiondef('public.register_family_batch(uuid,jsonb,jsonb,jsonb,jsonb)'::regprocedure);
  columns_anchor constant text := E'is_custom_schedule, custom_schedule_note, source_type, source_id,\n      updated_at';
  values_anchor constant text := E'r.source_id,\n      now()\n      FROM jsonb_to_recordset(p_installments)';
begin
  if array_length(string_to_array(body, columns_anchor),1) <> 2
     or array_length(string_to_array(body, values_anchor),1) <> 2 then
    raise exception 'Unexpected batch registration function';
  end if;
  body := replace(body, columns_anchor, replace(columns_anchor, 'updated_at', 'academic_year_id, updated_at'));
  execute replace(body, values_anchor, replace(values_anchor, 'now()',
    $expr$public.resolve_academic_year_id_for_date(nullif(trim(r.due_date),'')::date, p_tenant_id), now()$expr$));
end $migration$;
