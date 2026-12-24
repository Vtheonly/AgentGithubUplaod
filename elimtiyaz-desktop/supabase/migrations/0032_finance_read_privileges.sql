-- T-661. Remove both inherited PUBLIC execution and explicit platform
-- grants. Preserve the existing role, tenant and workbook guards in 0031.
revoke execute on function
  public.read_payments_collection(),
  public.read_ledger_entries_collection(),
  public.read_installments_collection(),
  public.read_debt_summary_collection(),
  public.compute_debt_aging_summary(timestamptz),
  public.read_dashboard_kpis(text,date,date,date),
  public.read_dashboard_revenue_by_month(date,date),
  public.read_dashboard_debt_aging(text,date)
from public, anon;

grant execute on function
  public.read_payments_collection(),
  public.read_ledger_entries_collection(),
  public.read_installments_collection(),
  public.read_debt_summary_collection(),
  public.compute_debt_aging_summary(timestamptz),
  public.read_dashboard_kpis(text,date,date,date),
  public.read_dashboard_revenue_by_month(date,date),
  public.read_dashboard_debt_aging(text,date)
to authenticated, service_role;

revoke select on public.payments, public.installments, public.ledger_entries
  from public, anon;
