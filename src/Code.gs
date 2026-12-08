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
const ANALYTICSFLOW_VERSION = '2.0.0';
const GA4_DATA_API = 'https://analyticsdata.googleapis.com/v1beta';
const GA4_ADMIN_API = 'https://analyticsadmin.googleapis.com/v1beta';
const MAX_ROWS_PER_REQUEST = 10000;

/**
 * Creates the menu when the spreadsheet is opened
 */
function onOpen() {
  try {
    const ui = SpreadsheetApp.getUi();
    ui.createAddonMenu()
      .addItem('Open Analytics Connector', 'openAnalyticsConnector')
      .addItem('Quick Report', 'createQuickReport')
      .addSeparator()
      .addItem('Refresh All Reports', 'refreshAllReportsFromMenu')
      .addItem('Schedule Refreshes', 'openScheduler')
      .addSeparator()
      .addItem('Report Builder', 'openReportBuilder')
      .addItem('Property Manager', 'openPropertyManager')
      .addSeparator()
      .addItem('Settings', 'openSettings')
      .addItem('About', 'showAbout')
      .addToUi();
  } catch (error) {
    console.error('Error creating menu:', error);
  }
}

/**
 * Opens the main analytics connector sidebar
 */
function openAnalyticsConnector() {
  try {
    const html = HtmlService.createHtmlOutputFromFile('Sidebar')
      .setTitle('AnalyticsFlow - Analytics Connector')
      .setWidth(400);
    SpreadsheetApp.getUi().showSidebar(html);
  } catch (error) {
    console.error('Error opening analytics connector:', error);
    SpreadsheetApp.getUi().alert('Error opening analytics connector. Please try again.');
  }
}

/**
 * Turns a failed Google Analytics HTTP response into a message the user can act on.
 */
function describeAnalyticsError_(statusCode, responseText) {
  let apiMessage = responseText;
  try {
    const parsed = JSON.parse(responseText);
    if (parsed.error && parsed.error.message) apiMessage = parsed.error.message;
  } catch (e) {
    // Non-JSON body; use it as-is.
  }

  if (statusCode === 401) {
    return 'Google Analytics rejected the authorisation. Re-authorise AnalyticsFlow and try again. (' + apiMessage + ')';
  }
  if (statusCode === 403) {
    if (/has not been used|is disabled|accessNotConfigured/i.test(apiMessage)) {
      return 'The Google Analytics Data API is not enabled on this script\'s Cloud project. ' +
             'Enable it in the Google Cloud console, then try again. (' + apiMessage + ')';
    }
    return 'This Google account does not have access to that GA4 property. (' + apiMessage + ')';
  }
  if (statusCode === 404) {
    return 'That GA4 property was not found. Check the property ID. (' + apiMessage + ')';
  }
  if (statusCode === 429) {
    return 'Google Analytics quota exceeded. Wait and try again. (' + apiMessage + ')';
  }
  if (statusCode === 400) {
    return 'Google Analytics rejected the request — usually an invalid metric or dimension ' +
           'name, or an incompatible combination. (' + apiMessage + ')';
  }
  return 'Google Analytics request failed (HTTP ' + statusCode + '): ' + apiMessage;
}

/**
 * Calls a Google Analytics endpoint with the signed-in user's OAuth token.
 * Throws with a descriptive message on any non-2xx response.
 */
function callAnalyticsApi_(url, method, payload) {
  const options = {
    method: method,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  };

  if (payload) {
    options.contentType = 'application/json';
    options.payload = JSON.stringify(payload);
  }

  const response = UrlFetchApp.fetch(url, options);
  const statusCode = response.getResponseCode();
  const text = response.getContentText();

  if (statusCode < 200 || statusCode >= 300) {
    throw new Error(describeAnalyticsError_(statusCode, text));
  }

  return JSON.parse(text);
}

/**
 * Lists the GA4 properties this user can read, via the Analytics Admin API.
 * Universal Analytics properties are not returned — UA is retired.
 */
