-- T-612 / AUDIT-512: complete charge reconciliation identity evidence.
-- Extends the existing read_reconcile_inputs reader, preserving its staff
-- gate, tenant resolution, timeout, security attributes and financial legs.
-- Students are minimal identity evidence (id/student_code), tenant-scoped,
-- excluding deleted rows. No financial writes, new grants or RLS changes.
-- 0012 is the next repository slot at d4c93a3; remote catalog intentionally
-- not contacted under the owner's offline-only mandate. Live apply deferred.

create or replace function public.read_reconcile_inputs()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
 set statement_timeout to '30s'
as $function$
declare
    v_tenant uuid;
    v_result jsonb;
begin
    if not public.has_any_role(array['super_admin', 'financial_officer', 'support_staff']) then
        raise exception 'forbidden: financial collections are a staff surface';
    end if;
    v_tenant := public.current_tenant_id();
    if v_tenant is null then
        raise exception 'forbidden: no tenant context';
    end if;

    -- ONE round trip: the three projections in one jsonb object. The
    -- payments/installments legs are the financial collections (the same
    -- audience as read_payments_collection / read_installments_collection);
    -- the parents leg is the summary display-name join. Column-projected —
    -- never `select "*"`; tenant-scoped by construction (current_tenant_id);
    -- UNBOUNDED by design and by RIGHT (an integrity check reads the whole
    -- tenant population — the point of the RPC is that the single jsonb
    -- round trip carries it immune to the per-read 1,000-row cap, the same
    -- read_*_collection contract established in 0123/T-423).
    select jsonb_build_object(
        'payments', coalesce((
            select jsonb_agg(jsonb_build_object(
                    'id', p.id,
                    'amount', p.amount,
                    'status', p.status,
                    'receipt_number', p.receipt_number,
                    'payment_number', p.payment_number,
                    'installment_id', p.installment_id
                ) order by p.id)
              from public.payments p
             where p.tenant_id = v_tenant
        ), '[]'::jsonb),
        'installments', coalesce((
            select jsonb_agg(jsonb_build_object(
                    'id', i.id,
                    'parent_id', i.parent_id,
                    'student_id', i.student_id,
                    'category', i.category,
                    'amount_due', i.amount_due,
                    'amount_paid', i.amount_paid,
                    'label', i.label,
                    'tranche_number', i.tranche_number,
                    'status', i.status
                ) order by i.id)
              from public.installments i
             where i.tenant_id = v_tenant
        ), '[]'::jsonb),
        'students', coalesce((
            select jsonb_agg(jsonb_build_object(
                    'id', s.id,
                    'student_code', s.student_code
                ) order by s.id)
              from public.students s
             where s.tenant_id = v_tenant and s.deleted_at is null
        ), '[]'::jsonb),
        'parents', coalesce((
            select jsonb_agg(jsonb_build_object(
                    'id', par.id,
                    'first_name', par.first_name,
                    'last_name', par.last_name,
                    'display_name', par.display_name
                ) order by par.id)
              from public.parents par
             where par.tenant_id = v_tenant
        ), '[]'::jsonb)
    ) into v_result;

    return v_result;
end;
$function$
;

comment on function public.read_reconcile_inputs() is 'T-612/AUDIT-512: tenant-scoped financial reconciliation projections plus live student identity codes; established staff gate retained.';
