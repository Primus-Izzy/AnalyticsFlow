/**
 * AnalyticsFlow reports: saved report definitions, GA4 report requests (Google Analytics Data
 * API, properties.runReport), report sheets, refreshes, the report list and the dashboard.
 */

const REPORT_PREFIX = 'ANALYTICSFLOW_REPORT_';
const REPORT_HEADER_ROW = 6;
const MAX_ROWS_PER_REQUEST = 100000;
const PREVIEW_ROWS = 10;
const REFRESH_TIME_BUDGET_MS = 300000;
/** GA4 string filter match types, described for including and for excluding rows. */
const MATCH_TYPES = {
  CONTAINS: ['contains', 'does not contain'],
  EXACT: ['is exactly', 'is not'],
  BEGINS_WITH: ['begins with', 'does not begin with'],
  ENDS_WITH: ['ends with', 'does not end with'],
  FULL_REGEXP: ['matches the regular expression', 'does not match the regular expression']
};
const TIME_DIMENSIONS = ['date', 'dateHour', 'dateHourMinute', 'yearMonth', 'year', 'yearWeek', 'isoYearIsoWeek', 'week', 'month'];
const QUICK_REPORT = {
  metrics: ['sessions', 'activeUsers', 'newUsers', 'screenPageViews', 'engagementRate'],
  dimensions: ['date'],
  dateRange: { preset: 'last_28_days' }
};

// ---------------------------------------------------------------------------
// Public functions (sidebar and dialogs)
// ---------------------------------------------------------------------------

/** Saved reports of this spreadsheet. */
function getReports() {
  return listReports_();
}

/**
 * Runs a report in Google Analytics and writes it to a sheet named after the report. With the
 * id of an existing report, the report is updated and its sheet rewritten.
 */
function createReport(input) {
  input = input || {};
  return withDocumentLock_(() => {
    const existing = input.id ? readReport_(input.id) : null;
    if (input.id && !existing) throw new Error('This report was deleted in the meantime. Create it again.');
    const config = normalizeReportConfig_(input, existing);
    if (readAllReports_().some(report => report.id !== config.id && report.name.toLowerCase() === config.name.toLowerCase())) {
      throw new Error(`There is already a report named "${config.name}". Choose another name.`);
    }
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = existing ? findSheet_(existing.sheetName, existing.sheetId) : null;
    const sameName = ss.getSheetByName(config.name);
    if (sameName && (!sheet || sameName.getSheetId() !== sheet.getSheetId())) {
      throw new Error(`A sheet named "${config.name}" already exists. Choose another report name, or rename that sheet.`);
    }
    const outcome = fetchReportTable_(config); // before touching any sheet, so a failed request changes nothing
    if (!sheet) sheet = ss.insertSheet(config.name);
    else if (sheet.getName() !== config.name) sheet.setName(config.name);
    writeReportSheet_(sheet, config, outcome);
    const message = `${existing ? 'Updated' : 'Created'} report "${config.name}" with ${plural_(outcome.table.rows.length, 'row')}.${outcome.notes.length ? ' ' + outcome.notes.join(' ') : ''}`;
    recordRefresh_(config, sheet, { ok: true, rows: outcome.table.rows.length, message: message });
    sheet.activate();
    return { ok: true, message: message, report: publicReport_(config), reports: listReports_(), dashboard: getDashboardData() };
  });
}

/** Runs the report settings for a quick look (first 10 rows), without writing anything. */
function previewReport(input) {
  const config = normalizeReportConfig_(Object.assign({}, input || {}, { name: (input && input.name) || 'Preview', maxRows: PREVIEW_ROWS }), null);
  const outcome = fetchReportTable_(config);
  return {
    header: outcome.table.header,
    rows: outcome.table.rows.map(row => row.map((value, index) => displayValue_(value, outcome.table.formats[index]))),
    totalRows: outcome.totalRows,
    dates: outcome.dates.startDate + ' to ' + outcome.dates.endDate,
    message: outcome.totalRows
      ? `${plural_(outcome.totalRows, 'row')} for ${outcome.dates.startDate} to ${outcome.dates.endDate}${outcome.totalRows > PREVIEW_ROWS ? `; the first ${PREVIEW_ROWS} are shown` : ''}.`
      : `No data for ${outcome.dates.startDate} to ${outcome.dates.endDate}.`
  };
}

