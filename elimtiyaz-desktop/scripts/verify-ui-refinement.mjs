/** T-596/T-447/T-503/T-613: isolated rendered staff-UI verification.
 * No installed application dependency: point UI_PLAYWRIGHT_MODULE at a
 * separately installed Playwright module and UI_CHROMIUM at its Chromium.
 * VITE_USE_SUPABASE=false and outbound requests blocked, even for baseline.
 * UI_CHROMIUM_ARGS may contain the JSON argument array for serverless hosts.
 * Optional --baseline=<commit> renders the unchanged source for comparison.
 */
import { createServer } from 'vite';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
process.env.VITE_USE_SUPABASE = 'false';
const baseline = process.argv.find((x) => x.startsWith('--baseline='))?.split('=')[1];
if (baseline && !/^[a-f0-9]{7,40}$/.test(baseline)) throw new Error('Use a commit SHA for --baseline');
if (baseline && spawnSync('git', ['cat-file', '-e', `${baseline}^{commit}`], { cwd: root }).status !== 0) {
  throw new Error('Baseline commit is unavailable: fetch its history before comparing');
}
const playwrightModule = process.env.UI_PLAYWRIGHT_MODULE ?? 'playwright';
const { chromium } = await import(path.isAbsolute(playwrightModule) ? pathToFileURL(playwrightModule).href : playwrightModule);
const outDir = process.env.UI_EVIDENCE_DIR ?? await mkdtemp(path.join(tmpdir(), 'elimtiyaz-ui-'));
const baselineLoader = { name: 'verified-source-baseline', enforce: 'pre', load(id) {
  if (!baseline || !id.startsWith(root + '/src/') || !/\.tsx?$/.test(id)) return;
  const old = spawnSync('git', ['show', `${baseline}:elimtiyaz-desktop/${path.relative(root, id)}`], { cwd: root, encoding: 'utf8', maxBuffer: 4e6 });
  if (old.status === 0) return old.stdout;
} };
const server = await createServer({ root, plugins: [baselineLoader], server: { host: '127.0.0.1', port: 5173 } });
let browser;
const report = { baseline: baseline ?? null, windows: [], timings: {}, errors: [], requestsBlocked: 0, assertions: [] };
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, executablePath: process.env.UI_CHROMIUM, args: JSON.parse(process.env.UI_CHROMIUM_ARGS ?? '["--no-sandbox"]') });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(20000);
  await page.route('**/*', (route) => {
    if (/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/)/.test(route.request().url())) return route.continue();
    report.requestsBlocked += 1; return route.abort();
  });
  page.on('pageerror', (error) => report.errors.push(error.message));
  await page.goto('http://127.0.0.1:5173');
  await page.getByLabel('Adresse e-mail').fill('admin@elimtiyaz.dz');
  await page.getByLabel('Mot de passe', { exact: true }).fill('offline-ui-check');
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await page.getByTestId('wave-velocity-card').waitFor({ timeout: 45000 });
  await page.waitForFunction(() => ![...document.querySelectorAll('[data-dashboard-layout-id="kpi-students"] span')].some((x) => x.textContent === '—'));
  await page.screenshot({ animations: 'disabled', path: path.join(outDir, 'overview.png') });
  console.log("PASS initial overview");
  for (const [width, height] of [[1280, 720], [1366, 768], [1440, 900], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 1, `Dashboard viewport overflow ${width}: ${overflow}`);
    await page.screenshot({ animations: 'disabled', path: path.join(outDir, `overview-${width}.png`) });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const analytics = async () => {
    await page.getByRole('link', { name: 'Tableau de bord', exact: true }).click();
    await page.getByRole('tab', { name: 'Analytique & Pilotage', exact: true }).click();
  };
  await analytics();
  const selectView = async (mode) => page.getByRole(baseline ? 'button' : 'tab', { name: baseline ? ({ charts: 'Flux Financiers (métriques réelles)', diagnostic: 'Diagnostic Actif', pilotage: 'Pilotage Exécutif' }[mode]) : ({ charts: 'Tendances financières', diagnostic: 'Dossiers élèves', pilotage: 'Priorités' }[mode]), exact: true }).click();
  if (!baseline) {
    await page.getByRole('button', { name: 'Personnaliser', exact: true }).click();
    const cell = page.locator('[data-dashboard-layout-id="pilotage-risk"]');
    const drag = page.getByRole('button', { name: 'Déplacer Radar de vigilance multi-critères', exact: true });
    const original = await cell.getAttribute('style');
    const box = await drag.boundingBox();
    await page.mouse.move(box.x + 15, box.y + 15); await page.mouse.down();
    await page.mouse.move(box.x + 15, box.y + 105, { steps: 4 });
    await page.keyboard.press('Escape'); await page.mouse.up();
    assert.equal(await cell.getAttribute('style'), original);
    await drag.focus(); await drag.press('ArrowRight');
    const changed = await cell.getAttribute('style'); assert.notEqual(changed, original);
    const resize = page.getByRole('button', { name: 'Redimensionner Radar de vigilance multi-critères', exact: true });
    await resize.press('ArrowDown'); assert.notEqual(await cell.getAttribute('style'), changed);
    await drag.scrollIntoViewIfNeeded();
    const beforePointerMove = await cell.getAttribute('style');
    const moveBox = await drag.boundingBox();
    await page.mouse.move(moveBox.x + 15, moveBox.y + 15); await page.mouse.down();
    await page.mouse.move(moveBox.x + 110, moveBox.y + 65, { steps: 6 }); await page.mouse.up();
    assert.notEqual(await cell.getAttribute('style'), beforePointerMove);
    await resize.scrollIntoViewIfNeeded();
    const beforePointerResize = await cell.getAttribute('style');
    const resizeBox = await resize.boundingBox();
    await page.mouse.move(resizeBox.x + resizeBox.width / 2, resizeBox.y + resizeBox.height / 2); await page.mouse.down();
    await page.mouse.move(resizeBox.x + resizeBox.width / 2 + 90, resizeBox.y + resizeBox.height / 2 + 55, { steps: 6 }); await page.mouse.up();
    assert.notEqual(await cell.getAttribute('style'), beforePointerResize);
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    const saved = await cell.getAttribute('style');
    await page.getByRole('button', { name: 'Terminer la personnalisation', exact: true }).click();
    assert.equal(await cell.getAttribute('style'), saved);
    await page.reload(); await analytics();
    await page.waitForFunction((saved) => document.querySelector('[data-dashboard-layout-id="pilotage-risk"]')?.getAttribute('style') === saved, saved);
    report.assertions.push('pointer move/resize; Escape rollback; keyboard move/resize; save/view/reload geometry');
    await selectView('charts');
    await page.getByTestId('stat-tip-statStrip-stdDev').click();
    assert.equal(await page.getByTestId('stat-tip-calculation').count(), 0);
    assert.match(await page.getByRole('dialog').innerText(), /ne prouve ni erreur/);
    await page.screenshot({ animations: 'disabled', path: path.join(outDir, 'plain-help.png') });
    await page.getByRole('button', { name: 'Voir le calcul et la formule', exact: true }).click();
    assert.ok(await page.getByTestId('stat-tip-formula-statStrip-stdDev').locator('.katex').count());
    await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'hidden' });
    report.assertions.push('plain reading first; optional real LaTeX; Escape closes help');
  }
  await page.getByRole('link', { name: 'Finances', exact: true }).click();
  await page.getByRole('tab', { name: 'Paiements', exact: true }).waitFor();
  if (!baseline) {
    await page.getByText('Par : Fatima Belkacem', { exact: true }).first().waitFor();
    assert.doesNotMatch(await page.locator('tbody').innerText(), /usr-fin-001/);
    await page.getByLabel('Filtrer les paiements par statut').click(); await page.getByRole('option', { name: 'Payé', exact: true }).click();
    assert.equal(await page.locator('tbody tr').filter({ hasText: 'En attente' }).count(), 0);
    await page.getByLabel('Filtrer les paiements par statut').click(); await page.getByRole('option', { name: 'Tous les statuts', exact: true }).click();
    await page.getByLabel('Filtrer les paiements par méthode').click(); await page.getByRole('option', { name: 'Chèque', exact: true }).click();
    assert.equal(await page.locator('tbody tr').filter({ hasText: 'Espèces' }).count(), 0);
    await page.getByLabel('Filtrer les paiements par méthode').click(); await page.getByRole('option', { name: 'Tous les modes', exact: true }).click();
    report.assertions.push('status and method filters; restore complete journal');
  }
  for (const [width, height] of [[1280, 720], [1366, 768], [1440, 900], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 1, `Viewport overflow ${width}: ${overflow}`);
    report.windows.push({ width, height, viewportOverflow: overflow });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ animations: 'disabled', path: path.join(outDir, 'payment-journal.png') });
  console.log("PASS normal data, help, filters and window matrix");
  if (!baseline) {
    await page.getByRole('tab', { name: /Diagnostic & Requêtes/ }).click();
    await page.getByTestId('webhook-diagnostics-card').waitFor();
    assert.match(await page.getByTestId('webhook-diagnostics-card').innerText(), /Contrôle des paiements/);
    await page.screenshot({ animations: 'disabled', path: path.join(outDir, 'payment-diagnostics.png') });
    await page.getByRole('tab', { name: 'Paiements', exact: true }).click();
  }
  // Stress only the EXISTING offline store in this disposable browser context.
  // Calculation truth is checked separately by real-excel-import-local-pg.test.
  await page.evaluate(async () => {
    const { store } = await import('/src/infrastructure/mock/repositories/mock-store.ts');
    const parent = store.parents[0], student = store.students[0], payment = store.payments[0], installment = store.installments[0], charge = store.ledger.find((x) => x.type === 'charge');
    store.parents = Array.from({ length: 60 }, (_, i) => ({ ...parent, id: `ui-family-${i}`, code: `PAR-UI-${i}`, displayName: `Famille ${i} — Nom particulièrement long pour vérifier les tableaux et la lisibilité` }));
    store.students = Array.from({ length: 1200 }, (_, i) => ({ ...student, id: `ui-student-${i}`, parentId: `ui-family-${i % 60}`, firstName: `Élève ${i}`, lastName: 'Nom très long de vérification', displayName: `Élève ${i} Nom très long de vérification` }));
    store.payments = Array.from({ length: 2198 }, (_, i) => ({ ...payment, id: `ui-payment-${i}`, receiptNumber: `REC-UI-${String(i).padStart(4, '0')}`, parentId: `ui-family-${i % 60}`, studentId: `ui-student-${i % 1200}`, amount: 1000000000 + i, installmentId: null, collectedAt: '2025-10-01T10:00:00Z', status: 'paid', notes: null }));
    store.installments = Array.from({ length: 1200 }, (_, i) => ({ ...installment, id: `ui-installment-${i}`, parentId: `ui-family-${i % 60}`, studentId: `ui-student-${i}`, amountDue: 2000000000, amountPaid: 0, amountPending: 0, status: 'unpaid', trancheNumber: 1, dueDate: '2025-10-15', createdAt: '2025-09-01T10:00:00Z' }));
    store.ledger = store.parents.map((x, i) => ({ ...charge, id: `ui-charge-${i}`, parentId: x.id, amount: 4000000000, at: '2025-09-01T10:00:00Z', type: 'charge' }));
    store.notifyParents(); store.notifyStudents(); store.notifyPayments(); store.notifyInstallments(); store.notifyLedger();
  });
  await page.screenshot({ animations: 'disabled', path: path.join(outDir, 'large-payment-journal.png') });
  console.log("PASS stress data staged");
  await analytics(); await selectView('charts');
  console.log("PASS stress trends mounted");
  const start = performance.now();
  await page.getByRole('button', { name: 'Inspecter : Encaissements filtrés', exact: true }).click();
  await page.getByTestId('inspector-compact').waitFor(); report.timings.compactMs = Math.round(performance.now() - start);
  const detailStart = performance.now();
  const detailButton = page.getByRole('button', { name: 'Voir le détail', exact: true });
  if (baseline) {
    try { await detailButton.click({ timeout: 2000 }); }
    catch {
      report.assertions.push('baseline detail action is outside viewport; programmatic opening for DOM census only');
      await detailButton.evaluate((button) => button.click());
    }
  } else await detailButton.click();
  await page.getByTestId('inspector-records-table').waitFor(); report.timings.detailMs = Math.round(performance.now() - detailStart);
  report.mountedRecords = await page.getByTestId('inspector-records-table').locator('tbody tr').count();
  if (!baseline) {
    assert.equal(report.mountedRecords, 40);
    await page.getByRole('button', { name: 'Opérations suivantes', exact: true }).click();
    assert.match(await page.getByTestId('inspector-records-pagination').innerText(), /41–80 sur 2198/);
    const search = page.getByRole('dialog').locator('input'); await search.fill('REC-UI-2197');
    await page.waitForFunction(() => document.querySelector('[data-testid="inspector-records-table"] tbody')?.children.length === 1);
    assert.match(await page.getByTestId('inspector-records-table').innerText(), /REC-UI-2197/);
    assert.equal(await page.getByTestId('inspector-records-table').locator('tbody tr').count(), 1);
    report.assertions.push('2198 records retained; 40 mounted; cross-page search reaches final receipt');
  }
  await page.screenshot({ animations: 'disabled', path: path.join(outDir, 'inspection.png') }); await page.keyboard.press('Escape');
  if (!baseline) {
    await page.getByTestId('inspector-compact').getByRole('button', { name: 'Fermer', exact: true }).click();
    await selectView('diagnostic');
    await page.getByRole('button', { name: 'Triple Risque (Urgence Absolue)', exact: true }).click();
    await page.getByTestId('investigation-pagination').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Vue 360°', exact: true }).count(), 40);
    await page.getByRole('button', { name: 'Élèves suivants', exact: true }).click();
    assert.match(await page.getByTestId('investigation-pagination').innerText(), /41–80 sur 1200/);
    const dossierStart = performance.now();
    await page.getByRole('button', { name: 'Vue 360°', exact: true }).first().click();
    await page.getByRole('dialog').waitFor(); report.timings.dossierMs = Math.round(performance.now() - dossierStart);
    assert.doesNotMatch(await page.getByRole('dialog').innerText(), /financial_tension|academic_alert|attendance_alert|triple_critical|\bactive\b|\bpromoted\b/);
    assert.match(await page.getByRole('dialog').innerText(), /Aucun relevé de présence/);
    assert.doesNotMatch(await page.getByRole('dialog').innerText(), /100%/);
    await page.screenshot({ animations: 'disabled', path: path.join(outDir, 'student-investigation.png') });
    await page.keyboard.press('Escape');
    report.assertions.push('1200 students retained; 40 mounted; complete dossier opens with human status');
    // Simulate the existing cache-health observable, without any network.
    await page.getByRole('link', { name: 'Finances', exact: true }).click();
    await page.evaluate(async () => { const m = await import('/src/infrastructure/supabase/repositories/supabase-shared-repositories.ts'); m.observeSeedHealth().set([{ source: 'payments', state: 'degraded', at: Date.now(), code: 'ERR_NETWORK', message: 'offline UI check' }]); });
    await page.getByTestId('finance-seed-degraded-banner').waitFor(); await page.screenshot({ animations: 'disabled', path: path.join(outDir, 'loading-failure.png') });
    await page.evaluate(async () => { const { store } = await import('/src/infrastructure/mock/repositories/mock-store.ts'); store.payments = []; store.notifyPayments(); });
    await page.getByRole('tab', { name: 'Paiements', exact: true }).click();
    await page.getByText('Aucune donnée.', { exact: true }).waitFor();
    report.assertions.push('financial read failure keeps last-known state and retry; empty journal');
  }
  assert.equal(report.errors.length, 0, report.errors.join('\n'));
} finally {
  await browser?.close(); await server.close();
  await writeFile(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ outDir, ...report }, null, 2));
}
