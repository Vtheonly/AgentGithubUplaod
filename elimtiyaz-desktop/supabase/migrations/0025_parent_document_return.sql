-- T-359 F/H, T-663. Restore the portal's own-upload read-back on fresh
-- stacks. Never replace existing policies or expose staff-owned documents.
create function public.own_child_document_path(p_path text) returns boolean
language sql stable security invoker set search_path = '' as $$
  select public.has_role('parent') and p_path ~ '^[^/]+/[^/]+/[^/]+$'
    and split_part(p_path,'/',1) = public.current_tenant_id()::text
    and exists (
      select 1 from public.students s
      join public.parents p on p.id=s.parent_id and p.tenant_id=s.tenant_id
      where s.tenant_id=public.current_tenant_id() and p.auth_user_id=auth.uid()
        and s.deleted_at is null and p.deleted_at is null
        and s.id::text=split_part(p_path,'/',2)
    )
$$;
revoke all on function public.own_child_document_path(text) from public, anon;
grant execute on function public.own_child_document_path(text) to authenticated;

create policy parent_document_own_upload on storage.objects
  for insert to authenticated
  with check (bucket_id='student-documents' and owner_id=auth.uid()::text
    and public.own_child_document_path(name));

create policy parent_document_own_download on storage.objects
  for select to authenticated
  using (bucket_id='student-documents' and owner_id=auth.uid()::text
    and public.own_child_document_path(name));
