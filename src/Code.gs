/**
 * AnalyticsFlow - Google Analytics 4 Data Integration for Google Sheets
 * Author: Isreal Oyarinde
 *
 * Pulls real GA4 data into spreadsheets via the Google Analytics Data API
 * (analyticsdata.googleapis.com) and lists properties via the Analytics Admin
 * API (analyticsadmin.googleapis.com), authenticated with the signed-in user's
 * own OAuth token. There is no sample-data path: if a request fails, the error
 * from Google is surfaced and nothing is written to the sheet.
 *
 * Universal Analytics is not supported. The UA Management API was retired by
 * Google and the code that called it has been removed.
 */

// Global constants
const ANALYTICSFLOW_VERSION = '1.1.0';
const SETTINGS_KEY = 'ANALYTICSFLOW_SETTINGS';
const DEFAULT_SETTINGS = { defaultPropertyId: '', defaultPropertyName: '', defaultDateRange: 'last_28_days', maxRows: 10000 };
const MAX_ROWS_LIMIT = 100000;

/**
 * GA4 metrics offered in the report builder (Google Analytics Data API names). Any other GA4
 * metric, including custom metrics, can be added by its API name.
 */
const GA4_METRICS = [
  { id: 'activeUsers', name: 'Active users', description: 'Users who engaged with your site or app' },
  { id: 'totalUsers', name: 'Total users', description: 'Users who triggered at least one event' },
  { id: 'newUsers', name: 'New users', description: 'Users who visited for the first time' },
  { id: 'sessions', name: 'Sessions', description: 'Sessions that started on your site or app' },
  { id: 'engagedSessions', name: 'Engaged sessions', description: 'Sessions longer than 10 seconds, with a key event or with 2+ views' },
  { id: 'engagementRate', name: 'Engagement rate', description: 'Engaged sessions as a share of all sessions' },
  { id: 'bounceRate', name: 'Bounce rate', description: 'Sessions that were not engaged, as a share of all sessions' },
  { id: 'screenPageViews', name: 'Views', description: 'Web pages and app screens viewed' },
  { id: 'screenPageViewsPerSession', name: 'Views per session', description: 'Views divided by sessions' },
  { id: 'averageSessionDuration', name: 'Average session duration', description: 'Average length of a session, in seconds' },
  { id: 'userEngagementDuration', name: 'User engagement time', description: 'Total time your site or app was in focus, in seconds' },
  { id: 'eventCount', name: 'Event count', description: 'Number of events' },
  { id: 'keyEvents', name: 'Key events', description: 'Number of key events (formerly called conversions)' },
  { id: 'sessionKeyEventRate', name: 'Session key event rate', description: 'Sessions with a key event, as a share of all sessions' },
  { id: 'ecommercePurchases', name: 'E-commerce purchases', description: 'Number of completed purchases' },
  { id: 'purchaseRevenue', name: 'Purchase revenue', description: 'Revenue from purchases' },
  { id: 'totalRevenue', name: 'Total revenue', description: 'Revenue from purchases, subscriptions and advertising' }
];

/** GA4 dimensions offered in the report builder (Google Analytics Data API names). */
const GA4_DIMENSIONS = [
  { id: 'date', name: 'Date', description: 'Day of the activity' },
  { id: 'yearMonth', name: 'Month', description: 'Year and month' },
  { id: 'dayOfWeekName', name: 'Day of week', description: 'Monday, Tuesday...' },
  { id: 'sessionDefaultChannelGroup', name: 'Default channel group', description: 'Organic Search, Direct, Paid Social...' },
  { id: 'sessionSource', name: 'Session source', description: 'Where the session came from (google, newsletter...)' },
  { id: 'sessionMedium', name: 'Session medium', description: 'organic, cpc, email, referral...' },
  { id: 'sessionSourceMedium', name: 'Session source / medium', description: 'Source and medium together' },
  { id: 'sessionCampaignName', name: 'Session campaign', description: 'Campaign of the session' },
  { id: 'landingPage', name: 'Landing page', description: 'First page of the session' },
  { id: 'pagePath', name: 'Page path', description: 'Path of the page (/blog/post)' },
  { id: 'pageTitle', name: 'Page title', description: 'Title of the page' },
  { id: 'hostName', name: 'Hostname', description: 'Domain of the page' },
  { id: 'eventName', name: 'Event name', description: 'Name of the event' },
  { id: 'deviceCategory', name: 'Device category', description: 'desktop, mobile or tablet' },
  { id: 'operatingSystem', name: 'Operating system', description: 'Windows, iOS, Android...' },
  { id: 'browser', name: 'Browser', description: 'Chrome, Safari...' },
  { id: 'country', name: 'Country', description: 'Country of the user' },
  { id: 'region', name: 'Region', description: 'Region or state of the user' },
  { id: 'city', name: 'City', description: 'City of the user' },
  { id: 'language', name: 'Language', description: 'Language setting of the browser or device' }
];