function getGA4Properties() {
  try {
    const properties = [];
    let pageToken = null;

    do {
      let url = GA4_ADMIN_API + '/accountSummaries?pageSize=200';
      if (pageToken) url += '&pageToken=' + encodeURIComponent(pageToken);

      const result = callAnalyticsApi_(url, 'get', null);

      (result.accountSummaries || []).forEach(account => {
        (account.propertySummaries || []).forEach(property => {
          properties.push({
            accountId: account.account || '',
            accountName: account.displayName || '',
            // property is "properties/123456789"; keep the bare numeric id too.
            propertyId: property.property,
            propertyNumericId: String(property.property).replace('properties/', ''),
            propertyName: property.displayName || property.property,
            type: 'GA4'
          });
        });
      });

      pageToken = result.nextPageToken;
    } while (pageToken);

    return {
      success: true,
      properties: properties,
      message: properties.length === 0
        ? 'No GA4 properties are visible to this Google account.'
        : `Found ${properties.length} GA4 propert${properties.length === 1 ? 'y' : 'ies'}.`
    };

  } catch (error) {
    console.error('Error getting GA4 properties:', error);
    return {
      success: false,
      error: error.message || String(error),
      properties: []
    };
  }
}

/**
 * Normalises a property reference into "properties/<numeric id>".
 */
function normalisePropertyId_(propertyId) {
  const raw = String(propertyId || '').trim();
  if (!raw) throw new Error('No GA4 property ID was supplied.');
  const numeric = raw.replace(/^properties\//, '');
  if (!/^\d+$/.test(numeric)) {
    throw new Error(`"${raw}" is not a GA4 property ID. GA4 property IDs are numeric ` +
                    '(for example 123456789). Universal Analytics IDs such as UA-123456-1 are not supported.');
  }
  return 'properties/' + numeric;
}

/**
 * Pulls real GA4 data via the Analytics Data API runReport endpoint.
 * Returns { success: false, error } on any failure — there is no fallback data.
 */
function pullGA4Data(propertyId, dateRange, metrics, dimensions, limit) {
  try {
    const property = normalisePropertyId_(propertyId);

    if (!metrics || metrics.length === 0) {
      throw new Error('Select at least one metric.');
    }
    if (!dateRange || !dateRange.startDate || !dateRange.endDate) {
      throw new Error('A start date and end date are required.');
    }

    const rowLimit = Math.min(limit || getUserSettings().maxRowsPerReport || MAX_ROWS_PER_REQUEST, MAX_ROWS_PER_REQUEST);

    const request = {
      dateRanges: [{ startDate: dateRange.startDate, endDate: dateRange.endDate }],
      metrics: metrics.map(id => ({ name: id })),
      dimensions: (dimensions || []).map(id => ({ name: id })),
      limit: rowLimit
    };

    const result = callAnalyticsApi_(GA4_DATA_API + '/' + property + ':runReport', 'post', request);

    const dimensionHeaders = (result.dimensionHeaders || []).map(h => h.name);
    const metricHeaders = (result.metricHeaders || []).map(h => h.name);
    const metricTypes = (result.metricHeaders || []).map(h => h.type);

    const rows = (result.rows || []).map(row => {
      const values = (row.dimensionValues || []).map(v => v.value);
      (row.metricValues || []).forEach((v, i) => {
        // TYPE_INTEGER / TYPE_FLOAT / TYPE_CURRENCY etc. come back as strings.
        const numeric = Number(v.value);
        values.push(metricTypes[i] === 'TYPE_STRING' || isNaN(numeric) ? v.value : numeric);
      });
      return values;
    });

    return {
      success: true,
      data: {
        headers: dimensionHeaders.concat(metricHeaders),
        rows: rows
      },
      rowCount: rows.length,
      totalRowsAvailable: typeof result.rowCount === 'number' ? result.rowCount : rows.length,
      quotaTruncated: typeof result.rowCount === 'number' && result.rowCount > rows.length,
      propertyId: property,
      dateRange: dateRange,
      metrics: metrics,
      dimensions: dimensions
    };

  } catch (error) {
    console.error('Error pulling GA4 data:', error);
    return {
      success: false,
      error: error.message || String(error)
    };
  }
}

/**
 * Returns the bound spreadsheet, or throws. Time-driven triggers run without an
 * active user, so this is checked explicitly rather than assumed.
 */
function getBoundSpreadsheet_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) {
    throw new Error('AnalyticsFlow could not reach the spreadsheet it is installed in. ' +
                    'Open the spreadsheet and run the refresh from the sidebar.');
  }
  return spreadsheet;
}

