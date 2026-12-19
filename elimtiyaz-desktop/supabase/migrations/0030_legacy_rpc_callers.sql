-- T-664 / SEC-119. Retain consolidated bodies and apply 0055 checks per permissions.ts.

create or replace function public.batch_register_family(p_tenant_id uuid, p_parent jsonb, p_students jsonb, p_actor_profile_id uuid, p_activation_code text DEFAULT NULL::text)
 RETURNS TABLE(parent_id uuid, student_ids uuid[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
    v_parent_id uuid;
    v_student_ids uuid[] := '{}';
    v_student_id uuid;
    v_student jsonb;
    v_parent_code text;
    v_student_code text;
    v_seq integer;
    v_activation_code text;
    v_audit_id uuid;
begin
    if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
        if auth.uid() is null or p_tenant_id is null
           or p_tenant_id is distinct from public.current_tenant_id()
           or public.has_any_role(array['super_admin','support_staff']) is not true then
            raise insufficient_privilege;
        end if;
        if p_actor_profile_id is null or p_actor_profile_id is distinct from public.current_user_profile_id() then
            raise insufficient_privilege;
        end if;
    end if;
    -- DRIFT-001 / T-115 (migration 0065): the parent code is CANONICAL and
    -- DETERMINISTIC — FNV-1a of the identity fields, exactly like the
    -- desktop's SupabaseParentRepository and the approve-signup-request EF.
    -- The unique (tenant_id, parent_code) constraint then refuses duplicate
    -- family registrations for the same identity — that refusal IS the
    -- canonical idempotency contract ("the dedup match IS the code").
    if coalesce(btrim(p_parent->>'primary_phone'), '') = ''
       and coalesce(btrim(p_parent->>'display_name'), '') = ''
       and coalesce(btrim(p_parent->>'first_name'), '') = ''
       and coalesce(btrim(p_parent->>'last_name'), '') = '' then
        raise exception 'batch_register_family: parent identity fields required (primary_phone / display_name / first_name / last_name) — the canonical code generator has no random fallback (DRIFT-001, migration 0065)';
    end if;

    v_parent_code := public.fn_deterministic_parent_code(
        extract(year from now())::int,
        p_parent->>'primary_phone',
        p_parent->>'display_name',
        p_parent->>'first_name',
        p_parent->>'last_name'
    );

    -- Insert parent
    insert into public.parents (
        tenant_id, parent_code, first_name, last_name, primary_phone,
        secondary_phone, email, national_id, occupation, address, city,
        postal_code, relationship, notes, is_active, created_at, updated_at
    ) values (
        p_tenant_id, v_parent_code,
        p_parent->>'first_name', p_parent->>'last_name', p_parent->>'primary_phone',
        p_parent->>'secondary_phone', p_parent->>'email', p_parent->>'national_id',
        p_parent->>'occupation', p_parent->>'address', p_parent->>'city',
        p_parent->>'postal_code', p_parent->>'relationship', p_parent->>'notes',
        true, now(), now()
    )
    returning id into v_parent_id;

    -- Insert students (sequential ELV-{year}-{6-digit} — canonical student
    -- format per core/format/id.ts; DRIFT-001's RPC finding targets the
    -- PARENT code, the deterministic-ELV variant belongs to the
    -- sync/import upsert paths).
    for v_student in select * from jsonb_array_elements(p_students)
    loop
        v_seq := nextval('public.student_seq');
        v_student_code := 'ELV-' || extract(year from now())::text || '-' || lpad(v_seq::text, 6, '0');

        insert into public.students (
            tenant_id, parent_id, student_code, first_name, middle_name, last_name,
            date_of_birth, gender, grade_level_id, class_id, enrollment_date,
            enrollment_status, medical_notes, is_active, created_at, updated_at
        ) values (
            p_tenant_id, v_parent_id, v_student_code,
            v_student->>'first_name', v_student->>'middle_name', v_student->>'last_name',
            (v_student->>'date_of_birth')::date,
            v_student->>'gender',
            nullif(v_student->>'grade_level_id', '')::uuid,
            nullif(v_student->>'class_id', '')::uuid,
            current_date, 'enrolled', v_student->>'medical_notes',
            true, now(), now()
        )
        returning id into v_student_id;
        v_student_ids := array_append(v_student_ids, v_student_id);
    end loop;

    -- Issue activation code (or use provided one).
    -- DRIFT-001 / T-115: the DEFAULT is now the canonical DETERMINISTIC code
    -- (same family -> same activation code on retry). Collision fallback:
    -- the 6-digit space can collide across parents in a tenant (~3.7% at
    -- 259 parents); on a collision with a DIFFERENT parent's unbound code,
    -- fall back to the random-with-uniqueness generator (safety first).
    if p_activation_code is not null then
        v_activation_code := p_activation_code;
    else
        v_activation_code := public.fn_deterministic_activation_code(v_parent_code, p_tenant_id);
        if exists (
            select 1 from public.activation_codes ac
             where ac.tenant_id = p_tenant_id
               and ac.code = v_activation_code
               and ac.bound_to_auth_user_id is null
               and ac.parent_id is distinct from v_parent_id
        ) then
            v_activation_code := public.generate_activation_code(p_tenant_id);
        end if;
    end if;

    insert into public.activation_codes (
        tenant_id, code, parent_id, issued_by, issued_at, expires_at
    ) values (
        p_tenant_id, v_activation_code, v_parent_id, p_actor_profile_id, now(), now() + interval '30 days'
    );

    -- Write audit log
    v_audit_id := public.write_audit_log(
        p_tenant_id := p_tenant_id,
        p_action := 'parent.batch_register',
        p_entity_type := 'parent',
        p_entity_id := v_parent_id,
        p_actor_id := p_actor_profile_id,
        p_before_json := null,
        p_after_json := jsonb_build_object('parent_id', v_parent_id, 'student_ids', v_student_ids, 'activation_code', v_activation_code, 'parent_code', v_parent_code, 'code_rule', 'deterministic_fnv1a_0065'),
        p_note := 'Atomic batch registration: parent + ' || cardinality(v_student_ids) || ' students (canonical deterministic parent code, migration 0065)'
    );

    return query select v_parent_id, v_student_ids;
end;
$function$
;
revoke execute on function public.batch_register_family(uuid,jsonb,jsonb,uuid,text) from public, anon;
grant execute on function public.batch_register_family(uuid,jsonb,jsonb,uuid,text) to authenticated, service_role;

create or replace function public.purge_expired_backups(p_tenant_id uuid)
 RETURNS TABLE(archive_id uuid, file_name text, purged_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
    v_archive record;
begin
    if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
        if auth.uid() is null or p_tenant_id is null
           or p_tenant_id is distinct from public.current_tenant_id()
           or public.has_any_role(array['super_admin','financial_officer']) is not true then
            raise insufficient_privilege;
        end if;
    end if;
    -- BKUP-507: the alias `ba` + fully-qualified references resolve the
    -- OUT-parameter/column ambiguity (42702). The OUT parameter names stay
    -- identical — the returned row-key contract is unchanged.
    for v_archive in
        select ba.id, ba.file_name
          from public.backup_archives ba
         where ba.tenant_id = p_tenant_id
           and ba.retention_expires_at < now()
           and ba.status <> 'purged'
    loop
        update public.backup_archives
           set status = 'purged',
               purge_at = now(),
               updated_at = now()
         where id = v_archive.id;

        perform public.write_audit_log(
            p_tenant_id := p_tenant_id,
            p_action := 'backup.purge',
            p_entity_type := 'backup_archive',
            p_entity_id := v_archive.id,
            p_after_json := jsonb_build_object('file_name', v_archive.file_name, 'purged_at', now())
        );

        return query select v_archive.id, v_archive.file_name, now();
    end loop;
end;
$function$
;
revoke execute on function public.purge_expired_backups(uuid) from public, anon;
grant execute on function public.purge_expired_backups(uuid) to authenticated, service_role;