/** Refreshes one report with the current data (relative date ranges move forward). */
function refreshReport(reportId) {
  return withDocumentLock_(() => {
    const config = readReport_(String(reportId || ''));
    if (!config) throw new Error('This report no longer exists.');
    const result = refreshOne_(config);
    if (!result.ok) throw new Error(result.message);
    return { ok: true, message: result.message, reports: listReports_(), dashboard: getDashboardData() };
  });
}

/** Refreshes every saved report (or only those included in the schedule). */
function refreshAllReports(options) {
  const onlyScheduled = !!(options && options.onlyScheduled);
  return withDocumentLock_(() => {
    const started = Date.now();
    const reports = readAllReports_().filter(report => !onlyScheduled || report.autoRefresh);
    const results = [];
    reports.forEach(report => {
      if (Date.now() - started > REFRESH_TIME_BUDGET_MS) {
        results.push({ name: report.name, ok: false, skipped: true, rows: 0, message: 'Not refreshed: Apps Script\'s time limit was near. Refresh it on its own.' });
        return;
      }
      results.push(Object.assign({ name: report.name }, refreshOne_(report)));
    });
    const refreshed = results.filter(result => result.ok).length;
    const failed = results.length - refreshed;
    let message;
    if (!results.length) message = onlyScheduled ? 'No reports are included in the schedule.' : 'There are no reports to refresh yet. Create one in the sidebar first.';
    else message = `Refreshed ${refreshed} of ${plural_(results.length, 'report')}.${failed ? ` ${plural_(failed, 'report')} failed: ${results.filter(r => !r.ok).map(r => `${r.name} (${r.message})`).join('; ')}` : ''}`;
    return { ok: failed === 0, total: results.length, refreshed: refreshed, failed: failed, results: results, message: message, reports: listReports_(), dashboard: getDashboardData() };
  });
}

/** Menu: refreshes all reports and shows the result. */
function refreshAllReportsFromMenu() {
  const ui = SpreadsheetApp.getUi();
  let result;
  try {
    result = refreshAllReports();
  } catch (error) {
    ui.alert('Refresh All Reports', cleanMessage_(error), ui.ButtonSet.OK);
    return;
  }
  ui.alert(result.ok ? 'Reports refreshed' : 'Refresh finished with errors', result.message, ui.ButtonSet.OK);
}

/** Shows the sheet of a report. */
function openReportSheet(reportId) {
  const config = readReport_(String(reportId || ''));
  if (!config) throw new Error('This report no longer exists.');
  const sheet = findSheet_(config.sheetName, config.sheetId);
  if (!sheet) throw new Error(`The sheet of "${config.name}" was deleted. Click Refresh to create it again.`);
  sheet.activate();
  return { sheetName: sheet.getName() };
}

/** Deletes a saved report; with deleteSheet, also its sheet. */
function deleteReport(reportId, deleteSheet) {
  return withDocumentLock_(() => {
    const config = readReport_(String(reportId || ''));
    if (!config) return { reports: listReports_(), dashboard: getDashboardData(), message: 'That report was already deleted.' };
    PropertiesService.getDocumentProperties().deleteProperty(REPORT_PREFIX + config.id);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = findSheet_(config.sheetName, config.sheetId);
    let note = ' Its sheet was kept.';
    if (deleteSheet === true && sheet) {
      if (ss.getSheets().length > 1) {
        ss.deleteSheet(sheet);
        note = ' Its sheet was deleted.';
      } else {
        note = ' Its sheet was kept because it is the only sheet.';
      }
    }
    return { reports: listReports_(), dashboard: getDashboardData(), message: `Report "${config.name}" deleted.${sheet ? note : ''}` };
  });
}