const DATE_PRESETS = {
  today: 'Today',
  yesterday: 'Yesterday',
  last_7_days: 'Last 7 days',
  last_28_days: 'Last 28 days',
  last_30_days: 'Last 30 days',
  last_90_days: 'Last 90 days',
  this_month: 'This month',
  last_month: 'Last month',
  this_year: 'This year',
  last_year: 'Last year',
  custom: 'Custom dates'
};

// ---------------------------------------------------------------------------
// Menu and dialogs
// ---------------------------------------------------------------------------

/**
 * Creates the menu when the spreadsheet is opened. Runs in every authorization mode, so it
 * only builds the menu.
 * @param {GoogleAppsScript.Events.SheetsOnOpen} e
 */
function onOpen(e) {
  SpreadsheetApp.getUi().createAddonMenu()
    .addItem('Open Analytics Connector', 'openAnalyticsConnector')
    .addItem('Quick Report', 'createQuickReport')
    .addSeparator()
    .addItem('Refresh All Reports', 'refreshAllReportsFromMenu')
    .addItem('Schedule Refreshes', 'openScheduler')
    .addSeparator()
    .addItem('Report Builder', 'openReportBuilder')
    .addItem('Property Manager', 'openPropertyManager')
    .addItem('Settings', 'openSettings')
    .addItem('Help', 'showHelp')
    .addToUi();
}

/**
 * Runs when the add-on is installed from the Google Workspace Marketplace, so the menu
 * appears without reloading the spreadsheet.
 * @param {GoogleAppsScript.Events.AddonOnInstall} e
 */
function onInstall(e) {
  onOpen(e);
}

/** Opens the main sidebar. */
function openAnalyticsConnector() {
  showSidebar_(false);
}

function showSidebar_(applyQuickTemplate) {
  const template = HtmlService.createTemplateFromFile('Sidebar');
  template.quickTemplate = applyQuickTemplate ? 'true' : 'false';
  SpreadsheetApp.getUi().showSidebar(template.evaluate().setTitle('AnalyticsFlow'));
}

/** Opens the sidebar on its Create tab, which is the report builder. */
function openReportBuilder() {
  showSidebar_(false);
}

/** Opens the Schedule Refreshes dialog. */
function openScheduler() {
  showDialog_('Scheduler', 'Schedule Refreshes', 620, 600);
}

/** Opens the Settings dialog. */
function openSettings() {
  showDialog_('Settings', 'AnalyticsFlow Settings', 560, 470);
}

/** Opens the Property Manager dialog. */
function openPropertyManager() {
  showDialog_('PropertyManager', 'Google Analytics Properties', 760, 560);
}

/** Opens the Help dialog. */
function showHelp() {
  showDialog_('Help', 'AnalyticsFlow Help', 660, 600);
}

function showDialog_(file, title, width, height) {
  const html = HtmlService.createTemplateFromFile(file).evaluate().setWidth(width).setHeight(height);
  SpreadsheetApp.getUi().showModalDialog(html, title);
}

/** Inserts the contents of another HTML file (shared styles and scripts). */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/** Everything the sidebar needs when it opens (properties are loaded separately). */
function getSidebarData() {
  return {
    version: ANALYTICSFLOW_VERSION,
    timeZone: spreadsheetTimeZone_(),
    settings: getSettings(),
    catalog: getFieldCatalog(),
    reports: listReports_(),
    dashboard: getDashboardData(),
    schedule: getScheduleInfo_()
  };
}

