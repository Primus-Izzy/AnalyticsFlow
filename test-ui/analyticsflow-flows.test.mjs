// Browser test of the AnalyticsFlow sidebar and dialogs with fake Google Analytics services: the
// property list (a property named like markup stays text), the report builder, preview, create,
// refresh, edit and delete, the dashboard, Quick Report, and the Schedule, Settings and Property
// Manager dialogs. The generic ui.test.mjs only clicks buttons on sample data.
//
// Requires Playwright with Chromium: npx playwright install chromium
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createAddonRuntime } from '../tools/gas-mock/index.mjs';
import { loadPlaywright } from '../tools/ui-harness.mjs';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const pw = loadPlaywright();
const TZ = 'America/New_York';
const PROPERTY = 'properties/123456';

const SUMMARIES = [
  { account: 'accounts/1', displayName: 'Acme Corp', propertySummaries: [{ property: PROPERTY, displayName: 'Acme Website', propertyType: 'PROPERTY_TYPE_ORDINARY' }, { property: 'properties/222', displayName: '<img src=x onerror=alert(1)>', propertyType: 'PROPERTY_TYPE_ORDINARY' }] },
  { account: 'accounts/2', displayName: 'Blog Ltd', propertySummaries: [{ property: 'properties/333', displayName: 'Blog', propertyType: 'PROPERTY_TYPE_ORDINARY' }] },
];

function fakeServices(rt) {
  const requests = [];
  rt.context.AnalyticsAdmin = { AccountSummaries: { list: () => ({ accountSummaries: SUMMARIES }) } };
  rt.context.AnalyticsData = {
    Properties: {
      runReport: (request, property) => {
        requests.push({ request: JSON.parse(JSON.stringify(request)), property });
        const dims = request.dimensions.map(d => d.name);
        const days = ['20261101', '20261102', '20261103'];
        return {
          dimensionHeaders: dims.map(name => ({ name })),
          metricHeaders: request.metrics.map(m => ({ name: m.name, type: m.name === 'engagementRate' ? 'TYPE_FLOAT' : 'TYPE_INTEGER' })),
          rows: days.map((day, i) => ({
            dimensionValues: dims.map(name => ({ value: name === 'date' ? day : `${name} ${i}` })),
            metricValues: request.metrics.map(m => ({ value: m.name === 'engagementRate' ? String(0.4567 + i / 100) : String(100 + i) })),
          })),
          rowCount: 3,
          metadata: { currencyCode: 'USD', timeZone: TZ },
        };
      },
    },
  };
  return requests;
}

async function openUi(browser, rt, ui, viewport = { width: 300, height: 1600 }) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  const host = [];
  page.on('pageerror', e => errors.push(`page error: ${e.message}`));
  page.on('console', m => m.type() === 'error' && errors.push(`console.error: ${m.text()}`));
  page.on('dialog', d => {
    errors.push(`unexpected browser dialog: ${d.message()}`);
    d.dismiss();
  });
  let inflight = 0;
  await page.exposeBinding('__gasCall', async (_source, name, argsJson) => {
    inflight++;
    try {
      const value = rt.callFromClient(name, ...JSON.parse(argsJson));
      for (const p of rt.state.clientProblems.splice(0)) errors.push(`unsendable: ${p.problems.join('; ')}`);
      return JSON.stringify({ ok: true, value: value === undefined ? null : value });
    } catch (e) {
      if (/TypeError|ReferenceError|is not a function|is not defined/.test(`${e.name} ${e.message}`)) errors.push(`server bug: ${name}: ${e.message}`);
      return JSON.stringify({ ok: false, error: e.message });
    } finally {
      inflight--;
    }
  });
  await page.exposeBinding('__gasHost', async (_source, action) => {
    host.push(action);
  });
  const names = JSON.stringify(rt.functionNames().filter(n => !n.endsWith('_')));
  const bridge = `<script>(function () {
    function runner(onOk, onFail) {
      var r = { withSuccessHandler: function (f) { return runner(f, onFail); }, withFailureHandler: function (f) { return runner(onOk, f); } };
      ${names}.forEach(function (n) {
        r[n] = function () {
          window.__gasCall(n, JSON.stringify([].slice.call(arguments))).then(function (raw) {
            var res = JSON.parse(raw);
            setTimeout(function () { if (res.ok) { if (onOk) onOk(res.value); } else if (onFail) { onFail(new Error(res.error)); } }, 0);
          });
        };
      });
      return r;
    }
    window.google = { script: { run: runner(null, null), host: { close: function () { window.__gasHost('close'); } } } };
  })();</script>`;
  await page.setContent(ui.html.replace(/<head[^>]*>/i, m => m + bridge), { waitUntil: 'load' });
  const settle = async () => {
    await page.waitForTimeout(150);
    for (let i = 0; i < 100 && inflight > 0; i++) await page.waitForTimeout(50);
    await page.waitForTimeout(200);
  };
  await settle();
  return { page, errors, host, settle };
}

