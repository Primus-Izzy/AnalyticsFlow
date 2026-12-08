// Unit tests for AnalyticsFlow: GA4 properties (Analytics Admin API), reports (Analytics Data API
// runReport), report sheets, refreshes, the schedule, Quick Report and settings. The mock gives
// enabled advanced services as permissive recorders, so each test installs its own fakes of
// AnalyticsAdmin and AnalyticsData and checks the requests the add-on builds.
// Spreadsheet time zone: America/New_York.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createAddonRuntime } from '../tools/gas-mock/index.mjs';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const TZ = 'America/New_York';
const PROPERTY = 'properties/123456';

/** yyyy-MM-dd of today (+ offset days) in the spreadsheet's time zone. */
function dayInZone(offset = 0) {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date()).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10);
}
const localDay = date => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(date);

function adminFake(summaries, { failWith = null, pageSize = 2 } = {}) {
  const calls = [];
  return {
    calls,
    service: {
      AccountSummaries: {
        list: options => {
          calls.push({ ...options });
          if (failWith) throw new Error(failWith);
          const page = Number(options.pageToken || 0);
          const more = (page + 1) * pageSize < summaries.length;
          return { accountSummaries: summaries.slice(page * pageSize, (page + 1) * pageSize), nextPageToken: more ? String(page + 1) : undefined };
        },
      },
    },
  };
}

function gaResponse({ dims = ['date'], mets = [['sessions', 'TYPE_INTEGER']], rows = [], rowCount, metadata = {} } = {}) {
  return {
    dimensionHeaders: dims.map(name => ({ name })),
    metricHeaders: mets.map(([name, type]) => ({ name, type })),
    rows: rows.map(([d, m]) => ({ dimensionValues: d.map(value => ({ value })), metricValues: m.map(value => ({ value: String(value) })) })),
    rowCount: rowCount ?? rows.length,
    metadata: { currencyCode: 'EUR', timeZone: TZ, ...metadata },
  };
}

function dataFake(handler) {
  const requests = [];
  return {
    requests,
    service: {
      Properties: {
        runReport: (request, property) => {
          requests.push({ request: JSON.parse(JSON.stringify(request)), property });
          return handler(request, property, requests.length);
        },
      },
    },
  };
}

const SUMMARIES = [
  { account: 'accounts/1', displayName: 'Acme Corp', propertySummaries: [{ property: PROPERTY, displayName: 'Acme Website', propertyType: 'PROPERTY_TYPE_ORDINARY' }, { property: 'properties/222', displayName: 'Acme EU (sub)', propertyType: 'PROPERTY_TYPE_SUBPROPERTY' }] },
  { account: 'accounts/2', displayName: 'Blog Ltd', propertySummaries: [{ property: 'properties/333', displayName: 'Blog', propertyType: 'PROPERTY_TYPE_ORDINARY' }] },
  { account: 'accounts/3', displayName: 'Archive', propertySummaries: [] },
];

function setUp({ data, admin, uiResponses } = {}) {
  const rt = createAddonRuntime(SRC, { timeZone: TZ, uiResponses, spreadsheet: { name: 'Marketing KPIs', sheets: { Sheet1: [['Notes']] } } });
  assert.equal(rt.loadError, null);
  const adminService = admin ?? adminFake(SUMMARIES);
  const dataService = data ?? dataFake(() => gaResponse({ rows: [[['20261101'], [120]], [['20261102'], [95]]] }));
  rt.context.AnalyticsAdmin = adminService.service;
  rt.context.AnalyticsData = dataService.service;
  return { rt, admin: adminService, data: dataService };
}

function reportInput(overrides = {}) {
  return {
    name: 'Traffic by day',
    propertyId: PROPERTY,
    propertyName: 'Acme Website',
    accountName: 'Acme Corp',
    dateRange: { preset: 'last_28_days' },
    metrics: ['sessions'],
    dimensions: ['date'],
    extraMetrics: '',
    extraDimensions: '',
    filter: { field: '', matchType: 'CONTAINS', value: '', exclude: false },
    maxRows: '',
    autoRefresh: false,
    ...overrides,
  };
}

