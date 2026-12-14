-- T-661. The original positional call predates the optional cheque and
-- transfer parameters. Replace only that call and preserve dispatcher ACLs,
-- authorization, mutation ordering and the rest of the installed body.
do $migration$
declare
  definition text := pg_get_functiondef('public.sync_apply_batch_v5_internal(jsonb)'::regprocedure);
  prior_call text := $old$perform public.upsert_payment_from_import(
                    v_tenant,
                    public.sync_j(v_payload, 'receiptNumber', 'payment_number'),
                    coalesce(public.sync_j(v_payload, 'parentId', 'parent_id'), ''),
                    public.sync_j(v_payload, 'studentId', 'student_id'),
                    null,
                    public.sync_j(v_payload, 'installmentId', 'installment_id'),
                    coalesce((coalesce(v_payload->>'amount', '0'))::numeric, 0),
                    coalesce(public.sync_j(v_payload, 'method', 'method'), 'cash'),
                    coalesce(public.sync_j(v_payload, 'category', 'category'), 'other'),
                    public.sync_j(v_payload, 'status', 'status'),
                    public.sync_j(v_payload, 'proofUrl', 'proof_path'),
                    nullif(btrim(coalesce(v_payload->>'collectedAt', v_payload->>'collected_at', '')), '')::timestamptz,
                    public.sync_safe_uuid(coalesce(v_payload->>'collectedBy', v_payload->>'collected_by')),
                    public.sync_j(v_payload, 'notes', 'notes')
                );$old$;
  named_call text := $new$perform public.upsert_payment_from_import(
                    p_tenant_id => v_tenant,
                    p_payment_number => public.sync_j(v_payload, 'receiptNumber', 'payment_number'),
                    p_parent_id => coalesce(public.sync_j(v_payload, 'parentId', 'parent_id'), ''),
                    p_student_id => public.sync_j(v_payload, 'studentId', 'student_id'),
                    p_invoice_id => null,
                    p_installment_id => public.sync_j(v_payload, 'installmentId', 'installment_id'),
                    p_amount => coalesce((coalesce(v_payload->>'amount', '0'))::numeric, 0),
                    p_method => coalesce(public.sync_j(v_payload, 'method', 'method'), 'cash'),
                    p_category => coalesce(public.sync_j(v_payload, 'category', 'category'), 'other'),
                    p_status => public.sync_j(v_payload, 'status', 'status'),
                    p_proof_path => public.sync_j(v_payload, 'proofUrl', 'proof_path'),
                    p_collected_at => nullif(btrim(coalesce(v_payload->>'collectedAt', v_payload->>'collected_at', '')), '')::timestamptz,
                    p_collected_by => public.sync_safe_uuid(coalesce(v_payload->>'collectedBy', v_payload->>'collected_by')),
                    p_notes => public.sync_j(v_payload, 'notes', 'notes')
                );$new$;
begin
  if array_length(string_to_array(definition, prior_call), 1) is distinct from 2 then
    raise exception 'Unexpected payment dispatcher definition. Review the installed function before migrating.';
  end if;
  execute replace(definition, prior_call, named_call);
end
$migration$;
