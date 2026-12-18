// Only the disposable CLI stack. Python passes ephemeral keys on stdin.
// CI must never print API errors, tokens, row bodies or storage paths.
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

const url = "http://127.0.0.1:54321";
const { anon, service, families } = JSON.parse(readFileSync(0, "utf8"));
const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
const readers = families.map(({ token }) => createClient(url, anon, { accessToken: async () => token }));
const seen = readers.map(() => []);
let stage = "storage";
let disconnected = false;
try {
  const paths = families.map(f => f.tenant + "/" + f.child + "/test.pdf");
  for (const bucket of ["attendance-justifications", "student-documents"]) {
    const documents = bucket === "student-documents";
    for (const [i, path] of paths.entries()) {
      const bytes = Buffer.from("%PDF-1.4\nlocal-test-" + i + "\n%%EOF");
      const options = { contentType: "application/pdf", upsert: false };
      stage = documents ? "parent upload" : "attendance upload";
      const writer = documents ? readers[i] : admin;
      const upload = await writer.storage.from(bucket).upload(path, bytes, options);
      assert.ifError(upload.error);
      for (const [j, reader] of readers.entries()) {
        stage = documents ? "document download" : "attendance download";
        const { data, error } = await reader.storage.from(bucket).download(path);
        if (i === j) {
          assert.ifError(error);
          assert.deepEqual(Buffer.from(await data.arrayBuffer()), bytes);
        } else {
          assert.equal(data, null);
          assert.ok([400, 403, 404].includes(Number(error?.status ?? error?.statusCode)));
          if (documents) {
            stage = "foreign upload refusal";
            const denied = await reader.storage.from(bucket).upload(path + ".foreign.pdf", bytes, options);
            assert.equal(denied.data, null);
            assert.equal(Number(denied.error?.statusCode ?? denied.error?.status), 403);
          }
        }
      }
    }
  }
  stage = "subscription";
  await Promise.all(readers.map(async (reader, i) => {
    await reader.realtime.setAuth(families[i].token);
    // Deliberately omit client filters so RLS alone must isolate events.
    await new Promise((resolve, reject) => {
      // A channel join can precede the postgres_changes registration.
      // Wait for both acknowledgements before creating any payment.
      let joined = false;
      let registered = false;
      const timer = setTimeout(reject, 35000);
      const ready = () => {
        if (joined && registered) {
          clearTimeout(timer);
          resolve();
        }
      };
      reader.channel("local-" + randomUUID())
        .on("system", {}, payload => {
          if (payload.extension !== "postgres_changes") return;
          if (payload.status === "ok") {
            registered = true;
            ready();
          } else if (payload.status === "error") {
            disconnected = true;
            reject();
          }
        })
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "payments" },
          row => seen[i].push(row.new.id))
        .subscribe(status => {
          if (status === "SUBSCRIBED") {
            joined = true;
            ready();
          } else if (["CHANNEL_ERROR", "CLOSED", "TIMED_OUT"].includes(status)) {
            clearTimeout(timer);
            disconnected = true;
            reject();
          }
        });
    });
  }));
  stage = "payment insert";
  const payments = families.map(({ tenant, parent, child }) => ({
    id: randomUUID(), tenant_id: tenant, parent_id: parent, student_id: child,
    payment_number: randomUUID(), amount: 100, method: "cash", status: "paid",
  }));
  assert.ifError((await admin.from("payments").insert(payments)).error);
  stage = "event isolation";
  for (let n = 0; n < 150 && seen.some(events => !events.length); n++) await sleep(200);
  await sleep(2000);
  stage = disconnected ? "disconnected" : seen.some(events => !events.length)
    ? "missing payment event" : "unexpected payment event";
  assert.equal(disconnected, false);
  seen.forEach((events, i) => assert.deepEqual(events, [payments[i].id]));
  console.log("PASS");
} catch {
  console.log("Failed local " + stage);
  process.exitCode = 1;
} finally {
  await Promise.all(readers.map(reader => reader.removeAllChannels()));
}