const sheetCall = (rt, sheet, code) => rt.eval(`SpreadsheetApp.getActive().getSheetByName(${JSON.stringify(sheet)})${code}`);
const savedReports = rt => [...rt.state.properties.document].filter(([key]) => key.startsWith('ANALYTICSFLOW_REPORT_')).map(([, value]) => JSON.parse(value));

// ---------------------------------------------------------------------------

test('menu, manifest and code: GA4 advanced services with analytics.readonly, no Universal Analytics, no sample data', () => {
  const { rt } = setUp();
  assert.deepEqual(rt.open('NONE').map(item => item.functionName), ['openAnalyticsConnector', 'createQuickReport', 'refreshAllReportsFromMenu', 'openScheduler', 'openReportBuilder', 'openPropertyManager', 'openSettings', 'showHelp']);
  const manifest = JSON.parse(fs.readFileSync(new URL('../src/appsscript.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest.dependencies.enabledAdvancedServices.map(s => [s.userSymbol, s.serviceId]), [['AnalyticsAdmin', 'analyticsadmin'], ['AnalyticsData', 'analyticsdata']]);
  assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/analytics.readonly'));
  assert.ok(!manifest.oauthScopes.includes('https://mail.google.com/'), 'no restricted Gmail scope (MailApp is enough)');
  const code = fs.readdirSync(SRC).filter(f => /\.(gs|html)$/.test(f)).map(f => fs.readFileSync(SRC + f, 'utf8')).join('\n');
  for (const gone of ['Math.random', 'getSampleGA4Properties', 'Analytics.Management', 'generateSampleAnalyticsData', 'GmailApp']) assert.ok(!code.includes(gone), `${gone} is gone`);
  for (const fn of ['openAnalyticsConnector', 'openReportBuilder', 'openScheduler', 'openSettings', 'openPropertyManager', 'showHelp']) {
    rt.call(fn);
    assert.ok(!rt.lastUi().html.includes('<?'), `${fn}: template evaluated`);
  }
  assert.equal(rt.state.ui[0].type, 'sidebar');
  assert.match(rt.lastUi().html, /AnalyticsFlow 1\.1\.0/);
});

test('properties come from the Analytics Admin API, page by page, with accounts and types', () => {
  const { rt, admin } = setUp();
  const result = rt.callFromClient('listGa4Properties');
  assert.deepEqual(admin.calls, [{ pageSize: 200 }, { pageSize: 200, pageToken: '1' }], 'accountSummaries.list is paged with pageToken');
  assert.equal(result.accounts, 3);
  assert.deepEqual(result.properties.map(p => [p.accountName, p.propertyName, p.propertyId, p.propertyType]), [
    ['Acme Corp', 'Acme EU (sub)', 'properties/222', 'Subproperty'],
    ['Acme Corp', 'Acme Website', PROPERTY, 'GA4'],
    ['Blog Ltd', 'Blog', 'properties/333', 'GA4'],
  ]);

  const disabled = setUp({ admin: adminFake([], { failWith: 'GoogleJsonResponseException: API call to analyticsadmin.accountSummaries.list failed with error: Google Analytics Admin API has not been used in project 123 before or it is disabled.' }) });
  assert.throws(() => disabled.rt.call('listGa4Properties'), /Admin API is not enabled for this Apps Script project/);
  const none = setUp({ admin: adminFake([]) });
  assert.deepEqual(none.rt.callFromClient('listGa4Properties').properties, []);
});

test('create report: the runReport request has the property, resolved dates, fields, order, limit and filter', () => {
  const { rt, data } = setUp();
  rt.callFromClient('createReport', reportInput({
    metrics: ['sessions', 'engagementRate'],
    dimensions: ['sessionDefaultChannelGroup', 'date'],
    extraDimensions: 'customEvent:plan',
    filter: { field: 'pagePath', matchType: 'BEGINS_WITH', value: '/blog', exclude: true },
    maxRows: '500',
  }));
  const { request, property } = data.requests[0];
  assert.equal(property, PROPERTY);
  assert.deepEqual(request.dateRanges, [{ startDate: dayInZone(-28), endDate: dayInZone(-1) }], '"Last 28 days" ends yesterday in the spreadsheet\'s time zone');
  assert.deepEqual(request.metrics, [{ name: 'sessions' }, { name: 'engagementRate' }]);
  assert.deepEqual(request.dimensions, [{ name: 'sessionDefaultChannelGroup' }, { name: 'date' }, { name: 'customEvent:plan' }]);
  assert.deepEqual(request.orderBys, [{ dimension: { dimensionName: 'date' }, desc: false }]);
  assert.equal(request.limit, 500);
  assert.equal(request.offset, 0);
  assert.deepEqual(request.dimensionFilter, { notExpression: { filter: { fieldName: 'pagePath', stringFilter: { matchType: 'BEGINS_WITH', value: '/blog', caseSensitive: false } } } });

  rt.callFromClient('createReport', reportInput({ name: 'Top pages', dimensions: ['pagePath'], metrics: ['screenPageViews'], dateRange: { preset: 'custom', startDate: '2026-01-01', endDate: '2026-01-31' } }));
  assert.deepEqual(data.requests[1].request.orderBys, [{ metric: { metricName: 'screenPageViews' }, desc: true }], 'without a date dimension: top rows first');
  assert.deepEqual(data.requests[1].request.dateRanges, [{ startDate: '2026-01-01', endDate: '2026-01-31' }]);
  assert.equal(data.requests[1].request.dimensionFilter, undefined);
});

test('report sheet: description rows, friendly headers, real dates, typed numbers with formats, text kept as text', () => {
  const response = gaResponse({
    dims: ['date', 'pagePath', 'pageTitle'],
    mets: [['sessions', 'TYPE_INTEGER'], ['engagementRate', 'TYPE_FLOAT'], ['averageSessionDuration', 'TYPE_SECONDS'], ['purchaseRevenue', 'TYPE_CURRENCY']],
    rows: [
      [['20261101', '/2024/sale', 'Sale'], [1200, '0.6123', '95.5', '1499.9']],
      [['20261102', '/', '=HYPERLINK("http://bad.example")'], [80, '0.25', '12', '0']],
    ],
  });
  const { rt } = setUp({ data: dataFake(() => response) });
  const result = rt.callFromClient('createReport', reportInput({ dimensions: ['date', 'pagePath', 'pageTitle'], metrics: ['sessions', 'engagementRate', 'averageSessionDuration', 'purchaseRevenue'] }));
  assert.ok(result, 'the reply has no Date objects');
  assert.equal(result.message, 'Created report "Traffic by day" with 2 rows.');
  const values = rt.values('Traffic by day');
  assert.equal(values[0][0], 'Traffic by day');
  assert.equal(values[1][0], 'Google Analytics 4 property: Acme Website (ID 123456) · Account: Acme Corp');
  assert.equal(values[2][0], `Dates: ${dayInZone(-28)} to ${dayInZone(-1)} (Last 28 days)`);
  assert.match(values[3][0], /^Updated \d{4}-\d{2}-\d{2} \d{2}:\d{2} \(America\/New_York\) by AnalyticsFlow · 2 rows$/);
  assert.deepEqual(values[5], ['Date', 'Page path', 'Page title', 'Sessions', 'Engagement rate', 'Average session duration (seconds)', 'Purchase revenue (EUR)']);
  const [first, second] = values.slice(6);
  assert.equal(localDay(first[0]), '2026-11-01', 'GA4 dates (20261101) become dates in the spreadsheet\'s time zone');
  assert.deepEqual(first.slice(1), ['/2024/sale', 'Sale', 1200, 0.6123, 95.5, 1499.9]);
  assert.equal(second[2], '=HYPERLINK("http://bad.example")');
  assert.deepEqual(rt.formulas('Traffic by day'), [], 'a page title starting with = stays text');
  const formats = ['A7', 'D7', 'E7', 'F7', 'G7'].map(cell => sheetCall(rt, 'Traffic by day', `.getRange('${cell}').getNumberFormat()`));
  assert.deepEqual(formats, ['yyyy-mm-dd', '#,##0', '0.00%', '#,##0.0', '#,##0.00']);
  assert.equal(sheetCall(rt, 'Traffic by day', '.getFrozenRows()'), 6);
  const [saved] = savedReports(rt);
  assert.equal(saved.lastRowCount, 2);
  assert.equal(saved.sheetName, 'Traffic by day');
  assert.equal(saved.lastStatus.ok, true);
});

test('large reports page through results and respect the row limit; the sheet grows as needed', () => {
  const rows = Array.from({ length: 1500 }, (_, i) => [[String(i)], [i]]);
  const data = dataFake(request => {
    const page = rows.slice(request.offset, request.offset + Math.min(request.limit, 700));
    return gaResponse({ dims: ['pagePath'], rows: page, rowCount: rows.length });
  });
  const { rt } = setUp({ data });
  rt.callFromClient('createReport', reportInput({ name: 'All pages', dimensions: ['pagePath'], maxRows: '1500' }));
  assert.deepEqual(data.requests.map(r => [r.request.offset, r.request.limit]), [[0, 1500], [700, 800], [1400, 100]]);
  assert.equal(rt.values('All pages').length, 6 + 1500);

  const limited = rt.callFromClient('createReport', reportInput({ name: 'Some pages', dimensions: ['pagePath'], maxRows: '1200' }));
  assert.match(limited.message, /Only the first 1,200 rows of 1,500 were written \(maximum rows\)/);
  assert.equal(rt.values('Some pages').length, 6 + 1200);
  assert.match(rt.values('Some pages')[3][0], /Only the first 1,200 rows of 1,500/);
});

test('invalid report settings get friendly messages and nothing is written', () => {
  const { rt, data } = setUp();
  rt.setValues('Budget', [['Not a report']]);
  rt.callFromClient('createReport', reportInput({ name: 'Existing' }));
  const cases = [
    [{ propertyId: '' }, /Choose a Google Analytics 4 property/],
    [{ propertyId: 'UA-1234-1' }, /Choose a Google Analytics 4 property/],
    [{ metrics: [] }, /at least one metric/],
    [{ metrics: Array.from({ length: 11 }, (_, i) => `metric${i}`) }, /at most 10 metrics/],
    [{ dimensions: Array.from({ length: 10 }, (_, i) => `dimension${i}`) }, /at most 9 dimensions/],
    [{ extraMetrics: 'bad name!' }, /"bad" is not a valid metric name|"name!" is not a valid metric name/],
    [{ dateRange: { preset: 'custom', startDate: '2026-02-10', endDate: '2026-02-01' } }, /start date must be on or before/],
    [{ dateRange: { preset: 'custom', startDate: '2014-01-01', endDate: '2014-02-01' } }, /no data before 2015-08-14/],
    [{ dateRange: { preset: 'custom', startDate: '2026-02-30', endDate: '2026-03-01' } }, /Enter the start and end date/],
    [{ filter: { field: 'pagePath', matchType: 'FULL_REGEXP', value: '(unclosed' } }, /not a valid regular expression/],
    [{ maxRows: '0' }, /Maximum rows must be a whole number/],
    [{ name: 'existing' }, /already a report named "existing"/],
    [{ name: 'Budget' }, /A sheet named "Budget" already exists/],
    [{ name: '' }, /Enter a report name/],
  ];
  const requestsBefore = data.requests.length;
  for (const [overrides, message] of cases) assert.throws(() => rt.call('createReport', reportInput(overrides)), message, JSON.stringify(overrides));
  assert.equal(data.requests.length, requestsBefore, 'no request was sent to Google Analytics');
  assert.deepEqual(rt.values('Budget'), [['Not a report']]);
  assert.equal(savedReports(rt).length, 1);
});

test('Google Analytics errors are explained and leave no empty sheet behind; empty and thresholded results are labelled', () => {
  const failing = setUp({ data: dataFake(() => { throw new Error('GoogleJsonResponseException: API call to analyticsdata.properties.runReport failed with error: Field users is not a valid metric. For a list of valid dimensions and metrics, see the documentation.'); }) });
  assert.throws(() => failing.rt.call('createReport', reportInput({ extraMetrics: 'users' })), /^Error: Could not run the report for Acme Website: Field users is not a valid metric\./);
  assert.deepEqual(failing.rt.sheetNames(), ['Sheet1'], 'no sheet was created');
  const denied = setUp({ data: dataFake(() => { throw new Error('User does not have sufficient permissions for this property.'); }) });
  assert.throws(() => denied.rt.call('createReport', reportInput()), /no access to it\. Ask an administrator/);

  const empty = setUp({ data: dataFake(() => gaResponse({ rows: [], metadata: { subjectToThresholding: true } })) });
  const result = empty.rt.callFromClient('createReport', reportInput());
  assert.match(result.message, /with 0 rows\. Google Analytics withheld some rows to protect user privacy \(thresholding\)\./);
  const values = empty.rt.values('Traffic by day');
  assert.deepEqual(values[5], ['Date', 'Sessions']);
  assert.equal(values[6][0], 'No data for these dates.');
});

test('relative date ranges are resolved in the spreadsheet\'s time zone like Google Analytics', () => {
  const { rt } = setUp();
  const resolve = preset => rt.call('resolveDateRange_', { preset }, TZ);
  const [y, m] = dayInZone(0).split('-').map(Number);
  const iso = (yy, mm, dd) => new Date(Date.UTC(yy, mm - 1, dd)).toISOString().slice(0, 10);
  assert.deepEqual({ ...resolve('today') }, { startDate: dayInZone(0), endDate: dayInZone(0), label: 'Today' });
  assert.deepEqual({ ...resolve('yesterday') }, { startDate: dayInZone(-1), endDate: dayInZone(-1), label: 'Yesterday' });
  assert.deepEqual({ ...resolve('last_7_days') }, { startDate: dayInZone(-7), endDate: dayInZone(-1), label: 'Last 7 days' });
  assert.deepEqual({ ...resolve('last_90_days') }, { startDate: dayInZone(-90), endDate: dayInZone(-1), label: 'Last 90 days' });
  assert.deepEqual({ ...resolve('this_month') }, { startDate: iso(y, m, 1), endDate: dayInZone(0), label: 'This month' });
  assert.deepEqual({ ...resolve('last_month') }, { startDate: iso(y, m - 1, 1), endDate: iso(y, m, 0), label: 'Last month' });
  assert.deepEqual({ ...resolve('this_year') }, { startDate: `${y}-01-01`, endDate: dayInZone(0), label: 'This year' });
  assert.deepEqual({ ...resolve('last_year') }, { startDate: `${y - 1}-01-01`, endDate: `${y - 1}-12-31`, label: 'Last year' });
});

test('preview shows the first 10 rows as text without writing a sheet or saving the report', () => {
  const rows = Array.from({ length: 25 }, (_, i) => [[`2026110${(i % 9) + 1}`], [1000 + i, '0.5']]);
  const { rt, data } = setUp({ data: dataFake(() => gaResponse({ mets: [['sessions', 'TYPE_INTEGER'], ['bounceRate', 'TYPE_FLOAT']], rows, rowCount: 25 })) });
  const preview = rt.callFromClient('previewReport', reportInput({ name: '', metrics: ['sessions', 'bounceRate'] }));
  assert.equal(data.requests[0].request.limit, 10);
  assert.deepEqual(preview.header, ['Date', 'Sessions', 'Bounce rate']);
  assert.deepEqual(preview.rows[0], ['2026-11-01', '1,000', '50.00%']);
  assert.equal(preview.rows.length, 10);
  assert.match(preview.message, /^25 rows for .* the first 10 are shown\.$/);
  assert.deepEqual(rt.sheetNames(), ['Sheet1']);
  assert.equal(savedReports(rt).length, 0);
});

test('edit, refresh, refresh all and delete: same sheet, status per report, deleted sheets come back', () => {
  let fail = false;
  const data = dataFake((request, property) => {
    if (fail && property === 'properties/333') throw new Error('Quota exhausted for this property.');
    return gaResponse({ dims: request.dimensions.map(d => d.name), mets: request.metrics.map(m => [m.name, 'TYPE_INTEGER']), rows: [[request.dimensions.map(() => '20261105'), request.metrics.map(() => 7)]] });
  });
  const { rt } = setUp({ data });
  const created = rt.callFromClient('createReport', reportInput()).report;
  const sheetId = sheetCall(rt, 'Traffic by day', '.getSheetId()');
  const updated = rt.callFromClient('createReport', reportInput({ id: created.id, name: 'Daily traffic', metrics: ['sessions', 'newUsers'] }));
  assert.equal(updated.message, 'Updated report "Daily traffic" with 1 row.');
  assert.deepEqual(rt.sheetNames(), ['Sheet1', 'Daily traffic'], 'the report sheet was renamed, not duplicated');
  assert.equal(sheetCall(rt, 'Daily traffic', '.getSheetId()'), sheetId);
  assert.deepEqual(rt.values('Daily traffic')[5], ['Date', 'Sessions', 'New users']);

  rt.callFromClient('createReport', reportInput({ name: 'Blog traffic', propertyId: 'properties/333', propertyName: 'Blog' }));
  fail = true;
  const all = rt.callFromClient('refreshAllReports');
  assert.equal(all.ok, false);
  assert.equal(all.refreshed, 1);
  assert.match(all.message, /Refreshed 1 of 2 reports\. 1 report failed: Blog traffic \(Could not run the report for Blog: Quota exhausted/);
  const blog = all.reports.find(r => r.name === 'Blog traffic');
  assert.equal(blog.lastStatus.ok, false);
  assert.equal(all.dashboard.failingReports, 1);
  assert.throws(() => rt.call('refreshReport', blog.id), /Quota exhausted/);
  fail = false;

  rt.eval("SpreadsheetApp.getActive().deleteSheet(SpreadsheetApp.getActive().getSheetByName('Daily traffic'))");
  const refreshed = rt.callFromClient('refreshReport', created.id);
  assert.match(refreshed.message, /^Refreshed "Daily traffic": 1 row for /);
  assert.ok(rt.sheetNames().includes('Daily traffic'), 'a deleted report sheet is created again');

  const deleted = rt.callFromClient('deleteReport', created.id, false);
  assert.equal(deleted.message, 'Report "Daily traffic" deleted. Its sheet was kept.');
  assert.ok(rt.sheetNames().includes('Daily traffic'));
  assert.deepEqual(deleted.reports.map(r => r.name), ['Blog traffic']);
});

test('report list sheet and dashboard use the real saved reports (no estimates)', () => {
  const { rt } = setUp({ data: dataFake(() => gaResponse({ rows: [[['20261101'], [1]], [['20261102'], [2]], [['20261103'], [3]]] })) });
  assert.throws(() => rt.call('exportReportList'), /no reports to list yet/);
  const empty = rt.callFromClient('getDashboardData');
  assert.deepEqual([empty.totalReports, empty.totalRows, empty.lastRefresh], [0, 0, '']);
  rt.callFromClient('createReport', reportInput({ autoRefresh: true }));
  rt.callFromClient('createReport', reportInput({ name: 'Second', filter: { field: 'country', matchType: 'EXACT', value: 'Germany', exclude: false } }));
  const dashboard = rt.callFromClient('getDashboardData');
  assert.deepEqual([dashboard.totalReports, dashboard.scheduledReports, dashboard.refreshedToday, dashboard.totalRows, dashboard.failingReports], [2, 1, 2, 6, 0]);
  assert.match(dashboard.lastRefresh, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  const exported = rt.callFromClient('exportReportList');
  assert.equal(exported.sheetName, 'AnalyticsFlow Reports');
  const list = rt.values('AnalyticsFlow Reports');
  assert.deepEqual(list[0], ['Report', 'Sheet', 'Property', 'Property ID', 'Dates', 'Metrics', 'Dimensions', 'Filter', 'Scheduled', 'Last refreshed', 'Rows', 'Status']);
  assert.deepEqual(list[1].slice(0, 9), ['Second', 'Second', 'Acme Website', '123456', 'Last 28 days', 'Sessions', 'Date', 'Country is exactly "Germany"', 'No']);
  const traffic = list[2];
  assert.deepEqual([traffic[0], traffic[8], traffic[10], traffic[11]], ['Traffic by day', 'Yes', 3, 'OK']);
  assert.match(traffic[9], /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
});

test('schedule: one trigger in the spreadsheet\'s time zone, refreshes the ticked reports and emails on failure', () => {
  let fail = false;
  const data = dataFake(() => {
    if (fail) throw new Error('Service unavailable');
    return gaResponse({ rows: [[['20261101'], [5]]] });
  });
  const { rt } = setUp({ data });
  assert.throws(() => rt.call('saveSchedule', { frequency: 'daily', hour: 6, reportIds: [] }), /Create a report first/);
  const a = rt.callFromClient('createReport', reportInput({ name: 'A' })).report;
  const b = rt.callFromClient('createReport', reportInput({ name: 'B' })).report;
  assert.throws(() => rt.call('saveSchedule', { frequency: 'daily', hour: 6, reportIds: [] }), /Tick at least one report/);
  assert.throws(() => rt.call('saveSchedule', { frequency: 'hourly', everyHours: 3, reportIds: [a.id] }), /every 1, 2, 4, 6, 8 or 12 hours/);
  assert.throws(() => rt.call('saveSchedule', { frequency: 'monthly', monthDay: 31, hour: 1, reportIds: [a.id] }), /day of the month from 1 to 28/);

  const saved = rt.callFromClient('saveSchedule', { frequency: 'monthly', monthDay: 15, hour: 0, notify: 'failures', reportIds: [a.id] });
  assert.equal(saved.message, 'Schedule saved: on day 15 of every month around 00:00 (America/New_York).');
  assert.equal(saved.email, 'tester@example.com');
  assert.deepEqual(rt.state.triggers.map(t => t._spec), [{ handler: 'executeScheduledRefresh', onMonthDay: 15, atHour: 0, tz: TZ }]);
  assert.deepEqual(saved.reports.map(r => [r.name, r.autoRefresh]), [['A', true], ['B', false]]);
  rt.callFromClient('saveSchedule', { frequency: 'weekly', weekDay: 'MONDAY', hour: 7, notify: 'failures', reportIds: [a.id, b.id] });
  assert.equal(rt.state.triggers.length, 1, 'saving again replaces the trigger (one per user and spreadsheet)');
  assert.equal(rt.state.triggers[0]._spec.onWeekDay, 'MONDAY');

  const triggerUid = rt.state.triggers[0].getUniqueId();
  rt.call('executeScheduledRefresh', { triggerUid });
  assert.equal(rt.state.emails.length, 0, 'no email when everything worked and notify = failures');
  assert.equal(rt.callFromClient('getScheduleData').schedule.lastRun.ok, true);
  fail = true;
  rt.call('executeScheduledRefresh', { triggerUid });
  assert.equal(rt.state.emails.length, 1);
  assert.equal(rt.state.emails[0].to, 'tester@example.com');
  assert.equal(rt.state.emails[0].service, 'MailApp');
  assert.match(rt.state.emails[0].subject, /report refresh problems in "Marketing KPIs"/);
  assert.match(rt.state.emails[0].body, /- A: FAILED - Could not run the report for Acme Website: Service unavailable/);
  assert.match(rt.state.emails[0].body, /Open the spreadsheet: https:\/\//);
  assert.equal(rt.callFromClient('getScheduleData').schedule.lastRun.ok, false);

  rt.state.properties.user.clear();
  rt.call('executeScheduledRefresh', { triggerUid });
  assert.equal(rt.state.triggers.length, 0, 'a trigger without a schedule (e.g. from 1.0) removes itself');
  rt.callFromClient('saveSchedule', { frequency: 'hourly', everyHours: 4, notify: 'never', reportIds: [a.id] });
  const removed = rt.callFromClient('removeSchedule');
  assert.equal(removed.message, 'Schedule removed. Your reports are kept.');
  assert.equal(rt.state.triggers.length, 0);
  assert.equal(removed.schedule, null);
});

test('Quick Report: one click with a default property, updates instead of duplicating; otherwise opens the sidebar ready to go', () => {
  const answers = [];
  const { rt, data } = setUp({ uiResponses: { alert: () => answers.shift() ?? 'OK' } });
  rt.call('createQuickReport');
  assert.equal(rt.lastUi().type, 'sidebar');
  assert.match(rt.lastUi().html, /const APPLY_QUICK_TEMPLATE = 'true' === 'true';/);
  assert.equal(data.requests.length, 0);

  rt.callFromClient('saveSettings', { defaultPropertyId: PROPERTY, defaultPropertyName: 'Acme Website', defaultDateRange: 'last_7_days', maxRows: 500 });
  rt.call('createQuickReport');
  assert.equal(rt.state.alerts.at(-1).title, 'Quick Report');
  assert.equal(rt.state.alerts.at(-1).prompt, 'Created report "Traffic overview - Acme Website" with 2 rows.');
  const request = data.requests[0].request;
  assert.deepEqual(request.metrics.map(m => m.name), ['sessions', 'activeUsers', 'newUsers', 'screenPageViews', 'engagementRate']);
  assert.deepEqual(request.dimensions.map(d => d.name), ['date']);
  assert.equal(request.limit, 500, 'the default maximum rows from Settings');
  rt.call('createQuickReport');
  assert.match(rt.state.alerts.at(-1).prompt, /^Updated report "Traffic overview - Acme Website"/);
  assert.equal(savedReports(rt).length, 1);
});

test('settings and the property manager: validation, defaults, and the property list in a sheet', () => {
  const { rt } = setUp();
  const defaults = rt.callFromClient('getSettings');
  assert.deepEqual([defaults.defaultDateRange, defaults.maxRows, defaults.timeZone], ['last_28_days', 10000, TZ]);
  for (const [settings, message] of [
    [{ defaultPropertyId: '123', defaultDateRange: 'last_7_days', maxRows: 10 }, /Choose the default property/],
    [{ defaultPropertyId: '', defaultDateRange: 'custom', maxRows: 10 }, /Choose a default date range/],
    [{ defaultPropertyId: '', defaultDateRange: 'last_7_days', maxRows: 100001 }, /Maximum rows must be a whole number from 1 to 100,000/],
  ]) assert.throws(() => rt.call('saveSettings', settings), message);
  const saved = rt.callFromClient('setDefaultProperty', 'properties/333', 'Blog');
  assert.deepEqual([saved.settings.defaultPropertyId, saved.settings.defaultPropertyName], ['properties/333', 'Blog']);
  assert.equal(rt.callFromClient('getSidebarData').settings.defaultPropertyName, 'Blog');
  const exported = rt.callFromClient('exportPropertyList');
  assert.equal(exported.message, 'Copied 3 properties to sheet "GA4 Properties".');
  assert.deepEqual(rt.values('GA4 Properties'), [
    ['Account', 'Account ID', 'Property', 'Property ID', 'Type'],
    ['Acme Corp', '1', 'Acme EU (sub)', '222', 'Subproperty'],
    ['Acme Corp', '1', 'Acme Website', '123456', 'GA4'],
    ['Blog Ltd', '2', 'Blog', '333', 'GA4'],
  ]);
});

test('the owner\'s defaults and menu: the summary email after every scheduled run, Report Builder, and every field of the 2.0 catalog', () => {
  const { rt } = setUp();
  const a = rt.callFromClient('createReport', reportInput({ name: 'A' })).report;
  const saved = rt.callFromClient('saveSchedule', { frequency: 'daily', hour: 6, reportIds: [a.id] });
  assert.equal(saved.schedule.notify, 'always', 'when the choice is not made, the summary is emailed after every run, as before');
  rt.call('executeScheduledRefresh', { triggerUid: rt.state.triggers[0].getUniqueId() });
  assert.equal(rt.state.emails.length, 1, 'a successful run is reported too');
  assert.match(rt.state.emails[0].subject, /refreshed|Marketing KPIs/);

  rt.call('onOpen', rt.openEvent());
  assert.ok(rt.menuItems().some(item => item.caption === 'Report Builder' && item.functionName === 'openReportBuilder'));
  rt.call('openReportBuilder');
  assert.equal(rt.lastUi().type, 'sidebar', 'Report Builder opens the sidebar on its Create tab');

  const catalog = rt.callFromClient('getFieldCatalog');
  const ids = list => list.map(field => field.id);
  for (const metric of ['sessions', 'totalUsers', 'activeUsers', 'newUsers', 'screenPageViews', 'eventCount', 'bounceRate', 'engagementRate', 'averageSessionDuration', 'totalRevenue']) {
    assert.ok(ids(catalog.metrics).includes(metric), metric);
  }
  assert.ok(ids(catalog.metrics).includes('keyEvents') && !ids(catalog.metrics).includes('conversions'), '"Conversions" is "Key events" in GA4');
  for (const dimension of ['date', 'sessionSource', 'sessionMedium', 'sessionCampaignName', 'pagePath', 'pageTitle', 'deviceCategory', 'country', 'city', 'browser', 'operatingSystem']) {
    assert.ok(ids(catalog.dimensions).includes(dimension), dimension);
  }
});
