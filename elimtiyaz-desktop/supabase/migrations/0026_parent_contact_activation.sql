-- T-406. One ADR-012 pair resolver for activation and explicit portal requests.
-- Only the two security-definer entry points below may supply a profile ID.
create function public.ensure_portal_contact(v_me uuid, v_tenant uuid, p_name text, automatic boolean)
returns public.chat_channels language plpgsql security definer set search_path = '' as $$
declare
    v_admin uuid;
    v_a uuid;
    v_b uuid;
    v_code text;
    v_ch public.chat_channels;
    created boolean;
begin
    -- Resolve the Administrator: the tenant's oldest ACTIVE super_admin,
    -- falling back to the oldest ACTIVE support_staff.
    select up.id into v_admin
      from public.user_profiles up
      join public.role_assignments ra on ra.user_profile_id = up.id and ra.revoked_at is null
      join public.roles r on r.id = ra.role_id
     where r.code = 'super_admin'
       and (ra.tenant_id = v_tenant or ra.tenant_id is null)
       and up.status = 'active' and up.tenant_id = v_tenant
     order by up.created_at, up.id
     limit 1;

    if v_admin is null then
        select up.id into v_admin
          from public.user_profiles up
          join public.role_assignments ra on ra.user_profile_id = up.id and ra.revoked_at is null
          join public.roles r on r.id = ra.role_id
         where r.code = 'support_staff'
           and (ra.tenant_id = v_tenant or ra.tenant_id is null)
           and up.status = 'active' and up.tenant_id = v_tenant
         order by up.created_at, up.id
         limit 1;
    end if;

    if v_admin is null then
        if automatic then return null; end if;
        raise exception 'open_parent_admin_channel: no active administrator account found for this tenant (create the super_admin account first)'
            using errcode = '02000';
    end if;
    if v_admin = v_me then
        raise exception 'open_parent_admin_channel: the administrator cannot open a channel with themselves'
            using errcode = '22023';
    end if;

    -- Deterministic idempotent DM code — the SAME pair algorithm as 0061's
    -- create_direct_channel, so the channel a user opens here is the very
    -- channel the staff side's openParentChannel/create_direct_channel
    -- would resolve to for the same pair (one conversation per pair).
    v_a := least(v_me, v_admin);
    v_b := greatest(v_me, v_admin);
    v_code := 'DM-' || v_a || '-' || v_b;

    insert into public.chat_channels (
        tenant_id, code, name, channel_type, member_ids, created_by, description
    ) values (
        v_tenant, v_code,
        coalesce(nullif(btrim(p_name), ''), 'Administration'),
        'direct', array[v_a, v_b], v_me,
        'User (parent/student) to administration channel (0067, ADR-012; student eligibility added by 0116, T-413)'
    )
    on conflict (tenant_id, code) do nothing
    returning * into v_ch;

    created := found;
    if not created then
        -- Already exists (idempotent re-open by either member of the pair).
        select * into v_ch
          from public.chat_channels
         where tenant_id = v_tenant and code = v_code;
    end if;

    if v_ch.id is null or v_ch.scope <> 'portal' or v_ch.channel_type <> 'direct'
       or cardinality(v_ch.member_ids) <> 2 or not (v_ch.member_ids @> array[v_a,v_b]) then
        raise exception 'open_parent_admin_channel: invalid administration channel'
            using errcode = '22023';
    end if;


    if created then
        insert into public.audit_logs(tenant_id, action, entity_type, entity_id, actor_id, after_json, note)
        values (v_tenant, 'chat.parent_admin_channel_open', 'chat_channel', v_ch.id,
                case when automatic then null else v_me end, to_jsonb(v_ch),
                case when automatic then 'Portal activation' else 'open_parent_admin_channel' end);
    end if;
    return v_ch;
end;
$$;
revoke all on function public.ensure_portal_contact(uuid,uuid,text,boolean) from public, anon, authenticated, service_role;

create or replace function public.open_parent_admin_channel(p_name text DEFAULT NULL::text)
 RETURNS public.chat_channels
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    v_me     uuid := public.current_user_profile_id();
    v_tenant uuid := public.current_tenant_id();
begin
    if v_me is null then
        raise exception 'open_parent_admin_channel: no user profile for the caller (auth.uid() has no user_profiles row)'
            using errcode = '42501';
    end if;
    if v_tenant is null then
        raise exception 'open_parent_admin_channel: caller has no tenant'
            using errcode = '42501';
    end if;

    -- T-413 / STUDENT-104: the user side of the messenger is for PARENT and
    -- STUDENT accounts (an approved student is a system user who may reach
    -- the Administration — ADR-012's user↔admin scope). Staff keep using
    -- create_direct_channel (0061).
    if not exists (
        select 1
          from public.role_assignments ra
          join public.roles r on r.id = ra.role_id
         where ra.user_profile_id = v_me
           and (ra.tenant_id = v_tenant or ra.tenant_id is null)
           and ra.revoked_at is null
           and r.code in ('parent', 'student')
    ) then
        raise exception 'open_parent_admin_channel: only parent or student accounts may open the administration channel'
            using errcode = '42501';
    end if;
    if public.has_any_role(array['super_admin', 'manager', 'support_staff', 'financial_officer', 'teacher']) then
        raise exception 'open_parent_admin_channel: staff members must use create_direct_channel (0061)'
            using errcode = '42501';
    end if;

    return public.ensure_portal_contact(v_me, v_tenant, p_name, false);
end;
$function$;

-- Binding, approval and role assignment can occur in any order.
create function public.on_parent_contact_activation() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    profile uuid;
    school uuid;
begin
    if tg_table_name = 'parents' then
        if new.auth_user_id is null or not new.is_active or new.deleted_at is not null then return new; end if;
        select id into profile from public.user_profiles
         where auth_user_id = new.auth_user_id and tenant_id = new.tenant_id;
    elsif tg_table_name = 'user_profiles' then
        profile := new.id;
    else
        if new.revoked_at is not null or not exists (
            select 1 from public.roles where id = new.role_id and code = 'parent'
        ) then return new; end if;
        profile := new.user_profile_id;
    end if;

    select u.tenant_id into school
      from public.user_profiles u
      join public.parents p on p.tenant_id = u.tenant_id and p.auth_user_id = u.auth_user_id
      join public.role_assignments ra on ra.user_profile_id = u.id and ra.revoked_at is null
      join public.roles r on r.id = ra.role_id and r.code = 'parent'
     where u.id = profile and u.status = 'active' and p.is_active and p.deleted_at is null
       and (ra.tenant_id = u.tenant_id or ra.tenant_id is null)
       and not public.profile_has_staff_role_in_tenant(u.id, u.tenant_id)
     limit 1;
    if school is not null then
        perform public.ensure_portal_contact(profile, school, null, true);
    end if;
    return new;
end;
$$;
revoke all on function public.on_parent_contact_activation() from public, anon, authenticated, service_role;

create trigger contact_on_binding after insert or update of auth_user_id, is_active, deleted_at, tenant_id
on public.parents for each row execute function public.on_parent_contact_activation();
create trigger contact_on_approval after insert or update of status, tenant_id, auth_user_id
on public.user_profiles for each row execute function public.on_parent_contact_activation();
create trigger contact_on_grant after insert or update of role_id, revoked_at, user_profile_id, tenant_id
on public.role_assignments for each row execute function public.on_parent_contact_activation();
