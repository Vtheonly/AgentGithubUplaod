// Companion to queue-restart.py. Run with the Desktop directory as cwd.
// The browser's only RPC goes over a private pipe to a fresh PGlite instance.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const require = createRequire(root + "/package.json");
const { build } = require("esbuild");
const { bootAndApply } = await import(pathToFileURL(root + "/scripts/schema-test/local-pg.mjs"));

// Exercise the actual service, wire format, batch dispatcher and IDB store.
// Pause the RPC response so the driver can crash the renderer after SQL commits.
const result = await build({
  stdin: {
    contents: `
      import { SyncService } from "./src/infrastructure/sync/sync-service";
      import { defaultBatchPushHandler, defaultPushHandler } from "./src/infrastructure/sync/default-push-handler";
      window.openOperator = async (actor, school) => {
        const identity = window.identity = { actor, school };
        window.sent = [];
        window.isOnline = false;
        const detector = {
          start() {}, stop() {}, subscribe() { return () => undefined; },
          getState() { return { online: window.isOnline }; }
        };
        const service = window.service = new SyncService({
          actorId: () => identity.actor,
          tenantId: () => identity.school,
          isSupabaseConfigured: () => true,
          isMockMode: () => false,
          autoStart: false,
          push: defaultPushHandler,
          pushBatch: defaultBatchPushHandler,
          onlineDetector: detector,
        });
        await service.start();
        if (service.getSnapshot().queueUsingFallback) throw new Error("Expected IndexedDB");
      };
    `,
    resolveDir: root,
    loader: "ts",
  },
  define: { "import.meta.env": "{}", "process.env.NODE_ENV": '"production"' },
  platform: "browser",
  format: "iife",
  bundle: true,
  minify: true,
  write: false,
  plugins: [{
    name: "disposable-batch-wire",
    setup(builder) {
      builder.onResolve({ filter: /backend-access$/ }, args =>
        args.importer.endsWith("/sync/default-push-handler.ts")
          ? { path: "client", namespace: "test" } : null);
      builder.onLoad({ filter: /.*/, namespace: "test" }, () => ({
        contents: `
          export function getSupabaseClient() {
            return { async rpc(name, params) {
              if (name !== "sync_apply_batch") throw Error("Unexpected call");
              window.sent.push(params.p_mutations);
              return new Promise(resolve => {
                window.ack = data => resolve({ status: 200, data, error: null });
              });
            }};
          }`,
      }));
    },
  }],
});
writeFileSync(process.argv[2], result.outputFiles[0].contents, { flag: "wx", mode: 0o600 });

const { db } = await bootAndApply();
const query = (sql, args = []) => db.query(sql, args).then(r => r.rows);
const school = randomUUID();
const actor = randomUUID();
try {
  await query("reset role");
  await query("insert into tenants(id,name,slug) values($1,'Test school',$2)", [school, "test-" + school]);
  await query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())",
    [actor, actor + "@example.invalid"]);
  const [profile] = await query(
    "update user_profiles set tenant_id=$1,status='active' where auth_user_id=$2 returning id", [school, actor]);
  await query("insert into role_assignments(tenant_id,user_profile_id,role_id) select $1,$2,id from roles where code='super_admin'",
    [school, profile.id]);
  await query("set role authenticated");
  await query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ role: "authenticated", sub: actor })]);
  console.log(JSON.stringify({ actor, school }));

  for await (const line of createInterface({ input: process.stdin })) {
    const batch = JSON.parse(line);
    assert(batch.length > 0 && batch.length <= 50);
    for (const row of batch) {
      assert.equal(row.actor_id, actor);
      assert.equal(row.tenant_id, school);
      assert.equal(row.entity, "parent");
      assert(row.import_run_id);
    }
    // No wrapping test transaction. The writer is killed after commit and
    // before the result reaches the IndexedDB acknowledgement transaction.
    const [{ applied }] = await query("select sync_apply_batch($1::jsonb) applied", [JSON.stringify(batch)]);
    assert.deepEqual(applied.map(x => x.id).sort(), batch.map(x => x.id).sort());
    assert(applied.every(x => x.status === "synced"));
    const [totals] = await query(`select
      (select count(*)::int from sync_queue where tenant_id=current_tenant_id() and status='synced') as synced,
      (select count(*)::int from parents where tenant_id=current_tenant_id()) as families`);
    console.log(JSON.stringify({ ...totals, applied }));
  }
} finally {
  await db.close();
}
