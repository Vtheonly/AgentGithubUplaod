-- T-660. The canonical debt-aging SQL resolves each text ledger source_id
-- against payments.id::text. The UUID primary key cannot serve that expression.
-- Keep the text comparison because imported sources need not be UUIDs.
-- Include the tenant and saved year for the full attribution lookup.
create index if not exists ix_payments_aging_source
  on public.payments ((id::text)) include (tenant_id, academic_year_id);