// ---------------------------------------------------------------------------
// Fields, settings and properties
// ---------------------------------------------------------------------------

/** Metrics, dimensions and date ranges for the report builder. */
function getFieldCatalog() {
  return {
    metrics: GA4_METRICS,
    dimensions: GA4_DIMENSIONS,
    datePresets: Object.keys(DATE_PRESETS).map(id => ({ id: id, name: DATE_PRESETS[id] })),
    limits: { maxMetrics: 10, maxDimensions: 9, maxRows: MAX_ROWS_LIMIT }
  };
}

/** Report defaults for this spreadsheet. */
function getSettings() {
  const saved = parseJson_(PropertiesService.getDocumentProperties().getProperty(SETTINGS_KEY)) || {};
  return Object.assign({}, DEFAULT_SETTINGS, saved, { timeZone: spreadsheetTimeZone_() });
}

/** Saves the report defaults (default property, default date range, maximum rows). */
function saveSettings(settings) {
  settings = settings || {};
  const propertyId = String(settings.defaultPropertyId || '').trim();
  if (propertyId && !/^properties\/\d+$/.test(propertyId)) throw new Error('Choose the default property from the list.');
  const dateRange = String(settings.defaultDateRange || DEFAULT_SETTINGS.defaultDateRange);
  if (!DATE_PRESETS[dateRange] || dateRange === 'custom') throw new Error('Choose a default date range.');
  const maxRows = Number(settings.maxRows);
  if (!Number.isInteger(maxRows) || maxRows < 1 || maxRows > MAX_ROWS_LIMIT) {
    throw new Error(`Maximum rows must be a whole number from 1 to ${MAX_ROWS_LIMIT.toLocaleString('en-US')}.`);
  }
  const clean = {
    defaultPropertyId: propertyId,
    defaultPropertyName: propertyId ? truncate_(String(settings.defaultPropertyName || propertyId), 150) : '',
    defaultDateRange: dateRange,
    maxRows: maxRows
  };
  PropertiesService.getDocumentProperties().setProperty(SETTINGS_KEY, JSON.stringify(clean));
  return { settings: getSettings(), message: 'Settings saved.' };
}

/** Makes a property the default for Quick Report and new reports. */
function setDefaultProperty(propertyId, propertyName) {
  const settings = getSettings();
  return saveSettings(Object.assign(settings, { defaultPropertyId: propertyId, defaultPropertyName: propertyName }));
}

/**
 * The Google Analytics 4 properties the user can read, from the Analytics Admin API
 * (accountSummaries.list), with their accounts.
 */
function listGa4Properties() {
  const properties = [];
  let accounts = 0;
  let pageToken = '';
  let pages = 0;
  do {
    const options = { pageSize: 200 };
    if (pageToken) options.pageToken = pageToken;
    let response;
    try {
      response = AnalyticsAdmin.AccountSummaries.list(options);
    } catch (error) {
      throw new Error(analyticsErrorMessage_(error, 'list your Google Analytics properties'));
    }
    (response && response.accountSummaries ? response.accountSummaries : []).forEach(summary => {
      accounts++;
      (summary.propertySummaries || []).forEach(property => {
        properties.push({
          propertyId: String(property.property),
          propertyName: String(property.displayName || property.property),
          propertyType: propertyTypeLabel_(property.propertyType),
          accountId: String(summary.account || ''),
          accountName: String(summary.displayName || summary.account || '')
        });
      });
    });
    pageToken = response && response.nextPageToken ? String(response.nextPageToken) : '';
    pages++;
  } while (pageToken && pages < 50);
  properties.sort((a, b) => a.accountName.localeCompare(b.accountName) || a.propertyName.localeCompare(b.propertyName));
  return { properties: properties, accounts: accounts };
}

function propertyTypeLabel_(type) {
  return { PROPERTY_TYPE_SUBPROPERTY: 'Subproperty', PROPERTY_TYPE_ROLLUP: 'Roll-up' }[type] || 'GA4';
}

