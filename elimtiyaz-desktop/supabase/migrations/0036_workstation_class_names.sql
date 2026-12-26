-- Classes created during re-enrollment can have only a code and level.
-- Keep exactly the same snapshot keys and the existing invoker/RLS scope.
do $migration$
declare
  body text := pg_get_functiondef('public.workstation_snapshot()'::regprocedure);
  lookup constant text := $old$select id,name,grade_code,academic_year_id from public.classes
      where tenant_id=school and is_active order by id$old$;
begin
  if array_length(string_to_array(body, lookup),1) <> 2 then
    raise exception 'Unexpected workstation class projection';
  end if;
  execute replace(body, lookup, $new$select k.id,coalesce(nullif(btrim(k.name),''),k.code) as name,
      coalesce(k.grade_code,l.grade_code) as grade_code,k.academic_year_id
      from public.classes k left join public.academic_levels l
      on l.id=k.academic_level_id and l.tenant_id=k.tenant_id
      where k.tenant_id=school and k.is_active order by k.id$new$);
end $migration$;