/** Writes the list of saved reports to an "AnalyticsFlow Reports" sheet. */
function exportReportList() {
  const reports = readAllReports_();
  if (!reports.length) throw new Error('There are no reports to list yet.');
  const timeZone = spreadsheetTimeZone_();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('AnalyticsFlow Reports') || ss.insertSheet('AnalyticsFlow Reports');
  const header = ['Report', 'Sheet', 'Property', 'Property ID', 'Dates', 'Metrics', 'Dimensions', 'Filter', 'Scheduled', 'Last refreshed', 'Rows', 'Status'];
  const rows = reports.map(report => [
    report.name,
    report.sheetName || '',
    report.propertyName,
    report.propertyId.replace('properties/', ''),
    dateRangeLabel_(report.dateRange),
    report.metrics.map(fieldLabel_).join(', '),
    report.dimensions.map(fieldLabel_).join(', '),
    report.filter ? filterText_(report.filter) : '',
    report.autoRefresh ? 'Yes' : 'No',
    formatIso_(report.lastRefreshed, timeZone),
    report.lastRowCount || 0,
    report.lastStatus ? (report.lastStatus.ok ? 'OK' : 'Failed: ' + report.lastStatus.message) : ''
  ].map(value => (typeof value === 'string' ? textCell_(value) : value)));
  sheet.clearContents();
  ensureSheetSize_(sheet, rows.length + 1, header.length);
  sheet.getRange(1, 1, rows.length + 1, header.length).setValues([header].concat(rows));
  sheet.getRange(1, 1, 1, header.length).setFontWeight('bold');
  if (sheet.getFrozenRows() === 0) sheet.setFrozenRows(1);
  return { sheetName: sheet.getName(), message: `Listed ${plural_(reports.length, 'report')} in sheet "${sheet.getName()}".` };
}

/** Numbers for the sidebar's Dashboard tab, from the saved reports. */
function getDashboardData() {
  const reports = readAllReports_();
  const timeZone = spreadsheetTimeZone_();
  const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
  const refreshed = reports.filter(report => report.lastRefreshed).sort((a, b) => (a.lastRefreshed < b.lastRefreshed ? 1 : -1));
  return {
    totalReports: reports.length,
    scheduledReports: reports.filter(report => report.autoRefresh).length,
    refreshedToday: reports.filter(report => report.lastRefreshed && new Date(report.lastRefreshed).getTime() > dayAgo).length,
    failingReports: reports.filter(report => report.lastStatus && !report.lastStatus.ok).length,
    totalRows: reports.reduce((sum, report) => sum + (report.lastRowCount || 0), 0),
    lastRefresh: refreshed.length ? formatIso_(refreshed[0].lastRefreshed, timeZone) : '',
    recent: refreshed.slice(0, 5).map(report => ({
      name: report.name,
      at: formatIso_(report.lastStatus && report.lastStatus.at ? report.lastStatus.at : report.lastRefreshed, timeZone),
      ok: !report.lastStatus || report.lastStatus.ok,
      rows: report.lastRowCount || 0,
      message: report.lastStatus ? report.lastStatus.message : ''
    }))
  };
}

/**
 * Menu: creates (or refreshes) a "Traffic overview" report for the default property. Without a
 * default property, opens the sidebar with the quick report fields selected.
 */
function createQuickReport() {
  const settings = getSettings();
  if (!settings.defaultPropertyId) {
    showSidebar_(true);
    return;
  }
  const ui = SpreadsheetApp.getUi();
  const name = truncate_('Traffic overview - ' + (settings.defaultPropertyName || settings.defaultPropertyId), 90);
  const existing = readAllReports_().filter(report => report.name.toLowerCase() === name.toLowerCase())[0];
  try {
    const result = createReport(Object.assign({}, QUICK_REPORT, {
      id: existing ? existing.id : '',
      name: name,
      propertyId: settings.defaultPropertyId,
      propertyName: settings.defaultPropertyName,
      maxRows: settings.maxRows,
      autoRefresh: existing ? existing.autoRefresh : false
    }));
    ui.alert('Quick Report', result.message, ui.ButtonSet.OK);
  } catch (error) {
    ui.alert('Quick Report', cleanMessage_(error), ui.ButtonSet.OK);
  }
}

// ---------------------------------------------------------------------------
// Report definitions
// ---------------------------------------------------------------------------