/**
 * Resolves a report's sheet by its stored numeric sheet ID, falling back to the
 * sheet name. Resolving by ID keeps a refresh pointed at the same sheet after
 * the user renames it, and never touches whichever sheet happens to be active.
 */
function resolveReportSheet_(spreadsheet, sheetId, sheetName) {
  if (typeof sheetId === 'number') {
    const sheets = spreadsheet.getSheets();
    for (let i = 0; i < sheets.length; i++) {
      if (sheets[i].getSheetId() === sheetId) return sheets[i];
    }
  }
  return spreadsheet.getSheetByName(sheetName);
}

/** Number formats keyed by GA4 metric name. */
const GA4_NUMBER_FORMATS = {
  sessions: '#,##0',
  totalUsers: '#,##0',
  newUsers: '#,##0',
  activeUsers: '#,##0',
  screenPageViews: '#,##0',
  eventCount: '#,##0',
  conversions: '#,##0',
  bounceRate: '0.00%',
  engagementRate: '0.00%',
  totalRevenue: '$#,##0.00',
  averageSessionDuration: '#,##0"s"',
  userEngagementDuration: '#,##0"s"'
};

/**
 * Creates (or rebuilds) a report sheet from real GA4 data. Nothing is written
 * unless the API call succeeded.
 */
function createReportSheet(reportConfig) {
  try {
    const spreadsheet = getBoundSpreadsheet_();
    const sheetName = reportConfig.name || `GA Report ${new Date().toLocaleDateString()}`;

    // Pull data FIRST so a failed API call never clears an existing sheet.
    const dataResult = pullGA4Data(
      reportConfig.propertyId,
      reportConfig.dateRange,
      reportConfig.metrics,
      reportConfig.dimensions
    );

    if (!dataResult.success) {
      throw new Error(dataResult.error);
    }

    let sheet = resolveReportSheet_(spreadsheet, reportConfig.sheetId, sheetName);
    if (sheet) {
      sheet.clear();
    } else {
      sheet = spreadsheet.insertSheet(sheetName);
    }

    // Report metadata
    sheet.getRange(1, 1).setValue('AnalyticsFlow Report').setFontWeight('bold').setFontSize(16);
    sheet.getRange(2, 1).setValue(`Property: ${reportConfig.propertyName || reportConfig.propertyId}`);
    sheet.getRange(3, 1).setValue(`Date Range: ${reportConfig.dateRange.startDate} to ${reportConfig.dateRange.endDate}`);
    sheet.getRange(4, 1).setValue(`Pulled from the GA4 Data API: ${new Date().toLocaleString()}`);
    if (dataResult.quotaTruncated) {
      sheet.getRange(5, 1).setValue(
        `Showing ${dataResult.rowCount} of ${dataResult.totalRowsAvailable} rows — raise "Max Rows Per Report" in Settings to pull more.`
      );
    }

    // Headers
    const headers = dataResult.data.headers;
    const headerRange = sheet.getRange(6, 1, 1, headers.length);
    headerRange.setValues([headers]);
    headerRange.setFontWeight('bold');
    headerRange.setBackground('#4285f4');
    headerRange.setFontColor('white');

    // Data
    if (dataResult.data.rows.length > 0) {
      sheet.getRange(7, 1, dataResult.data.rows.length, headers.length).setValues(dataResult.data.rows);

      headers.forEach((header, index) => {
        const format = GA4_NUMBER_FORMATS[header];
        if (format) {
          sheet.getRange(7, index + 1, dataResult.data.rows.length, 1).setNumberFormat(format);
        }
      });
    }

    sheet.autoResizeColumns(1, headers.length);
    sheet.setFrozenRows(6);

    // Save report configuration, including the sheet ID for reliable refreshes.
    reportConfig.sheetId = sheet.getSheetId();
    reportConfig.rowsImported = dataResult.data.rows.length;
    saveReportConfig(sheetName, reportConfig);

    return {
      success: true,
      sheetName: sheetName,
      rowsImported: dataResult.data.rows.length,
      totalRowsAvailable: dataResult.totalRowsAvailable
    };

  } catch (error) {
    console.error('Error creating report sheet:', error);
    return {
      success: false,
      error: error.message || String(error)
    };
  }
}

