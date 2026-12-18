// Only the disposable CLI stack. Python passes ephemeral keys on stdin.
// CI must never print API errors, tokens, row bodies or storage paths.
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

const url = "http://127.0.0.1:54321";
const { anon, service, families, workers } = JSON.parse(readFileSync(0, "utf8"));
const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
const readers = families.map(({ token }) => createClient(url, anon, { accessToken: async () => token }));
const topics = ["payments", "installments", "ledger_entries", "notifications", "chat_messages", "homework"];
const seen = readers.map(() => Object.fromEntries(topics.map(topic => [topic, []])));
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
  stage = "expense fixture";
  const tenant = families[0].tenant;
  const category = randomUUID(), ticket = randomUUID();
  const staff = workers.map(({ token }) => createClient(url, anon, { accessToken: async () => token }));
  assert.ifError((await admin.from("expense_categories").insert({
    id: category, tenant_id: tenant, code: "other", label_fr: "Test",
  })).error);
  assert.ifError((await admin.from("expense_tickets").insert({
    id: ticket, tenant_id: tenant, ticket_number: "E1", title: "Test", description: "Test",
    category_id: category, requested_amount: 100, justification: "Test", urgency: "medium",
    submitted_by: workers[0].profile, responsible_profile_id: workers[1].profile,
  })).error);
  const proof = Buffer.from("%PDF-1.4\nlocal-test\n%%EOF");
  const bucket = "expense-receipts";
  for (const [i, actor] of staff.entries()) {
    stage = "expense upload";
    const path = tenant + "/" + ticket + "/" + i + ".pdf";
    const upload = await actor.storage.from(bucket).upload(path, proof, { contentType: "application/pdf" });
    if (i === 2) {
      assert.equal(upload.data, null);
      assert.equal(Number(upload.error?.statusCode ?? upload.error?.status), 403);
      continue;
    }
    assert.ifError(upload.error);
    stage = "expense registration";
    assert.ifError((await actor.from("expense_attachments").insert({
      tenant_id: tenant, expense_id: ticket, storage_path: path, file_name: "test.pdf",
      mime_type: "application/pdf", size_bytes: proof.length, uploaded_by: workers[i].profile,
    }).select("id").single()).error);
    stage = "expense signed access";
    for (const [j, viewer] of staff.entries()) {
      const signed = await viewer.storage.from(bucket).createSignedUrl(path, 60);
      const download = await viewer.storage.from(bucket).download(path);
      if (j === 2) {
        assert.ok(signed.error && !signed.data);
        assert.ok(download.error && !download.data);
      } else {
        assert.ifError(signed.error);
        assert.ok(signed.data.signedUrl);
        assert.ifError(download.error);
        assert.deepEqual(Buffer.from(await download.data.arrayBuffer()), proof);
      }
    }
  }
  stage = "activated contact";
  const contacts = await Promise.all(readers.map(async (reader, i) => {
    const { data, error } = await reader.from("chat_channels").select("id,member_ids")
      .eq("scope", "portal").eq("channel_type", "direct").single();
    assert.ifError(error);
    assert.equal(data.member_ids.length, 2);
    assert.ok(data.member_ids.includes(families[i].profile));
    return { channel_id: data.id, author_id: data.member_ids.find(id => id !== families[i].profile) };
  }));
  stage = "subscription";
  await Promise.all(readers.map(async (reader, i) => {
    await reader.realtime.setAuth(families[i].token);
    // Five private topics must be isolated by RLS alone. T-615 gives
    // homework tenant-wide reads, so mirror useHomeworkRealtime there.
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
      const channel = reader.channel("local-" + randomUUID())
        .on("system", {}, payload => {
          if (payload.extension !== "postgres_changes") return;
          if (payload.status === "ok") {
            registered = true;
            ready();
          } else if (payload.status === "error") {
            disconnected = true;
            reject();
          }
        });
      for (const table of topics) {
        const options = { event: "INSERT", schema: "public", table };
        if (table === "homework") options.filter = "class_id=eq." + families[i].section;
        channel.on("postgres_changes", options,
          row => seen[i][table].push(row.new.id));
      }
      channel.subscribe(status => {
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
  const rows = families.map(({ tenant, parent, child, profile }, i) => {
    const base = () => ({ id: randomUUID(), tenant_id: tenant });
    const student = () => ({ ...base(), parent_id: parent, student_id: child });
    return {
      payments: { ...student(), payment_number: randomUUID(), amount: 100, method: "cash", status: "paid" },
      installments: { ...student(), amount_due: 100, due_date: "2027-01-01" },
      ledger_entries: { ...student(), entry_number: randomUUID(), account_id: "tuition", entry_type: "charge", amount: 100 },
      notifications: { ...base(), kind: "info", title: "Test", target_user_id: profile },
      chat_messages: { ...base(), ...contacts[i], body: "Test" },
      homework: {
        ...base(), class_id: families[i].section, subject_id: families[i].subject,
        teacher_id: randomUUID(), teacher_name: "Test", subject_name: "Test",
        title: "Test", description: "Test", due_date: "2027-01-02", academic_year: "2026-2027",
      },
    };
  });
  const label = table => table.replaceAll("_", " ");
  for (const table of topics) {
    stage = label(table) + " insert";
    assert.ifError((await admin.from(table).insert(rows.map(row => row[table]))).error);
  }
  stage = "homework school boundary";
  await Promise.all(readers.map(async (reader, i) => {
    const { data, error } = await reader.from("homework").select("id");
    assert.ifError(error);
    const schoolRows = rows.filter(row => row.homework.tenant_id === families[i].tenant);
    assert.deepEqual(data.map(row => row.id).sort(), schoolRows.map(row => row.homework.id).sort());
  }));
  // MSG-200 and MSG-201 each fan out to one recipient here. Resolve
  // the generated IDs independently and require all three notices.
  const expected = await Promise.all(rows.map(async (row, i) => {
    const ids = Object.fromEntries(topics.map(table => [table, [row[table].id]]));
    for (const [kind, link, author] of [
      ["chat_channel", row.chat_messages.channel_id, row.chat_messages.author_id],
      ["homework", row.homework.id, row.homework.teacher_id],
    ]) {
      stage = label(kind) + " notification readback";
      const { data, error } = await admin.from("notifications")
        .select("id,target_user_id,tenant_id,created_by")
        .eq("link_entity_type", kind).eq("link_entity_id", link).single();
      assert.ifError(error);
      assert.equal(data.tenant_id, families[i].tenant);
      assert.equal(data.target_user_id, families[i].profile);
      assert.equal(data.created_by, author);
      assert.ok(!ids.notifications.includes(data.id));
      ids.notifications.push(data.id);
    }
    return ids;
  }));
  const missing = () => seen.some((events, i) =>
    topics.some(table => events[table].length < expected[i][table].length));
  for (let n = 0; n < 150 && missing(); n++) await sleep(200);
  await sleep(2000);
  stage = "disconnected";
  assert.equal(disconnected, false);
  seen.forEach((events, i) => {
    for (const table of topics) {
      stage = (events[table].length ? "unexpected " : "missing ") + label(table) + " event";
      assert.deepEqual(events[table].slice().sort(), expected[i][table].slice().sort());
    }
  });
  console.log("PASS");
} catch {
  console.log("Failed local " + stage);
  process.exitCode = 1;
} finally {
  await Promise.all(readers.map(reader => reader.removeAllChannels()));
}