function readAllReports_() {
  const all = PropertiesService.getDocumentProperties().getProperties();
  return Object.keys(all)
    .filter(key => key.indexOf(REPORT_PREFIX) === 0)
    .map(key => parseJson_(all[key]))
    .filter(report => report && report.id && report.name)
    .sort((a, b) => a.name.localeCompare(b.name));
}

function readReport_(reportId) {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(reportId)) return null;
  return parseJson_(PropertiesService.getDocumentProperties().getProperty(REPORT_PREFIX + reportId));
}

function saveReport_(config) {
  PropertiesService.getDocumentProperties().setProperty(REPORT_PREFIX + config.id, JSON.stringify(config));
}

function listReports_() {
  return readAllReports_().map(publicReport_);
}

function publicReport_(config) {
  const timeZone = spreadsheetTimeZone_();
  return {
    id: config.id,
    name: config.name,
    sheetName: config.sheetName || '',
    propertyId: config.propertyId,
    propertyName: config.propertyName,
    accountName: config.accountName || '',
    dateRange: config.dateRange,
    dateRangeLabel: dateRangeLabel_(config.dateRange),
    metrics: config.metrics,
    dimensions: config.dimensions,
    metricLabels: config.metrics.map(fieldLabel_),
    dimensionLabels: config.dimensions.map(fieldLabel_),
    filter: config.filter || null,
    filterText: config.filter ? filterText_(config.filter) : '',
    maxRows: config.maxRows,
    autoRefresh: config.autoRefresh === true,
    lastRefreshed: formatIso_(config.lastRefreshed, timeZone),
    lastRowCount: config.lastRowCount || 0,
    lastStatus: config.lastStatus ? { ok: config.lastStatus.ok === true, message: String(config.lastStatus.message || ''), at: formatIso_(config.lastStatus.at, timeZone) } : null
  };
}

/** Validates report settings from the sidebar (throws a friendly error). */
function normalizeReportConfig_(input, existing) {
  const name = String(input.name || '').trim();
  if (!name) throw new Error('Enter a report name.');
  if (name.length > 90) throw new Error('Use a report name of at most 90 characters.');
  if (/[\u0000-\u001f]/.test(name)) throw new Error('The report name contains invalid characters.');
  const propertyId = String(input.propertyId || '').trim();
  if (!/^properties\/\d+$/.test(propertyId)) throw new Error('Choose a Google Analytics 4 property.');
  const metrics = fieldList_(input.metrics, input.extraMetrics, 'metric');
  const dimensions = fieldList_(input.dimensions, input.extraDimensions, 'dimension');
  if (!metrics.length) throw new Error('Choose at least one metric.');
  if (metrics.length > 10) throw new Error('Google Analytics allows at most 10 metrics in one report.');
  if (dimensions.length > 9) throw new Error('Google Analytics allows at most 9 dimensions in one report.');
  const settings = getSettings();
  const maxRowsInput = input.maxRows === undefined || input.maxRows === null || String(input.maxRows).trim() === '' ? settings.maxRows : Number(input.maxRows);
  if (!Number.isInteger(maxRowsInput) || maxRowsInput < 1 || maxRowsInput > MAX_ROWS_LIMIT) {
    throw new Error(`Maximum rows must be a whole number from 1 to ${MAX_ROWS_LIMIT.toLocaleString('en-US')}.`);
  }
  return {
    id: existing ? existing.id : Utilities.getUuid(),
    name: name,
    propertyId: propertyId,
    propertyName: truncate_(String(input.propertyName || (existing && existing.propertyId === propertyId ? existing.propertyName : '') || propertyId), 150),
    accountName: truncate_(String(input.accountName || (existing && existing.propertyId === propertyId ? existing.accountName : '') || ''), 150),
    dateRange: normalizeDateRange_(input.dateRange),
    metrics: metrics,
    dimensions: dimensions,
    filter: normalizeFilter_(input.filter),
    maxRows: maxRowsInput,
    autoRefresh: input.autoRefresh === true,
    sheetName: existing ? existing.sheetName : '',
    sheetId: existing ? existing.sheetId : null,
    created: existing ? existing.created : new Date().toISOString(),
    lastRefreshed: existing ? existing.lastRefreshed || '' : '',
    lastRowCount: existing ? existing.lastRowCount || 0 : 0,
    lastStatus: existing ? existing.lastStatus || null : null
  };
}

