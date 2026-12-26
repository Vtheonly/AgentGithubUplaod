-- T-532. The existing-class path must enforce the same year and grade
-- contract as re-enrollment (0028), including classes with a null grade_code.
do $migration$
declare
  body text := pg_get_functiondef('public.fn_finalize_class_placements(uuid,text,jsonb,jsonb,jsonb,uuid,text,uuid)'::regprocedure);
  lookup constant text := $old$SELECT c.grade_code, c.filiere_code, c.specialite_code
          INTO v_target_class_grade, v_class_filiere, v_class_specialite
          FROM public.classes c
         WHERE c.id = v_final_target_class_id
           AND c.tenant_id = v_tenant;$old$;
begin
  if array_length(string_to_array(body, lookup),1) <> 2 then
    raise exception 'Unexpected placement class lookup';
  end if;
  execute replace(body, lookup, $new$SELECT l.grade_code, c.filiere_code, c.specialite_code
          INTO v_target_class_grade, v_class_filiere, v_class_specialite
          FROM public.classes c
          JOIN public.academic_levels l ON l.id = c.academic_level_id AND l.tenant_id = c.tenant_id
         WHERE c.id = v_final_target_class_id
           AND c.tenant_id = v_tenant
           AND c.academic_year_id = v_target_year.id
           AND (c.grade_code IS NULL OR c.grade_code = l.grade_code)
         FOR SHARE OF c, l;$new$);
end $migration$;
