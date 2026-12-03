-- T-612/AUDIT-512: run as a seeded financial staff caller with JWT claims.
-- Read-only verification, reusable against any local fixture population.
BEGIN;
WITH inputs AS (SELECT public.read_reconcile_inputs() AS data)
SELECT 'student-count-complete' AS check_name,
       jsonb_array_length(data->'students') = (
         SELECT count(*) FROM public.students
          WHERE tenant_id=public.current_tenant_id() AND deleted_at IS NULL
       ) AS passed FROM inputs
UNION ALL
SELECT 'minimal-identity-projection', NOT EXISTS (
  SELECT 1 FROM inputs, jsonb_array_elements(data->'students') s
  WHERE (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(s) k)
      <> ARRAY['id','student_code']::text[]
)
UNION ALL
SELECT 'existing-financial-legs-preserved',
       data ?& ARRAY['payments','installments','parents','students'] FROM inputs;
ROLLBACK;