/** Chosen fields plus extra API names typed by the user (custom dimensions/metrics). */
function fieldList_(chosen, extra, kind) {
  const names = [];
  (Array.isArray(chosen) ? chosen : []).concat(String(extra || '').split(/[\s,]+/)).forEach(value => {
    const name = String(value || '').trim();
    if (!name) return;
    if (!/^[A-Za-z][A-Za-z0-9_]*(:[A-Za-z0-9_]+)?$/.test(name) || name.length > 100) {
      throw new Error(`"${truncate_(name, 40)}" is not a valid ${kind} name. Use Google Analytics API names, for example ${kind === 'metric' ? 'sessions or customEvent:value' : 'pagePath or customEvent:plan'}.`);
    }
    if (names.indexOf(name) < 0) names.push(name);
  });
  return names;
}

function normalizeDateRange_(range) {
  const preset = range && DATE_PRESETS[range.preset] ? range.preset : '';
  if (!preset) throw new Error('Choose a date range.');
  if (preset !== 'custom') return { preset: preset };
  const startDate = String(range.startDate || '');
  const endDate = String(range.endDate || '');
  if (!isIsoDate_(startDate) || !isIsoDate_(endDate)) throw new Error('Enter the start and end date of the custom date range.');
  if (startDate > endDate) throw new Error('The start date must be on or before the end date.');
  if (startDate < '2015-08-14') throw new Error('Google Analytics 4 has no data before 2015-08-14.');
  return { preset: 'custom', startDate: startDate, endDate: endDate };
}

function isIsoDate_(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().slice(0, 10) === text;
}

/**
 * The actual dates of a date range, calculated in the spreadsheet's time zone. "Last N days"
 * ends yesterday, like in Google Analytics.
 */
function resolveDateRange_(range, timeZone) {
  const today = Utilities.formatDate(new Date(), timeZone, 'yyyy-MM-dd').split('-').map(Number);
  const [year, month, day] = today;
  const iso = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
  const daysAgo = n => iso(year, month, day - n);
  const label = DATE_PRESETS[range.preset];
  switch (range.preset) {
    case 'today':
      return { startDate: daysAgo(0), endDate: daysAgo(0), label: label };
    case 'yesterday':
      return { startDate: daysAgo(1), endDate: daysAgo(1), label: label };
    case 'last_7_days':
      return { startDate: daysAgo(7), endDate: daysAgo(1), label: label };
    case 'last_28_days':
      return { startDate: daysAgo(28), endDate: daysAgo(1), label: label };
    case 'last_30_days':
      return { startDate: daysAgo(30), endDate: daysAgo(1), label: label };
    case 'last_90_days':
      return { startDate: daysAgo(90), endDate: daysAgo(1), label: label };
    case 'this_month':
      return { startDate: iso(year, month, 1), endDate: daysAgo(0), label: label };
    case 'last_month':
      return { startDate: iso(year, month - 1, 1), endDate: iso(year, month, 0), label: label };
    case 'this_year':
      return { startDate: iso(year, 1, 1), endDate: daysAgo(0), label: label };
    case 'last_year':
      return { startDate: iso(year - 1, 1, 1), endDate: iso(year - 1, 12, 31), label: label };
    default:
      return { startDate: range.startDate, endDate: range.endDate, label: label };
  }
}

function dateRangeLabel_(range) {
  if (!range) return '';
  return range.preset === 'custom' ? `${range.startDate} to ${range.endDate}` : DATE_PRESETS[range.preset] || '';
}