/**
 * Saves report configuration for later refresh
 */
function saveReportConfig(sheetName, config) {
  try {
    const properties = PropertiesService.getDocumentProperties();
    const configKey = `analyticsflow_report_${sheetName}`;
    
    const reportConfig = {
      ...config,
      sheetName: sheetName,
      lastUpdated: new Date().toISOString()
    };
    
    properties.setProperty(configKey, JSON.stringify(reportConfig));
    
    // Update report list
    const reportListKey = 'analyticsflow_report_list';
    let reportList = [];
    
    try {
      const existingList = properties.getProperty(reportListKey);
      if (existingList) {
        reportList = JSON.parse(existingList);
      }
    } catch (e) {
      console.warn('Could not parse existing report list, creating new one');
    }
    
    if (!reportList.includes(sheetName)) {
      reportList.push(sheetName);
      properties.setProperty(reportListKey, JSON.stringify(reportList));
    }
    
  } catch (error) {
    console.error('Error saving report config:', error);
  }
}

/**
 * Gets all saved report configurations
 */
function getAllReportConfigs() {
  try {
    const properties = PropertiesService.getDocumentProperties();
    const reportListKey = 'analyticsflow_report_list';
    const reportListStr = properties.getProperty(reportListKey);
    
    if (!reportListStr) {
      return [];
    }
    
    const reportList = JSON.parse(reportListStr);
    const reports = [];
    
    for (const sheetName of reportList) {
      try {
        const configKey = `analyticsflow_report_${sheetName}`;
        const configStr = properties.getProperty(configKey);
        if (configStr) {
          const config = JSON.parse(configStr);
          reports.push(config);
        }
      } catch (e) {
        console.warn('Could not parse report config for sheet:', sheetName);
      }
    }
    
    return reports;
  } catch (error) {
    console.error('Error getting all report configs:', error);
    return [];
  }
}

/**
 * Refreshes a specific report
 */
