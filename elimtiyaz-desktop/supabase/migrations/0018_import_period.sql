-- T-660 / ADR-030: the verified ETAT period is neither a collection
-- timestamp nor an allocation. Leave missing historical evidence null.
alter table public.academic_years add constraint academic_years_tenant_identity unique (tenant_id,id);
alter table public.payments add column import_academic_year_id uuid,
  add constraint payments_import_period_fk foreign key (tenant_id,import_academic_year_id)
    references public.academic_years(tenant_id,id);
comment on column public.payments.import_academic_year_id is
  'Explicitly validated workbook period. Never infer from collected_at or use as payment-made year.';

-- Only a unique payment twin with an explicit imported period authorizes
-- a legacy link. Do not rewrite receipt numbers, ledger keys or collection dates.
update public.payments p
set import_academic_year_id = y.id
from public.ledger_entries l
join public.academic_years y on y.tenant_id = l.tenant_id
  and y.id::text = l.metadata->>'academicYearId'
where p.import_academic_year_id is null
  and l.tenant_id = p.tenant_id and l.parent_id = p.parent_id and l.student_id = p.student_id
  and l.source_type = 'bulk_import' and l.entry_type = 'payment'
  and l.amount = -p.amount and l.category = p.category and l.method = p.method
  and l.payment_status = p.status and l.receipt_number = l.source_id
  and l.source_id = p.student_id::text || ':' || (l.metadata->>'field')
  and p.payment_number = 'IMP-' || p.student_id::text || '-' || (l.metadata->>'field')
  and p.receipt_number = p.payment_number
  and not exists (select from public.ledger_entries other where other.tenant_id=l.tenant_id
    and other.source_type=l.source_type and other.source_id=l.source_id and other.id<>l.id);