function normalizeFilter_(filter) {
  if (!filter || !String(filter.value || '').trim()) return null;
  const field = String(filter.field || '').trim();
  if (!/^[A-Za-z][A-Za-z0-9_]*(:[A-Za-z0-9_]+)?$/.test(field)) throw new Error('Choose the dimension to filter on.');
  const matchType = MATCH_TYPES[filter.matchType] ? filter.matchType : 'CONTAINS';
  const value = String(filter.value).trim();
  if (value.length > 300) throw new Error('The filter value is too long.');
  if (matchType === 'FULL_REGEXP') {
    try {
      new RegExp(value);
    } catch (error) {
      throw new Error('The filter is not a valid regular expression.');
    }
  }
  return { field: field, matchType: matchType, value: value, exclude: filter.exclude === true };
}

function filterText_(filter) {
  return `${fieldLabel_(filter.field)} ${MATCH_TYPES[filter.matchType][filter.exclude ? 1 : 0]} "${filter.value}"`;
}

/** Friendly name of a GA4 field (its API name for custom fields). */
function fieldLabel_(apiName) {
  const known = GA4_METRICS.concat(GA4_DIMENSIONS).filter(field => field.id === apiName)[0];
  return known ? known.name : apiName;
}

// ---------------------------------------------------------------------------
// Running reports (Google Analytics Data API)
// ---------------------------------------------------------------------------

function buildReportRequest_(config, dates, limit, offset) {
  const timeDimension = config.dimensions.filter(name => TIME_DIMENSIONS.indexOf(name) >= 0)[0];
  const request = {
    dateRanges: [{ startDate: dates.startDate, endDate: dates.endDate }],
    dimensions: config.dimensions.map(name => ({ name: name })),
    metrics: config.metrics.map(name => ({ name: name })),
    orderBys: timeDimension
      ? [{ dimension: { dimensionName: timeDimension }, desc: false }]
      : [{ metric: { metricName: config.metrics[0] }, desc: true }],
    limit: limit,
    offset: offset,
    keepEmptyRows: false
  };
  if (config.filter) {
    const expression = { filter: { fieldName: config.filter.field, stringFilter: { matchType: config.filter.matchType, value: config.filter.value, caseSensitive: false } } };
    request.dimensionFilter = config.filter.exclude ? { notExpression: expression } : expression;
  }
  return request;
}

/** Runs the report (paging through results up to the row limit) and converts it to sheet values. */
function fetchReportTable_(config) {
  const timeZone = spreadsheetTimeZone_();
  const dates = resolveDateRange_(config.dateRange, timeZone);
  const rows = [];
  let first = null;
  let totalRows = 0;
  let offset = 0;
  let requests = 0;
  do {
    const limit = Math.min(config.maxRows - rows.length, MAX_ROWS_PER_REQUEST);
    let response;
    try {
      response = AnalyticsData.Properties.runReport(buildReportRequest_(config, dates, limit, offset), config.propertyId);
    } catch (error) {
      throw new Error(analyticsErrorMessage_(error, `run the report for ${config.propertyName}`));
    }
    requests++;
    if (!first) first = response || {};
    const page = response && Array.isArray(response.rows) ? response.rows : [];
    totalRows = Number(response && response.rowCount) || totalRows || page.length;
    page.slice(0, config.maxRows - rows.length).forEach(row => rows.push(row));
    offset += page.length;
    if (!page.length) break;
  } while (rows.length < config.maxRows && offset < totalRows && requests < 20);

  const table = reportTable_(config, first, rows, timeZone);
  const metadata = first.metadata || {};
  const notes = [];
  if (totalRows > rows.length) notes.push(`Only the first ${plural_(rows.length, 'row')} of ${totalRows.toLocaleString('en-US')} were written (maximum rows).`);
  if (metadata.subjectToThresholding) notes.push('Google Analytics withheld some rows to protect user privacy (thresholding).');
  if (metadata.dataLossFromOtherRow) notes.push('Some values are grouped into "(other)" by Google Analytics.');
  if (metadata.samplingMetadatas && metadata.samplingMetadatas.length) notes.push('The data is sampled.');
  return { table: table, dates: dates, totalRows: Math.max(totalRows, rows.length), notes: notes };
}