function refreshReport(sheetName) {
  try {
    const properties = PropertiesService.getDocumentProperties();
    const configKey = `analyticsflow_report_${sheetName}`;
    const configStr = properties.getProperty(configKey);
    
    if (!configStr) {
      throw new Error('Report configuration not found for sheet: ' + sheetName);
    }
    
    const config = JSON.parse(configStr);
    
    // Update date range if it's relative
    if (config.dateRange.type === 'relative') {
      config.dateRange = calculateRelativeDateRange(config.dateRange.period);
    }
    
    // Recreate the report
    const result = createReportSheet(config);
    
    if (result.success) {
      // Update last updated timestamp
      config.lastUpdated = new Date().toISOString();
      properties.setProperty(configKey, JSON.stringify(config));
    }
    
    return result;
    
  } catch (error) {
    console.error('Error refreshing report:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Refreshes all reports. `success` is true only when every report refreshed;
 * per-report errors are always returned so the caller can show them.
 */
function refreshAllReports() {
  try {
    const reports = getAllReportConfigs();
    const results = [];

    for (const report of reports) {
      try {
        const result = refreshReport(report.sheetName);
        results.push({
          sheetName: report.sheetName,
          success: result.success,
          error: result.error,
          rowsImported: result.rowsImported
        });
      } catch (error) {
        results.push({
          sheetName: report.sheetName,
          success: false,
          error: error.message || String(error)
        });
      }
    }

    const failed = results.filter(r => !r.success);

    return {
      success: failed.length === 0,
      results: results,
      totalReports: reports.length,
      failedReports: failed.length,
      error: failed.length > 0
        ? `${failed.length} of ${reports.length} reports failed to refresh.`
        : undefined
    };

  } catch (error) {
    console.error('Error refreshing all reports:', error);
    return {
      success: false,
      error: error.message || String(error),
      results: [],
      totalReports: 0,
      failedReports: 0
    };
  }
}

/**
 * Menu entry for "Refresh All Reports" — reports what actually happened.
 */
function refreshAllReportsFromMenu() {
  const ui = SpreadsheetApp.getUi();
  const result = refreshAllReports();

  if (result.totalReports === 0) {
    ui.alert('AnalyticsFlow', 'No saved reports to refresh. Create one from the Analytics Connector sidebar.', ui.ButtonSet.OK);
    return;
  }

  const succeeded = result.results.filter(r => r.success);
  let message = `Refreshed ${succeeded.length} of ${result.totalReports} reports.`;

  const failures = result.results.filter(r => !r.success);
  if (failures.length > 0) {
    message += '\n\nFailed:\n' + failures.map(f => `• ${f.sheetName}: ${f.error}`).join('\n');
  }

  ui.alert('AnalyticsFlow', message, ui.ButtonSet.OK);
}

/**
 * Calculates date range for relative periods
 */
function calculateRelativeDateRange(period) {
  const endDate = new Date();
  const startDate = new Date();
  
  switch (period) {
    case 'last_7_days':
      startDate.setDate(endDate.getDate() - 7);
      break;
    case 'last_30_days':
      startDate.setDate(endDate.getDate() - 30);
      break;
    case 'last_90_days':
      startDate.setDate(endDate.getDate() - 90);
      break;
    case 'this_month':
      startDate.setDate(1);
      break;
    case 'last_month':
      startDate.setMonth(endDate.getMonth() - 1);
      startDate.setDate(1);
      endDate.setDate(0); // Last day of previous month
      break;
    case 'this_year':
      startDate.setMonth(0);
      startDate.setDate(1);
      break;
    default:
      startDate.setDate(endDate.getDate() - 7);
  }
  
  return {
    startDate: startDate.toISOString().split('T')[0],
    endDate: endDate.toISOString().split('T')[0],
    type: 'relative',
    period: period
  };
}

/**
 * Creates a scheduled refresh trigger
 */
function createScheduledRefresh(scheduleConfig) {
  try {
    // Delete existing triggers for this schedule
    if (scheduleConfig.triggerId) {
      deleteScheduledTrigger(scheduleConfig.triggerId);
    }
    
    // Create new trigger
    let trigger;
    
    switch (scheduleConfig.frequency) {
      case 'daily':
        trigger = ScriptApp.newTrigger('executeScheduledRefresh')
          .timeBased()
          .everyDays(1)
          .atHour(scheduleConfig.hour || 9)
          .create();
        break;
        
      case 'weekly':
        trigger = ScriptApp.newTrigger('executeScheduledRefresh')
          .timeBased()
          .everyWeeks(1)
          .onWeekDay(ScriptApp.WeekDay[scheduleConfig.weekDay || 'MONDAY'])
          .atHour(scheduleConfig.hour || 9)
          .create();
        break;
        
      case 'monthly':
        trigger = ScriptApp.newTrigger('executeScheduledRefresh')
          .timeBased()
          .onMonthDay(scheduleConfig.monthDay || 1)
          .atHour(scheduleConfig.hour || 9)
          .create();
        break;
        
      default:
        throw new Error('Unsupported frequency: ' + scheduleConfig.frequency);
    }
    
    // Save schedule configuration
    const scheduleId = `schedule_${new Date().getTime()}`;
    scheduleConfig.id = scheduleId;
    scheduleConfig.triggerId = trigger.getUniqueId();
    scheduleConfig.created = new Date().toISOString();
    
    saveScheduleConfig(scheduleId, scheduleConfig);
    
    return {
      success: true,
      scheduleId: scheduleId,
      triggerId: trigger.getUniqueId()
    };
    
  } catch (error) {
    console.error('Error creating scheduled refresh:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Executes scheduled refresh (trigger function).
 *
 * Time-driven triggers have no active sheet and no UI, so this touches neither.
 * getBoundSpreadsheet_() (via createReportSheet) raises a clear error if the
 * container spreadsheet is unreachable, and each report resolves its own target
 * sheet by stored sheet ID rather than by whatever sheet happens to be active.
 */
function executeScheduledRefresh() {
  try {
    console.log('Executing scheduled refresh...');

    const result = refreshAllReports();

    if (result.failedReports > 0) {
      console.error('Scheduled refresh had failures:',
        result.results.filter(r => !r.success).map(r => r.sheetName + ': ' + r.error).join('; '));
    }

    // Notify on both outcomes when enabled — a silent failure is worse than an email.
    const settings = getUserSettings();
    if (settings.emailNotifications && result.totalReports > 0) {
      sendRefreshNotification(result);
    }

  } catch (error) {
    console.error('Error executing scheduled refresh:', error);
  }
}

/**
 * Saves schedule configuration
 */
function saveScheduleConfig(scheduleId, config) {
  try {
    const properties = PropertiesService.getDocumentProperties();
    properties.setProperty(`analyticsflow_schedule_${scheduleId}`, JSON.stringify(config));
  } catch (error) {
    console.error('Error saving schedule config:', error);
    throw new Error('Failed to save schedule configuration');
  }
}

/**
 * Gets all saved schedule configurations
 */
function getScheduleConfigs() {
  try {
    const properties = PropertiesService.getDocumentProperties();
    const allProps = properties.getProperties();
    const schedules = [];

    Object.keys(allProps).forEach(key => {
      if (key.indexOf('analyticsflow_schedule_') === 0) {
        try {
          schedules.push(JSON.parse(allProps[key]));
        } catch (e) {
          console.warn('Could not parse schedule config:', key);
        }
      }
    });

    return { success: true, schedules: schedules };
  } catch (error) {
    console.error('Error getting schedule configs:', error);
    return { success: false, error: error.message, schedules: [] };
  }
}

/**
 * Deletes a schedule (its trigger and saved configuration)
 */
function deleteSchedule(scheduleId) {
  try {
    const properties = PropertiesService.getDocumentProperties();
    const key = `analyticsflow_schedule_${scheduleId}`;
    const configStr = properties.getProperty(key);

    if (configStr) {
      try {
        const config = JSON.parse(configStr);
        if (config.triggerId) {
          deleteScheduledTrigger(config.triggerId);
        }
      } catch (e) {
        console.warn('Could not parse schedule config for deletion:', scheduleId);
      }
      properties.deleteProperty(key);
    }

    return { success: true };
  } catch (error) {
    console.error('Error deleting schedule:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Deletes a scheduled trigger
 */
function deleteScheduledTrigger(triggerId) {
  try {
    const triggers = ScriptApp.getProjectTriggers();
    triggers.forEach(trigger => {
      if (trigger.getUniqueId() === triggerId) {
        ScriptApp.deleteTrigger(trigger);
      }
    });
  } catch (error) {
    console.error('Error deleting trigger:', error);
  }
}

/**
 * Sends email notification about refresh results
 */
function sendRefreshNotification(refreshResult) {
  try {
    const userEmail = Session.getActiveUser().getEmail();
    if (!userEmail) {
      console.warn('No user email available; skipping refresh notification.');
      return;
    }

    const failedCount = refreshResult.results.filter(r => !r.success).length;
    const subject = failedCount > 0
      ? `AnalyticsFlow: ${failedCount} of ${refreshResult.totalReports} reports failed to refresh`
      : `AnalyticsFlow: ${refreshResult.totalReports} reports refreshed`;

    let body = `AnalyticsFlow Report Refresh Summary\n\n`;
    body += `Total Reports: ${refreshResult.totalReports}\n`;
    body += `Successful Refreshes: ${refreshResult.results.filter(r => r.success).length}\n`;
    body += `Failed Refreshes: ${failedCount}\n\n`;

    body += `Report Details:\n`;
    refreshResult.results.forEach(result => {
      body += `• ${result.sheetName}: ${result.success ? 'Success' : 'Failed'} `;
      if (result.success) {
        body += `(${result.rowsImported || 0} rows imported from the GA4 Data API)`;
      } else {
        body += `(Error: ${result.error})`;
      }
      body += `\n`;
    });

    body += `\nRefresh Time: ${new Date().toLocaleString()}\n`;
    body += `\nThis is an automated message from AnalyticsFlow.`;

    MailApp.sendEmail(userEmail, subject, body);

  } catch (error) {
    console.error('Error sending refresh notification:', error);
  }
}

/**
 * Gets user settings for AnalyticsFlow
 */
function getUserSettings() {
  try {
    const properties = PropertiesService.getDocumentProperties();
    const settingsStr = properties.getProperty('analyticsflow_user_settings');
    
    if (!settingsStr) {
      // Return default settings
      const defaultSettings = {
        defaultProperty: null,
        defaultDateRange: 'last_30_days',
        autoRefreshInterval: 'daily',
        emailNotifications: true,
        maxRowsPerReport: 10000,
        timezone: 'America/New_York'
      };
      
      // Save default settings
      properties.setProperty('analyticsflow_user_settings', JSON.stringify(defaultSettings));
      return defaultSettings;
    }
    
    return JSON.parse(settingsStr);
  } catch (error) {
    console.error('Error getting user settings:', error);
    return {
      defaultProperty: null,
      defaultDateRange: 'last_30_days',
      autoRefreshInterval: 'daily',
      emailNotifications: true,
      maxRowsPerReport: 10000,
      timezone: 'America/New_York'
    };
  }
}

/**
 * Updates user settings
 */
function updateUserSettings(newSettings) {
  try {
    const properties = PropertiesService.getDocumentProperties();
    const currentSettings = getUserSettings();
    
    // Merge settings
    const updatedSettings = { ...currentSettings, ...newSettings };
    
    properties.setProperty('analyticsflow_user_settings', JSON.stringify(updatedSettings));
    
    return { success: true, settings: updatedSettings };
  } catch (error) {
    console.error('Error updating user settings:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Gets analytics data for dashboard
 */
function getDashboardData() {
  try {
    const reports = getAllReportConfigs();
    const recentReports = reports.slice(0, 5);

    // Calculate summary statistics
    const totalReports = reports.length;
    const recentRefreshes = reports.filter(r => {
      if (!r.lastUpdated) return false;
      const lastUpdate = new Date(r.lastUpdated);
      const oneDayAgo = new Date();
      oneDayAgo.setDate(oneDayAgo.getDate() - 1);
      return lastUpdate > oneDayAgo;
    }).length;

    // Sum of rows actually written by the last successful pull of each report.
    const totalRowsImported = reports.reduce(
      (sum, report) => sum + (typeof report.rowsImported === 'number' ? report.rowsImported : 0), 0);

    return {
      success: true,
      totalReports: totalReports,
      recentRefreshes: recentRefreshes,
      recentReports: recentReports,
      totalRowsImported: totalRowsImported,
      lastRefresh: reports.length > 0 ? reports.reduce((latest, report) => {
        return (!latest.lastUpdated || report.lastUpdated > latest.lastUpdated) ? report : latest;
      }).lastUpdated : null
    };

  } catch (error) {
    console.error('Error getting dashboard data:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * GA4 Data API metric and dimension names. These are the literal API names sent
 * in runReport requests — the UA-era names (users, pageviews, sessionDuration,
 * revenue, source, medium) do not exist in GA4 and have been replaced.
 */
function getAvailableMetricsAndDimensions() {
  return {
    metrics: [
      { id: 'sessions', name: 'Sessions', description: 'Total number of sessions' },
      { id: 'totalUsers', name: 'Total Users', description: 'Distinct users with at least one event' },
      { id: 'activeUsers', name: 'Active Users', description: 'Users with an engaged session' },
      { id: 'newUsers', name: 'New Users', description: 'Users who interacted with the site for the first time' },
      { id: 'screenPageViews', name: 'Views', description: 'Screen and page views' },
      { id: 'eventCount', name: 'Event Count', description: 'Total events' },
      { id: 'bounceRate', name: 'Bounce Rate', description: 'Percentage of sessions that were not engaged' },
      { id: 'engagementRate', name: 'Engagement Rate', description: 'Percentage of sessions that were engaged' },
      { id: 'averageSessionDuration', name: 'Avg Session Duration', description: 'Average session length in seconds' },
      { id: 'conversions', name: 'Conversions', description: 'Total conversion events' },
      { id: 'totalRevenue', name: 'Total Revenue', description: 'Sum of purchase, subscription and ad revenue' }
    ],
    dimensions: [
      { id: 'date', name: 'Date', description: 'Date in YYYYMMDD form' },
      { id: 'sessionSource', name: 'Session Source', description: 'Source that started the session' },
      { id: 'sessionMedium', name: 'Session Medium', description: 'Medium that started the session' },
      { id: 'sessionCampaignName', name: 'Session Campaign', description: 'Campaign that started the session' },
      { id: 'pagePath', name: 'Page Path', description: 'Page path without the domain' },
      { id: 'pageTitle', name: 'Page Title', description: 'Page title' },
      { id: 'deviceCategory', name: 'Device Category', description: 'Desktop, mobile or tablet' },
      { id: 'country', name: 'Country', description: 'User country' },
      { id: 'city', name: 'City', description: 'User city' },
      { id: 'browser', name: 'Browser', description: 'Browser name' },
      { id: 'operatingSystem', name: 'Operating System', description: 'Operating system' }
    ]
  };
}

/**
 * Menu functions
 */
function createQuickReport() {
  try {
    SpreadsheetApp.getUi().alert(
      'Quick Report',
      'Use the Analytics Connector sidebar to create customized reports with your preferred metrics and date ranges.',
      SpreadsheetApp.getUi().ButtonSet.OK
    );
    openAnalyticsConnector();
  } catch (error) {
    SpreadsheetApp.getUi().alert('Error', 'Failed to create quick report: ' + error.message, SpreadsheetApp.getUi().ButtonSet.OK);
  }
}

function openReportBuilder() {
  SpreadsheetApp.getUi().alert(
    'Report Builder',
    'The Report Builder is integrated into the Analytics Connector. Use the sidebar to build custom reports with multiple metrics and dimensions.',
    SpreadsheetApp.getUi().ButtonSet.OK
  );
  openAnalyticsConnector();
}

function openPropertyManager() {
  SpreadsheetApp.getUi().alert(
    'Property Manager',
    'Property management is available in the Analytics Connector sidebar. You can select and manage your Google Analytics properties there.',
    SpreadsheetApp.getUi().ButtonSet.OK
  );
  openAnalyticsConnector();
}

function openScheduler() {
  try {
    const html = HtmlService.createHtmlOutputFromFile('Scheduler')
      .setTitle('Analytics Refresh Scheduler')
      .setWidth(600)
      .setHeight(500);
    SpreadsheetApp.getUi().showModalDialog(html, 'Schedule Automatic Refreshes');
  } catch (error) {
    console.error('Error opening scheduler:', error);
    SpreadsheetApp.getUi().alert('Error opening scheduler. Please try again.');
  }
}

function openSettings() {
  try {
    const html = HtmlService.createHtmlOutputFromFile('Settings')
      .setTitle('AnalyticsFlow Settings')
      .setWidth(600)
      .setHeight(500);
    SpreadsheetApp.getUi().showModalDialog(html, 'AnalyticsFlow Settings');
  } catch (error) {
    console.error('Error opening settings:', error);
    SpreadsheetApp.getUi().alert('Error opening settings. Please try again.');
  }
}

function showAbout() {
  const ui = SpreadsheetApp.getUi();
  ui.alert(
    'About AnalyticsFlow',
    `AnalyticsFlow v${ANALYTICSFLOW_VERSION}\n\n` +
    'Google Analytics 4 data integration for Google Sheets\n' +
    'Created by Isreal Oyarinde\n\n' +
    'What it does:\n' +
    '• Lists your GA4 properties via the Analytics Admin API\n' +
    '• Pulls real data via the GA4 Data API runReport endpoint\n' +
    '• Rebuilds report sheets on a daily, weekly or monthly trigger\n' +
    '• Emails you a summary of each scheduled refresh\n\n' +
    'Not supported: Universal Analytics (retired by Google), filters and\n' +
    'segments, and chart generation.',
    ui.ButtonSet.OK
  );
}

/**
 * Include external HTML files
 */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * Gets version information
 */
function getVersion() {
  return {
    version: ANALYTICSFLOW_VERSION,
    name: 'AnalyticsFlow',
    author: 'Isreal Oyarinde'
  };
}

/**
 * Runs once, the moment the add-on is installed.
 *
 * Without this the menu only appears the next time the file is opened, so a
 * new user installs the add-on, looks at an unchanged spreadsheet, and
 * reasonably concludes it is broken. onOpen builds the same menu, so this
 * simply runs it now.
 */
function onInstall(e) {
  onOpen(e);
}
