// Source contracts for the consolidated DDL. The local database suite checks
// the effective catalog after all incremental migrations have run.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const baseline = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), "../../../supabase/migrations/0001_initial_consolidated_schema.sql"),
  "utf8",
);

function definition(prefix: string, end: string): string {
  const start = baseline.indexOf("\n" + prefix);
  const stop = baseline.indexOf(end, start + 1);
  if (start < 0 || stop < 0) throw new Error("Missing schema definition: " + prefix);
  return baseline.slice(start + 1, stop + end.length);
}

export const tableDDL = (name: string) => definition("create table public." + name + " (", "\n);");
export const functionDDL = (name: string) =>
  definition("create or replace function public." + name + "(", "\n$function$\n;");
export const policyDDL = (name: string) => definition("create policy " + name + " on ", "\n;");