/** Header, rows and number formats from a runReport response. */
function reportTable_(config, response, rows, timeZone) {
  const dimensionNames = (response.dimensionHeaders || config.dimensions.map(name => ({ name: name }))).map(header => String(header.name));
  const metricHeaders = (response.metricHeaders || config.metrics.map(name => ({ name: name, type: '' }))).map(header => ({ name: String(header.name), type: String(header.type || '') }));
  const currency = response.metadata && response.metadata.currencyCode ? String(response.metadata.currencyCode) : '';
  const header = dimensionNames.map(fieldLabel_).concat(metricHeaders.map(metric => metricLabel_(metric, currency)));
  const formats = dimensionNames.map(dimensionFormat_).concat(metricHeaders.map(metricFormat_));
  const values = rows.map(row => {
    const dimensions = dimensionNames.map((name, i) => dimensionCell_(name, row.dimensionValues && row.dimensionValues[i] ? row.dimensionValues[i].value : null, timeZone));
    const metrics = metricHeaders.map((metric, i) => metricCell_(row.metricValues && row.metricValues[i] ? row.metricValues[i].value : null));
    return dimensions.concat(metrics);
  });
  return { header: header, rows: values, formats: formats };
}

function metricLabel_(metric, currency) {
  const label = fieldLabel_(metric.name);
  if (metric.type === 'TYPE_CURRENCY' && currency) return `${label} (${currency})`;
  if (metric.type === 'TYPE_SECONDS') return `${label} (seconds)`;
  if (metric.type === 'TYPE_MILLISECONDS') return `${label} (ms)`;
  return label;
}

/** GA4 dimension value -> sheet value: dates become dates, everything else stays text. */
function dimensionCell_(name, value, timeZone) {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (name === 'date' && /^\d{8}$/.test(text)) {
    return Utilities.parseDate(`${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}`, timeZone, 'yyyy-MM-dd');
  }
  if (name === 'dateHour' && /^\d{10}$/.test(text)) {
    return Utilities.parseDate(`${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)} ${text.slice(8, 10)}:00`, timeZone, 'yyyy-MM-dd HH:mm');
  }
  if (name === 'yearMonth' && /^\d{6}$/.test(text)) return textCell_(`${text.slice(0, 4)}-${text.slice(4, 6)}`);
  return textCell_(text);
}

function dimensionFormat_(name) {
  if (name === 'date') return 'yyyy-mm-dd';
  if (name === 'dateHour') return 'yyyy-mm-dd hh:mm';
  return null;
}

/** GA4 metric values arrive as text ("1234", "0.6123"). */
function metricCell_(value) {
  if (value === null || value === undefined || value === '') return '';
  const number = Number(value);
  return isFinite(number) ? number : textCell_(String(value));
}

function metricFormat_(metric) {
  if (/Rate$/.test(metric.name)) return '0.00%';
  switch (metric.type) {
    case 'TYPE_INTEGER':
      return '#,##0';
    case 'TYPE_CURRENCY':
      return '#,##0.00';
    case 'TYPE_SECONDS':
      return '#,##0.0';
    case 'TYPE_MILLISECONDS':
      return '#,##0';
    case '':
      return null;
    default:
      return '#,##0.00';
  }
}

