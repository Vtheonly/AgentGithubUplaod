/** T-644/T-645/T-646 / AUDIT-514/515/516: actual Chromium acceptance, no remote traffic.
 * node --import tsx scripts/verify_t644_browser.mjs
 * Requires Playwright (or PLAYWRIGHT_MODULE=<module path>) and Chromium
 * (CHROMIUM_EXECUTABLE, default /usr/bin/chromium). Uses the real workbook
 * and the existing G-DETECT import harness, not a second detector.
 * A labelled, planted duplicate exercises review controls; it is NOT a
 * claim that the original workbook contains a duplicate.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.resolve(process.env.T644_EVIDENCE_DIR ?? path.join(root, "test-reports/t644-browser"));
fs.mkdirSync(output, { recursive: true });
fs.mkdirSync(path.join(root, "work"), { recursive: true });
const scratch = fs.mkdtempSync(path.join(root, "work/t644-browser-"));
let browser;
let server;
const originalUseSupabase = process.env.VITE_USE_SUPABASE;
process.env.VITE_USE_SUPABASE = "false"; // This loopback fixture server is explicitly offline.
try {
  // The existing Vitest helper resolves the repository workbook via __dirname.
  globalThis.__dirname = path.join(root, "src/tests/_helpers");
  const { importWorkbookAlone, NEW_XLSX_PATH } = await import("../src/tests/_helpers/g-detect-bundle.ts");
  assert.ok(NEW_XLSX_PATH, "Real workbook is required; never silently skip");
  const b = await importWorkbookAlone(NEW_XLSX_PATH);
  const props = {
    payments: [...b.payments.rows.values()], installments: [...b.installments.rows.values()],
    ledgerEntries: b.ledger.rows, paymentAllocations: [], debtSummaries: [],
    parents: [...b.parents.rows.values()], students: [...b.students.rows.values()],
  };
  assert.equal(props.payments.length, 2198);
  assert.equal(props.installments.length, 5956);
  assert.equal(props.students.length, 1137);
  fs.writeFileSync(path.join(scratch, "input.json"), JSON.stringify(props));
  fs.writeFileSync(path.join(scratch, "index.html"), '<!doctype html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><main id="root"></main><script type="module" src="./harness.tsx"></script></body></html>');
  fs.writeFileSync(path.join(scratch, "harness.tsx"), `
import React, {useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {WebhookDiagnosticsCard} from '../../src/features/financials/webhook-diagnostics-card';
import {PaymentDetailDrawer} from '../../src/features/financials/payment-detail-drawer';
import {RepositoryProvider, mockRepositories} from '../../src/app/providers/repository-provider';
import {AuthProvider} from '../../src/app/providers/auth-provider';
import {ToastProvider} from '../../src/app/providers/toast-provider';
import {PersonNavigationProvider} from '../../src/shared/navigation/person-navigation-context';
import {MemoryRouter} from 'react-router-dom';
import {SubjectBehavior} from '../../src/infrastructure/mock/subject-behavior';
import '../../src/i18n/i18n';
import {MockPaymentConflictReviewRepository} from '../../src/infrastructure/mock/repositories/payment-conflict-review-repository';
import {paymentConflictEvidenceHash} from '../../src/domain/repository/payment-conflict-review-repository';
import {runWebhookDiagnostics} from '../../src/domain/calc/payment/webhook-diagnostics';
import data from './input.json';
import '../../src/index.css';
if(new URLSearchParams(location.search).has('plant')) data.payments.push({...data.payments[0],id:'t644-planted-duplicate',notes:'Contrôle local du second paiement'});
const repo=new MockPaymentConflictReviewRepository();
const originalShared=runWebhookDiagnostics({...data,allocations:[]}).findings.find(f=>f.id.startsWith('duplicate_event:dup-receipt:'));
window.__expectedSharedHash=originalShared ? paymentConflictEvidenceHash(originalShared) : null;
window.__financialBefore=JSON.stringify(data);
window.__financialNow=()=>JSON.stringify(data);
window.__saveMode='throw'; window.__saveCalls=0; window.__reviewCount=()=>repo.observe().get().length;
window.__openedPaymentIds=[]; window.__drawerReads=[];
const observable=value=>new SubjectBehavior(value);
const inspectionRepos={...mockRepositories,
 payments:Object.assign(Object.create(mockRepositories.payments),{
  observeById:id=>{window.__drawerReads.push(id);return observable(data.payments.find(p=>p.id===id)??null);},
  observeByParent:id=>observable(data.payments.filter(p=>p.parentId===id)),
  allocationsForPayment:async()=>({ok:true,value:[]}),
 }),
 parents:Object.assign(Object.create(mockRepositories.parents),{observe:()=>observable(data.parents)}),
 students:Object.assign(Object.create(mockRepositories.students),{observe:()=>observable(data.students)}),
 ledger:Object.assign(Object.create(mockRepositories.ledger),{observeByParent:id=>observable(data.ledgerEntries.filter(e=>e.parentId===id))}),
 installments:Object.assign(Object.create(mockRepositories.installments),{observeByParent:id=>observable(data.installments.filter(i=>i.parentId===id))}),
 academicYears:Object.assign(Object.create(mockRepositories.academicYears),{observeAll:()=>observable([])}),
};
function Harness(){
 const [reviews,setReviews]=useState([]);
 const [paymentId,setPaymentId]=useState(null);
 useEffect(()=>repo.observe().subscribe(setReviews),[]);
 return <div className="p-6 bg-background min-h-screen text-foreground"><WebhookDiagnosticsCard {...data} conflictReviews={reviews} onOpenParent={()=>{}} onOpenPayment={id=>{window.__openedPaymentIds.push(id);setPaymentId(id);}} onResolveConflictFinding={async(f,resolution,note)=>{
  window.__saveCalls++; window.__submitted={resolution,note}; window.__submittedHash=paymentConflictEvidenceHash(f);
  await new Promise(r=>setTimeout(r,1000));
  if(window.__saveMode==='throw')throw new Error('T644 simulated transport failure');
  if(window.__saveMode==='false')return false;
  const result=await repo.saveReview({tenantId:'test-tenant',findingKey:f.id,origin:'auditor',conflictClass:f.category,resolution,evidenceHash:paymentConflictEvidenceHash(f),paymentIds:[],note,resolvedBy:'local-reviewer',resolvedByName:'Examen local'});
  return result.ok;
 }}/><PaymentDetailDrawer paymentId={paymentId} open={paymentId!==null} onOpenChange={open=>{if(!open)setPaymentId(null);}}/></div>;
}
createRoot(document.getElementById('root')).render(<RepositoryProvider repositories={inspectionRepos}><AuthProvider><ToastProvider><MemoryRouter><PersonNavigationProvider><Harness/></PersonNavigationProvider></MemoryRouter></ToastProvider></AuthProvider></RepositoryProvider>);
`);
  // Same hermetic infrastructure contract as Vitest: no factory/remote backend.
  server = await createServer({ root, configFile: path.join(root, "vite.config.ts"), envPrefix: ["VITE_TEST_"], define: { "import.meta.env.VITEST": true }, server: { host: "127.0.0.1", port: 4173, strictPort: true } });
  await server.listen();
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE ?? "/usr/bin/chromium", headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const pageErrors = [];
  const blockedRequests = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "127.0.0.1") return route.continue();
    blockedRequests.push(url.origin + url.pathname);
    return route.abort();
  });
  const url = `http://127.0.0.1:4173/work/${path.basename(scratch)}/index.html`;
  await page.goto(url);
  await page.getByTestId("webhook-diagnostics-card").waitFor();
  const census = await page.getByTestId("webhook-diagnostics-actionable-count").innerText();
  assert.match(census, /^2 constat/);
  assert.match(await page.getByTestId("webhook-chip-unverified").innerText(), /742/);
  const viewports = [];
  for (const width of [1024, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflow, 0, `Document overflow at ${width}px`);
    viewports.push({ width, overflow });
    await page.screenshot({ path: path.join(output, `workbook-${width}.png`), fullPage: true });
  }
  await page.getByTestId("webhook-diagnostics-next").click();
  assert.match(await page.getByTestId("webhook-diagnostics-pagination").innerText(), /9–16/);
  await page.getByTestId("webhook-diagnostics-search").fill("OUAGED");
  assert.ok(await page.locator('[data-testid^="webhook-finding-"]').count());
  await page.getByTestId("webhook-diagnostics-search").fill("");
  await page.goto(`${url}?plant`);
  await page.getByTestId("webhook-diagnostics-card").waitFor();
  const evidence = page.locator('[data-testid^="webhook-finding-evidence-duplicate_event:dup-receipt:"]').first();
  await evidence.click();
  // T-645: assert actual visible text, not textContent (closed details are hidden).
  const findingRow = evidence.locator("xpath=ancestor::tbody");
  const clerkText = await findingRow.innerText();
  assert.match(clerkText, /Référence de reçu partagée par 2 paiements/);
  for (const raw of [props.payments[0].id, props.payments[0].receiptNumber, "t644-planted-duplicate", "createdAt", "cash", "paid"]) {
    assert.ok(!clerkText.includes(raw), `Technical value visible outside support: ${raw}`);
  }
  for (const width of [1024, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, `Expanded shared-receipt overflow at ${width}px`);
    await page.screenshot({ path: path.join(output, `shared-receipt-${width}.png`), fullPage: true });
  }
  await page.getByTestId("webhook-diagnostics-search").fill("Référence de reçu partagée");
  assert.equal(await evidence.count(), 1);
  await page.getByTestId("webhook-diagnostics-search").fill("");
  const support = findingRow.locator("details");
  assert.equal(await support.getAttribute("open"), null);
  await support.locator("summary").click();
  assert.ok((await support.innerText()).includes(props.payments[0].id));
  assert.ok((await support.innerText()).includes(props.payments[0].receiptNumber));
  await support.locator("summary").click();
  // T-646: open BOTH exact records in the REAL drawer, including equal receipt/amount twins.
  await page.getByTestId("webhook-diagnostics-search").fill("Référence de reçu partagée");
  const comparisonPage = await page.getByTestId("webhook-diagnostics-pagination").innerText();
  const findingId = (await evidence.getAttribute("data-testid")).replace("webhook-finding-evidence-", "");
  for (const id of [props.payments[0].id, "t644-planted-duplicate"]) {
    await page.getByTestId(`webhook-finding-open-${findingId}-${id}`).click();
    const detail = page.getByRole("dialog");
    await detail.waitFor();
    assert.ok((await detail.getByRole("heading").first().innerText()).includes(props.payments[0].receiptNumber));
    assert.equal(await page.evaluate(() => window.__drawerReads.filter(Boolean).at(-1)), id);
    if (id === "t644-planted-duplicate") assert.ok((await detail.innerText()).includes("Contrôle local du second paiement"));
    else assert.ok(!(await detail.innerText()).includes("Contrôle local du second paiement"));
    if (id === "t644-planted-duplicate") await detail.getByText("Contrôle local du second paiement", { exact: true }).last().scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(output, `payment-detail-${id === "t644-planted-duplicate" ? "2" : "1"}.png`), fullPage: true });
    await detail.getByRole("button", { name: "Fermer", exact: true }).click();
    await detail.waitFor({ state: "hidden" });
    assert.equal(await page.getByTestId("webhook-diagnostics-search").inputValue(), "Référence de reçu partagée");
    assert.equal(await page.getByTestId("webhook-diagnostics-pagination").innerText(), comparisonPage);
    assert.equal(await findingRow.getByTestId(`webhook-finding-detail-${findingId}`).isVisible(), true);
  }
  assert.deepEqual(await page.evaluate(() => window.__openedPaymentIds), [props.payments[0].id, "t644-planted-duplicate"]);
  await page.screenshot({ path: path.join(output, "returned-to-comparison.png"), fullPage: true });
  await page.getByTestId("webhook-diagnostics-search").fill("");
  const decision = page.getByRole("combobox", { name: "Décision d'examen" });
  const note = page.getByRole("textbox", { name: "Note d'examen" });
  const save = page.getByRole("button", { name: "Enregistrer la décision", exact: true });
  await decision.selectOption("deferred");
  await note.fill("Comparer au reçu original");
  await save.click();
  assert.equal(await decision.inputValue(), "deferred");
  assert.equal(await note.inputValue(), "Comparer au reçu original");
  assert.equal(await decision.isDisabled(), true);
  assert.equal(await note.isDisabled(), true);
  await page.getByRole("alert").waitFor();
  assert.equal(await note.inputValue(), "Comparer au reçu original");
  assert.equal(await save.isEnabled(), true);
  await page.screenshot({ path: path.join(output, "failed-save-draft-retained.png"), fullPage: true });
  await page.evaluate(() => { window.__saveMode = "false"; });
  await save.click();
  await page.getByRole("alert").waitFor();
  assert.equal(await decision.inputValue(), "deferred");
  assert.equal(await note.inputValue(), "Comparer au reçu original");
  await page.evaluate(() => { window.__saveMode = "success"; });
  await save.click();
  await page.getByTestId("webhook-diagnostics-show-reviewed").waitFor();
  assert.equal(await page.evaluate(() => window.__reviewCount()), 1);
  assert.equal(await page.evaluate(() => window.__submittedHash === window.__expectedSharedHash), true);
  assert.deepEqual(await page.evaluate(() => window.__submitted), { resolution: "deferred", note: "Comparer au reçu original" });
  await page.getByTestId("webhook-diagnostics-show-reviewed").click();
  if (!await decision.isVisible()) await evidence.click();
  assert.equal(await decision.inputValue(), "");
  assert.equal(await note.inputValue(), "");
  assert.equal(await page.evaluate(() => window.__financialBefore === window.__financialNow()), true);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(blockedRequests, []);
  await page.screenshot({ path: path.join(output, "successful-retry-reviewed.png"), fullPage: true });
  fs.writeFileSync(path.join(output, "verification.json"), JSON.stringify({
    task: "T-644/T-645/T-646 / AUDIT-514/515/516", openedPaymentIds: await page.evaluate(() => window.__openedPaymentIds), actualDrawerReads: await page.evaluate(() => window.__drawerReads.filter(Boolean)), comparisonContextPreserved: true, clerkText, originalFingerprintPreserved: true, workbook: path.basename(NEW_XLSX_PATH),
    rows: Object.fromEntries(Object.entries(props).map(([key, rows]) => [key, rows.length])),
    census, viewports, reviewScenario: "labelled planted duplicate: thrown failure, false result, successful retry through actual mock review repository",
    saveCalls: await page.evaluate(() => window.__saveCalls), persistedReviews: 1,
    financialInputsUnchanged: true, pageErrors, blockedRequests,
    limits: "Actual card in isolated browser harness; not full authenticated FinancialsPage, Windows Electron, remote Supabase, or operational source-document adjudication. Actual PaymentDetailDrawer is rendered over loopback fixture repositories; no real account is modified.",
  }, null, 2) + "\n");
  console.log(`T-644/T-645/T-646 Chromium acceptance passed; evidence: ${output}`);
} finally {
  await browser?.close();
  await server?.close();
  fs.rmSync(scratch, { recursive: true, force: true });
  if (originalUseSupabase === undefined) delete process.env.VITE_USE_SUPABASE;
  else process.env.VITE_USE_SUPABASE = originalUseSupabase;
}