test('the sidebar lists properties, previews, creates, refreshes, edits and deletes reports, and shows the dashboard', { skip: !pw && 'playwright is not installed', timeout: 180000 }, async () => {
  const rt = createAddonRuntime(SRC, { timeZone: TZ, spreadsheet: { name: 'Marketing KPIs', sheets: { Sheet1: [['Notes']] } } });
  const requests = fakeServices(rt);
  rt.call('openAnalyticsConnector');
  const browser = await pw.chromium.launch();
  try {
    const { page, errors, settle } = await openUi(browser, rt, rt.lastUi());
    const message = () => page.textContent('#status-message');

    // Properties: grouped data, markup in a property name stays text, search filters
    const listText = await page.textContent('#property-list');
    assert.match(listText, /Acme Website/);
    assert.match(listText, /<img src=x onerror=alert\(1\)>/);
    assert.equal(await page.locator('#property-list img').count(), 0, 'a property named like markup is shown as text');
    await page.fill('#property-search', 'blog');
    assert.doesNotMatch(await page.textContent('#property-list'), /Acme Website/);
    await page.fill('#property-search', '');

    // Layout at 300 px
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= 300), true, 'no sideways scrolling');

    // Create without a property or metric says what is missing, and sends nothing
    await page.click('#create-report-btn');
    await settle();
    assert.match(await message(), /property|metric/i);
    assert.equal(requests.length, 0);

    // Pick a property, a metric and a dimension; preview shows 3 rows as text
    await page.click('#property-list :text("Acme Website")');
    await page.check('#metric-list input[value="sessions"]');
    await page.check('#metric-list input[value="engagementRate"]');
    await page.check('#dimension-list input[value="date"]');
    assert.match(await page.textContent('#metric-count'), /2/);
    await page.click('#preview-report-btn');
    await settle();
    assert.match(await page.textContent('#preview-area'), /2026-11-01/);
    assert.match(await page.textContent('#preview-area'), /45\.67%/);
    assert.equal(rt.sheetNames().length, 1, 'a preview writes no sheet');

    // Create the report
    await page.fill('#report-name', 'Sessions by day');
    await page.click('#create-report-btn');
    await settle();
    assert.match(await message(), /Created report "Sessions by day" with 3 rows/);
    assert.ok(rt.sheetNames().includes('Sessions by day'));
    assert.equal(rt.values('Sessions by day')[5].length >= 3, true, 'the header row is on row 6');
    assert.equal(requests.at(-1).property, PROPERTY);

    // Reports tab: listed, refreshed, edited (renamed in place), then deleted after a confirmation
    await page.click('.tab[data-tab="reports"]');
    await settle();
    assert.match(await page.textContent('#report-list'), /Sessions by day/);
    assert.match(await page.textContent('#report-list'), /Acme Website/);
    await page.click('#report-list button:text("Refresh")');
    await settle();
    assert.match(await message(), /Sessions by day/);
    await page.click('#report-list button:text("Edit")');
    assert.equal(await page.inputValue('#report-name'), 'Sessions by day');
    assert.equal(await page.textContent('#create-report-btn'), 'Update report');
    await page.fill('#report-name', 'Daily sessions');
    await page.click('#create-report-btn');
    await settle();
    assert.ok(rt.sheetNames().includes('Daily sessions') && !rt.sheetNames().includes('Sessions by day'), 'the same sheet is renamed');
    await page.click('.tab[data-tab="reports"]');
    await settle();
    await page.click('#report-list button:text("Delete")');
    assert.equal(await page.locator('#report-list button:text("Confirm delete")').count(), 1, 'delete asks first');
    assert.equal(await page.locator('#report-list').textContent().then(t => t.includes('Daily sessions')), true);
    await page.click('#report-list button:text("Confirm delete")');
    await settle();
    assert.match(await page.textContent('#report-list'), /No reports yet/);
    assert.ok(rt.sheetNames().includes('Daily sessions'), 'deleting a report keeps its sheet');

    // Dashboard shows real counts
    await page.click('.tab[data-tab="dashboard"]');
    await settle();
    assert.equal(await page.textContent('#stat-reports'), '0');

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('Schedule, Settings and Property Manager dialogs work against the same server', { skip: !pw && 'playwright is not installed', timeout: 180000 }, async () => {
  const rt = createAddonRuntime(SRC, { timeZone: TZ, spreadsheet: { name: 'Marketing KPIs', sheets: { Sheet1: [['Notes']] } } });
  fakeServices(rt);
  rt.callFromClient('createReport', {
    name: 'Traffic', propertyId: PROPERTY, propertyName: 'Acme Website', accountName: 'Acme Corp', dateRange: { preset: 'last_28_days' },
    metrics: ['sessions'], dimensions: ['date'], extraMetrics: '', extraDimensions: '', filter: { field: '', matchType: 'CONTAINS', value: '', exclude: false }, maxRows: '', autoRefresh: false,
  });
  const browser = await pw.chromium.launch();
  try {
    // Schedule
    rt.call('openScheduler');
    const schedule = await openUi(browser, rt, rt.lastUi(), { width: 620, height: 640 });
    assert.equal(await schedule.page.inputValue('#notify'), 'always', 'the summary email defaults to after every run');
    await schedule.page.selectOption('#notify', 'failures');
    await schedule.page.click('#save-btn');
    await schedule.settle();
    assert.match(await schedule.page.textContent('#status-message'), /Tick at least one report/);
    assert.equal(rt.state.triggers.length, 0, 'nothing is scheduled until a report is ticked');
    await schedule.page.check('#report-checks input[type="checkbox"]');
    await schedule.page.click('#save-btn');
    await schedule.settle();
    assert.equal(rt.state.triggers.length, 1, 'one time-driven trigger for this person and spreadsheet');
    assert.equal(rt.callFromClient('getScheduleData').schedule.notify, 'failures');
    await schedule.page.click('#remove-btn');
    assert.equal(rt.state.triggers.length, 1, 'removing asks for a second click');
    await schedule.page.click('#remove-btn');
    await schedule.settle();
    assert.equal(rt.state.triggers.length, 0);
    assert.deepEqual(schedule.errors, []);

    // Settings
    rt.call('openSettings');
    const settings = await openUi(browser, rt, rt.lastUi(), { width: 560, height: 480 });
    assert.deepEqual(settings.errors, []);
    assert.ok((await settings.page.textContent('body')).length > 50);

    // Property Manager
    rt.call('openPropertyManager');
    const manager = await openUi(browser, rt, rt.lastUi(), { width: 760, height: 560 });
    const text = await manager.page.textContent('body');
    assert.match(text, /Acme Website/);
    assert.match(text, /<img src=x onerror=alert\(1\)>/);
    assert.equal(await manager.page.locator('img').count(), 0);
    assert.deepEqual(manager.errors, []);
  } finally {
    await browser.close();
  }
});
