-- T-544 / UPLOAD-105. Use the ticket's RLS for both the gallery and
-- attachment creation. Existing reviewer and delete policies stay intact.
create policy expense_responsible_read on public.expense_tickets
  for select to authenticated using (
    tenant_id = (select public.current_tenant_id())
    and responsible_profile_id = (select public.current_user_profile_id())
    and public.profile_has_staff_role_in_tenant(responsible_profile_id, tenant_id)
  );

create policy expense_participant_attachments on public.expense_attachments
  for select to authenticated using (
    tenant_id = (select public.current_tenant_id())
    and public.profile_has_staff_role_in_tenant((select public.current_user_profile_id()), tenant_id)
    and exists (
      select 1 from public.expense_tickets t
      where t.id = expense_attachments.expense_id and t.tenant_id = expense_attachments.tenant_id
    )
  );

-- The baseline permitted any staff member to append metadata to an
-- unrelated ticket. Require the authorized parent row even without RETURNING.
create policy expense_attachment_ticket_guard on public.expense_attachments
  as restrictive for insert to authenticated with check (
    exists (
      select 1 from public.expense_tickets t
      where t.id = expense_attachments.expense_id and t.tenant_id = expense_attachments.tenant_id
    )
    and (uploaded_by is null or uploaded_by = (select public.current_user_profile_id()))
    and (storage_bucket <> 'expense-receipts' or (
      split_part(storage_path, '/', 1) = tenant_id::text
      and split_part(storage_path, '/', 2) = expense_id::text
      and storage_path ~ '^[^/]+/[^/]+/[^/]+$'
    ))
  );

-- A metadata row must never grant access to a different ticket's object.
-- Match the media-vault tenant/ticket/file path and a visible attachment.
create policy expense_participant_receipt_read on storage.objects
  for select to authenticated using (
    bucket_id = 'expense-receipts'
    and split_part(name, '/', 1) = (select public.current_tenant_id())::text
    and name ~ '^[^/]+/[^/]+/[^/]+$'
    and exists (
      select 1 from public.expense_attachments a
      where a.tenant_id = (select public.current_tenant_id())
        and a.storage_bucket = objects.bucket_id and a.storage_path = objects.name
        and a.expense_id::text = split_part(objects.name, '/', 2)
    )
  );

-- Metadata is created after the upload. Check the ticket before accepting
-- any bytes, without changing the other buckets' insert conditions.
create policy expense_object_ticket_guard on storage.objects
  as restrictive for insert to authenticated with check (
    bucket_id <> 'expense-receipts' or (
      name ~ '^[^/]+/[^/]+/[^/]+$'
      and exists (
        select 1 from public.expense_tickets t
        where t.tenant_id = (select public.current_tenant_id())
          and t.tenant_id::text = split_part(objects.name, '/', 1)
          and t.id::text = split_part(objects.name, '/', 2)
      )
    )
  );
