/** T-530/T-531/T-589: rendered auth verification, localhost only.
 * UI_PLAYWRIGHT_MODULE / UI_CHROMIUM / UI_CHROMIUM_ARGS point at independent
 * test tools. No app dependency, auth bypass, or remote Supabase access.
 */
import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const portal = path.resolve(root, '../../elimtiyaz-website');
const outDir = process.env.UI_EVIDENCE_DIR ?? await mkdtemp(path.join(tmpdir(), 'auth-ui-'));
const modulePath = process.env.UI_PLAYWRIGHT_MODULE ?? 'playwright';
const { chromium } = await import(path.isAbsolute(modulePath) ? pathToFileURL(modulePath).href : modulePath);
process.env.VITE_USE_SUPABASE = 'false';
const server = await createServer({ root, server: { host: '127.0.0.1', port: 5173 } });
const report = { windows: [], errors: [], requestsBlocked: 0, assertions: [], styles: {} };
let browser, next;
const screenshot = (page, name) => page.screenshot({ animations: 'disabled', path: path.join(outDir, name + '.png') });
// Tailwind 4 serializes shadow-none as zero-alpha shadow layers.
const isShadowless = (value) => value === 'none' || value.split('rgba(0, 0, 0, 0) 0px 0px 0px 0px').join('').replaceAll(',', '').trim() === '';
const rgba = (value) => {
  if (value.startsWith('color(srgb')) return value.match(/[\d.]+/g).slice(0, 3).map((x) => +x * 255);
  return value.match(/[\d.]+/g).slice(0, 3).map(Number);
};
const luminance = (rgb) => rgb.map((c) => c / 255).map((s) => s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
async function openPage({ mode = 'light', reducedMotion = 'no-preference', width = 1440, height = 900, website = false, failLogo = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion });
  await context.route('**/*', (route) => {
    if (failLogo && new URL(route.request().url()).pathname.endsWith(website ? '/intro-logo.png' : '/school-mark.svg')) return route.abort();
    if (/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/)/.test(route.request().url())) return route.continue();
    report.requestsBlocked += 1; return route.abort();
  });
  if (website) await context.addInitScript((theme) => localStorage.setItem('el-imtiyaz-portal-prefs', JSON.stringify({ state: { theme, locale: 'fr' }, version: 0 })), mode);
  const page = await context.newPage(); page.setDefaultTimeout(30000);
  page.on('pageerror', (e) => report.errors.push(e.message));
  await page.goto(website ? 'http://127.0.0.1:3000' : 'http://127.0.0.1:5173');
  if (!website) {
    await page.getByLabel('Adresse e-mail').waitFor();
    assert.equal(await page.getByText(/^(EI|EL)$/).count(), 0);
    const frame = await page.locator('form').evaluate(form => { const style = getComputedStyle(form.closest('.grid')); return { border: style.borderTopWidth, shadow: style.boxShadow }; });
    assert.equal(frame.border, '0px'); assert.ok(isShadowless(frame.shadow), frame.shadow);
    if (mode === 'dark') await page.evaluate(async () => {
      const { applyThemePaletteToDom } = await import('/src/core/theme/theme-engine.ts');
      const { PRESET_THEMES } = await import('/src/core/theme/theme-types.ts');
      applyThemePaletteToDom(PRESET_THEMES.find((p) => p.isDark));
    });
  } else await page.getByRole('button', { name: /Google/ }).waitFor();
  await page.waitForTimeout(500);
  return { page, context };
}
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, executablePath: process.env.UI_CHROMIUM, args: JSON.parse(process.env.UI_CHROMIUM_ARGS ?? '["--no-sandbox"]').filter((arg) => arg !== '--single-process') });
  for (const [width, height] of [[1280, 720], [1440, 900], [1920, 1080], [900, 720]]) {
    const { page, context } = await openPage({ width, height });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 1, `Desktop overflow at ${width}: ${overflow}`);
    assert.equal(await page.getByLabel('Adresse e-mail').inputValue(), '');
    assert.equal(await page.getByLabel('Mot de passe', { exact: true }).inputValue(), '');
    await screenshot(page, `desktop-${width}`);
    report.windows.push({ application: 'desktop', width, height, overflow });
    if (width === 1440) {
      const styles = await page.getByLabel('Adresse e-mail').evaluate((input) => ({ text: getComputedStyle(input).color, hint: getComputedStyle(input, '::placeholder').color, hintStyle: getComputedStyle(input, '::placeholder').fontStyle }));
      assert.notEqual(styles.text, styles.hint); assert.equal(styles.hintStyle, 'italic');
      styles.placeholderContrast = contrast(rgba(styles.hint), [255, 255, 255]);
      assert.ok(styles.placeholderContrast >= 4.5, 'Placeholder contrast below 4.5'); report.styles.light = styles;
      await page.getByLabel('Adresse e-mail').fill('clerk@example.test');
      assert.equal(await page.getByLabel('Adresse e-mail').evaluate((input) => getComputedStyle(input).fontStyle), 'normal');
      await screenshot(page, 'desktop-filled');
      // Existing MOCK login path only; no production credentials or writes.
      await page.getByLabel('Adresse e-mail').fill('admin@elimtiyaz.dz');
      await page.getByLabel('Mot de passe', { exact: true }).fill('offline-ui-check');
      await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
      await page.getByRole('link', { name: 'Tableau de bord', exact: true }).waitFor();
      assert.equal(await page.getByText(/^(EI|EL)$/).count(), 0);
      await screenshot(page, 'desktop-sidebar-expanded');
      await page.getByRole('button', { name: 'Replier', exact: true }).click();
      await page.getByRole('button', { name: 'Déplier', exact: true }).waitFor();
      assert.ok(await page.getByRole('link', { name: 'Tableau de bord', exact: true }).isVisible());
      await screenshot(page, 'desktop-sidebar-collapsed');
      await page.getByRole('button', { name: 'Déplier', exact: true }).click();
      report.assertions.push('Readable distinct placeholders; normal entered text; unchanged mock sign-in; no letter tile in login/expanded/collapsed sidebar, navigation preserved');
    }
    await context.close(); console.log('PASS desktop window', width);
  }
  for (const mode of ['light', 'dark']) {
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const { page, context } = await openPage({ mode, reducedMotion });
      const ready = await page.locator('canvas').first().getAttribute('data-particles-ready');
      if (reducedMotion === 'reduce') {
        assert.notEqual(ready, 'true');
        assert.ok(+(await page.locator('.brand-particle-fallback').first().evaluate((img) => getComputedStyle(img).opacity)) > 0);
      } else {
        await page.waitForFunction(() => document.querySelector('canvas')?.dataset.particlesReady === 'true');
        const canvas = page.locator('.brand-particle-field:visible canvas').first();
        await page.waitForTimeout(1600);
        assert.equal(await canvas.evaluate(c => getComputedStyle(c).opacity), '1');
        assert.equal(await page.locator('.brand-particle-fallback').first().evaluate((img) => getComputedStyle(img).opacity), '0');
        const before = await canvas.evaluate(c => c.toDataURL());
        await page.waitForTimeout(400);
        assert.notEqual(await canvas.evaluate(c => c.toDataURL() === before, before), true);
      }
      await screenshot(page, `desktop-${mode}-${reducedMotion}`); await context.close(); console.log('PASS desktop mode', mode, reducedMotion);
    }
  }
  { const { page, context } = await openPage({ failLogo: true });
    assert.equal(await page.locator('canvas').first().getAttribute('data-particles-ready'), 'false');
    assert.equal(await page.getByText(/^(EI|EL)$/).count(), 0);
    await screenshot(page, 'desktop-image-unavailable'); await context.close();
  }
  report.assertions.push('Borderless Desktop auth and image failure never resurrects initials');
  report.assertions.push('Light/dark theme and reduced-motion static fallback; particles keep moving without pointer input');
  const log = createWriteStream(path.join(outDir, 'portal-server.log'));
  next = spawn(process.execPath, [path.join(portal, 'node_modules/next/dist/bin/next'), 'dev', '--hostname', '127.0.0.1', '--port', '3000'], { cwd: portal, env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  next.stdout.pipe(log); next.stderr.pipe(log);
  const deadline = Date.now() + 90000;
  while (true) {
    try { const response = await fetch('http://127.0.0.1:3000', { signal: AbortSignal.timeout(3000) }); if (response.ok) break; } catch { /* compile/start */ }
    if (Date.now() > deadline || next.exitCode != null) throw new Error('Local portal did not start');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  for (const [mode, reducedMotion, width, height] of [['light', 'no-preference', 1440, 900], ['dark', 'no-preference', 1440, 900], ['light', 'reduce', 1440, 900], ['light', 'no-preference', 375, 812]]) {
    const { page, context } = await openPage({ website: true, mode, reducedMotion, width, height });
    assert.equal(await page.getByText(/^(EI|EL)$/).count(), 0);
    const card = await page.getByRole('button', { name: /Google/ }).evaluate(button => {
      const style = getComputedStyle(button.closest('.border-0'));
      return { border: style.borderTopWidth, shadow: style.boxShadow };
    });
    assert.equal(card.border, '0px'); assert.ok(isShadowless(card.shadow), card.shadow);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 1, `Portal overflow at ${width}: ${overflow}`);
    const fallback = page.locator('.brand-particle-fallback').first();
    if (reducedMotion === 'reduce') assert.ok(+(await fallback.evaluate((img) => getComputedStyle(img).opacity)) > 0);
    else {
      await page.waitForFunction(() => document.querySelector('canvas')?.dataset.particlesReady === 'true');
      assert.equal(await fallback.evaluate((img) => getComputedStyle(img).opacity), '0');
    }
    await screenshot(page, `portal-${mode}-${reducedMotion}-${width}`);
    report.windows.push({ application: 'portal', mode, reducedMotion, width, height, overflow }); await context.close(); console.log('PASS portal', mode, reducedMotion, width);
  }
  { const { page, context } = await openPage({ website: true, failLogo: true });
    assert.equal(await page.locator('canvas').first().getAttribute('data-particles-ready'), 'false');
    assert.equal(await page.getByText(/^(EI|EL)$/).count(), 0);
    await screenshot(page, 'portal-image-unavailable'); await context.close();
  }
  report.assertions.push('Public portal image failure never resurrects initials');
  report.assertions.push('Actual public portal light/dark/mobile and reduced-motion fallback; OAuth entry remains available');
  assert.equal(report.errors.length, 0, report.errors.join('\n'));
} catch (error) { console.error('FAILED', error); throw error; } finally {
  next?.kill(); await browser?.close(); await server.close();
  await writeFile(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ outDir, ...report }, null, 2));
}
