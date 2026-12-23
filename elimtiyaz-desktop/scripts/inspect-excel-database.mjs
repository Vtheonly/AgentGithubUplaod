import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp";
import { pg_stat_statements } from "@electric-sql/pglite/contrib/pg_stat_statements";
const root = process.argv[2];
const db = await PGlite.create({
  extensions: { pgcrypto, pg_trgm, btree_gist, uuid_ossp, pg_stat_statements },
  loadDataDir: new Blob([await readFile(resolve(root, "database.tar.gz"))]),
});
await db.exec("begin read only");
try {
  const query = async (sql) => (await db.query(sql)).rows;
  console.log(
    await query(
      "select edition, count(distinct sheet) sheets,count(*) filter(where line is not null) as source_rows from intake.files f join intake.sheets s on f.name=s.file left join intake.source_rows r using(file,sheet) group by edition",
    ),
  );
  console.log(
    await query(
      "select count(*) n, count(*) filter (where (x->>'changed')::boolean) changed from intake.review,lateral jsonb_array_elements(comparison->'overlaps') as x",
    ),
  );
  console.log(
    await query(
      "select f.edition, count(*) payments, count(distinct p.payment_number) receipts, count(l.id) ledger_links from payments p join intake.files f on f.tenant_id=p.tenant_id left join ledger_entries l on l.tenant_id=p.tenant_id and l.student_id=p.student_id and l.parent_id=p.parent_id and l.amount=-p.amount and l.entry_type='payment' and p.payment_number='IMP-'||split_part(l.source_id,':',1)||'-'||(l.metadata->>'field') and l.metadata->>'academicYearId'=p.import_academic_year_id::text group by f.edition",
    ),
  );
  if (process.argv[3]) console.table(await query(process.argv[3]));
} finally {
  await db.exec("rollback");
  await db.close();
}