/** A sheet value as preview text, using the column's number format. */
function displayValue_(value, format) {
  if (Object.prototype.toString.call(value) === '[object Date]') {
    return Utilities.formatDate(value, spreadsheetTimeZone_(), format === 'yyyy-mm-dd hh:mm' ? 'yyyy-MM-dd HH:mm' : 'yyyy-MM-dd');
  }
  if (typeof value === 'number') {
    if (format === '0.00%') return (value * 100).toFixed(2) + '%';
    if (format === '#,##0') return Math.round(value).toLocaleString('en-US');
    if (format) return value.toLocaleString('en-US', { minimumFractionDigits: format === '#,##0.0' ? 1 : 2, maximumFractionDigits: format === '#,##0.0' ? 1 : 2 });
    return String(value);
  }
  return String(value).replace(/^'/, '');
}

/** Rewrites a report sheet: 4 lines about the report, the column headers in row 6, data below. */
function writeReportSheet_(sheet, config, outcome) {
  const timeZone = spreadsheetTimeZone_();
  const table = outcome.table;
  const columns = Math.max(table.header.length, 1);
  const dataRows = table.rows.length;
  const filter = config.filter ? ' · Filter: ' + filterText_(config.filter) : '';
  sheet.clear();
  ensureSheetSize_(sheet, REPORT_HEADER_ROW + Math.max(dataRows, 1), columns);
  sheet.getRange(1, 1, 4, 1).setValues([
    [textCell_(config.name)],
    [textCell_(`Google Analytics 4 property: ${config.propertyName} (${config.propertyId.replace('properties/', 'ID ')})${config.accountName ? ' · Account: ' + config.accountName : ''}`)],
    [textCell_(`Dates: ${outcome.dates.startDate} to ${outcome.dates.endDate} (${outcome.dates.label})${filter}`)],
    [textCell_(`Updated ${formatIso_(new Date().toISOString(), timeZone)} (${timeZone}) by AnalyticsFlow · ${plural_(dataRows, 'row')}${outcome.notes.length ? ' · ' + outcome.notes.join(' ') : ''}`)]
  ]);
  sheet.getRange(1, 1).setFontWeight('bold').setFontSize(14);
  sheet.getRange(2, 1, 3, 1).setFontColor('#5f6368');
  sheet.getRange(REPORT_HEADER_ROW, 1, 1, table.header.length).setValues([table.header]).setFontWeight('bold').setBackground('#fff3e0');
  if (dataRows) {
    sheet.getRange(REPORT_HEADER_ROW + 1, 1, dataRows, table.header.length).setValues(table.rows);
    table.formats.forEach((format, index) => {
      if (format) sheet.getRange(REPORT_HEADER_ROW + 1, index + 1, dataRows, 1).setNumberFormat(format);
    });
  } else {
    sheet.getRange(REPORT_HEADER_ROW + 1, 1).setValue('No data for these dates.').setFontColor('#5f6368');
  }
  sheet.setFrozenRows(REPORT_HEADER_ROW);
}

/** Refreshes one report; records and returns the outcome instead of throwing. */
function refreshOne_(config) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const outcome = fetchReportTable_(config);
    let sheet = findSheet_(config.sheetName, config.sheetId);
    if (!sheet) {
      if (ss.getSheetByName(config.name)) throw new Error(`Its sheet was deleted, and another sheet is now named "${config.name}".`);
      sheet = ss.insertSheet(config.name);
    }
    writeReportSheet_(sheet, config, outcome);
    const message = `${plural_(outcome.table.rows.length, 'row')} for ${outcome.dates.startDate} to ${outcome.dates.endDate}.${outcome.notes.length ? ' ' + outcome.notes.join(' ') : ''}`;
    recordRefresh_(config, sheet, { ok: true, rows: outcome.table.rows.length, message: message });
    return { ok: true, rows: outcome.table.rows.length, message: `Refreshed "${config.name}": ${message}` };
  } catch (error) {
    const message = cleanMessage_(error);
    recordRefresh_(config, null, { ok: false, rows: config.lastRowCount || 0, message: message });
    return { ok: false, rows: 0, message: message };
  }
}

function recordRefresh_(config, sheet, result) {
  const now = new Date().toISOString();
  if (sheet) {
    config.sheetName = sheet.getName();
    config.sheetId = sheet.getSheetId();
  }
  if (result.ok) {
    config.lastRefreshed = now;
    config.lastRowCount = result.rows;
  }
  config.lastStatus = { ok: result.ok, at: now, message: truncate_(result.message, 300) };
  saveReport_(config);
}

/** Finds a sheet by its ID (survives renames), then by name. */
function findSheet_(name, sheetId) {
  const sheets = SpreadsheetApp.getActiveSpreadsheet().getSheets();
  if (sheetId !== null && sheetId !== undefined && sheetId !== '') {
    const byId = sheets.filter(sheet => sheet.getSheetId() === Number(sheetId))[0];
    if (byId) return byId;
  }
  return name ? sheets.filter(sheet => sheet.getName() === name)[0] || null : null;
}

function cleanMessage_(error) {
  return truncate_(String(error && error.message ? error.message : error).replace(/^(Exception|Error):\s*/, ''), 500);
}