/** Writes the list of accessible properties to a "GA4 Properties" sheet. */
function exportPropertyList() {
  const list = listGa4Properties().properties;
  if (!list.length) throw new Error('No Google Analytics 4 properties were found for your Google account.');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('GA4 Properties') || ss.insertSheet('GA4 Properties');
  const rows = [['Account', 'Account ID', 'Property', 'Property ID', 'Type']].concat(
    list.map(p => [p.accountName, p.accountId.replace('accounts/', ''), p.propertyName, p.propertyId.replace('properties/', ''), p.propertyType].map(textCell_)));
  sheet.clearContents();
  ensureSheetSize_(sheet, rows.length, rows[0].length);
  sheet.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
  sheet.getRange(1, 1, 1, rows[0].length).setFontWeight('bold');
  if (sheet.getFrozenRows() === 0) sheet.setFrozenRows(1);
  return { sheetName: sheet.getName(), message: `Copied ${plural_(list.length, 'property', 'properties')} to sheet "${sheet.getName()}".` };
}

/** A clear message for errors from the Google Analytics APIs. */
function analyticsErrorMessage_(error, action) {
  const raw = String(error && error.message ? error.message : error);
  const detail = raw.replace(/^(Exception|Error|GoogleJsonResponseException):\s*/, '').replace(/^API call to [\w.]+ failed with error:\s*/, '');
  if (/has not been used|is disabled|SERVICE_DISABLED|accessNotConfigured/i.test(raw)) {
    return `Could not ${action}: the Google Analytics ${/admin/i.test(raw) ? 'Admin' : 'Data'} API is not enabled for this Apps Script project. If you installed AnalyticsFlow from source, enable it in the project's Google Cloud console. Details: ${truncate_(detail, 300)}`;
  }
  if (/insufficient|permission|PERMISSION_DENIED|403/i.test(raw)) {
    return `Could not ${action}: your Google account has no access to it. Ask an administrator of the Google Analytics property for at least Viewer access. Details: ${truncate_(detail, 300)}`;
  }
  return `Could not ${action}: ${truncate_(detail, 400)}`;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Runs fn while holding the document lock, so two people (or a scheduled refresh) cannot
 * rewrite the same report sheets or settings at the same time.
 */
function withDocumentLock_(fn) {
  const lock = LockService.getDocumentLock();
  if (!lock) return fn();
  if (!lock.tryLock(20000)) throw new Error('AnalyticsFlow is busy refreshing reports in this spreadsheet. Try again in a minute.');
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function spreadsheetTimeZone_() {
  return SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
}

/** yyyy-MM-dd HH:mm in the spreadsheet's time zone. */
function formatIso_(iso, timeZone) {
  if (!iso) return '';
  const date = new Date(iso);
  if (isNaN(date.getTime())) return '';
  return Utilities.formatDate(date, timeZone || spreadsheetTimeZone_(), 'yyyy-MM-dd HH:mm');
}

function parseJson_(text) {
  if (text === null || text === undefined || text === '') return null;
  try {
    return JSON.parse(text);
  } catch (error) {
    return null;
  }
}

function truncate_(text, max) {
  const value = String(text === null || text === undefined ? '' : text);
  return value.length > max ? value.slice(0, max - 1) + '…' : value;
}

function plural_(count, singular, pluralForm) {
  return `${count.toLocaleString('en-US')} ${count === 1 ? singular : pluralForm || singular + 's'}`;
}

/**
 * Text that Sheets would otherwise turn into a number, date, boolean, error or formula (page
 * paths like "/2024/05", titles starting with "=") gets a leading apostrophe, which Sheets hides.
 */
function textCell_(text) {
  const value = String(text);
  return /^[=+\-@'#]/.test(value) || /\d/.test(value) || /^\s*(true|false)\s*$/i.test(value) ? "'" + value : value;
}

/** Adds rows and columns so a range of the given size fits (Sheets rejects ranges outside the grid). */
function ensureSheetSize_(sheet, lastRow, lastColumn) {
  const maxRows = sheet.getMaxRows();
  if (lastRow > maxRows) sheet.insertRowsAfter(maxRows, lastRow - maxRows);
  const maxColumns = sheet.getMaxColumns();
  if (lastColumn > maxColumns) sheet.insertColumnsAfter(maxColumns, lastColumn - maxColumns);
}
