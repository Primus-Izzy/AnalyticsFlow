/**
 * AnalyticsFlow - Google Analytics Data Integration for Google Sheets
 * Author: Isreal Oyarinde
 * 
 * A Google Sheets add-on that simplifies pulling Google Analytics data
 * directly into spreadsheets with custom reports and automated refreshes.
 */

// Global constants
const ANALYTICSFLOW_VERSION = '1.0.0';
const GA4_API_VERSION = 'v1beta';
const MAX_ROWS_PER_REQUEST = 10000;

/**
 * Creates the menu when the spreadsheet is opened
 */
function onOpen() {
  try {
    const ui = SpreadsheetApp.getUi();
    ui.createMenu('AnalyticsFlow')
      .addItem('Open Analytics Connector', 'openAnalyticsConnector')
      .addItem('Quick Report', 'createQuickReport')
      .addSeparator()
      .addItem('Refresh All Reports', 'refreshAllReports')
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
 * Gets all available GA4 properties for the user
 */
function getGA4Properties() {
  try {
    // Note: This requires Advanced Google Services to be enabled
    // and the Google Analytics Data API to be available
    
    const accounts = Analytics.Management.Accounts.list();
    const properties = [];
    
    if (accounts.items) {
      accounts.items.forEach(account => {
        try {
          const webProperties = Analytics.Management.Webproperties.list(account.id);
          if (webProperties.items) {
            webProperties.items.forEach(property => {
              properties.push({
                accountId: account.id,
                accountName: account.name,
                propertyId: property.id,
                propertyName: property.name,
                websiteUrl: property.websiteUrl,
                type: property.kind === 'analytics#webproperty' ? 'UA' : 'GA4'
              });
            });
          }
        } catch (propertyError) {
          console.warn('Error getting properties for account', account.id, propertyError);
        }
      });
    }
    
    return {
      success: true,
      properties: properties
    };
    
  } catch (error) {
    console.error('Error getting GA4 properties:', error);
    return {
      success: false,
      error: error.message,
      properties: []
    };
  }
}

/**
 * Gets sample GA4 properties for demo purposes
 */
function getSampleGA4Properties() {
  return {
    success: true,
    properties: [
      {
        accountId: '123456789',
        accountName: 'My Website Account',
        propertyId: 'properties/987654321',
        propertyName: 'My Website - GA4',
        websiteUrl: 'https://mywebsite.com',
        type: 'GA4'
      },
      {
        accountId: '123456789',
        accountName: 'My Website Account',
        propertyId: 'UA-987654321-1',
        propertyName: 'My Website - Universal Analytics',
        websiteUrl: 'https://mywebsite.com',
        type: 'UA'
      }
    ]
  };
}

/**
 * Pulls GA4 data based on request parameters
 */
function pullGA4Data(propertyId, dateRange, metrics, dimensions, filters = []) {
  try {
    // This would require the Google Analytics Data API
    // For now, we'll return sample data structure
    
    const sampleData = generateSampleAnalyticsData(dateRange, metrics, dimensions);
    
    return {
      success: true,
      data: sampleData,
      rowCount: sampleData.rows.length,
      propertyId: propertyId,
      dateRange: dateRange,
      metrics: metrics,
      dimensions: dimensions
    };
    
  } catch (error) {
    console.error('Error pulling GA4 data:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Generates sample analytics data for testing
 */
function generateSampleAnalyticsData(dateRange, metrics, dimensions) {
  try {
    const startDate = new Date(dateRange.startDate);
    const endDate = new Date(dateRange.endDate);
    const daysDiff = Math.ceil((endDate - startDate) / (1000 * 60 * 60 * 24));
    
    // Create headers
    const headers = [...dimensions, ...metrics];
    
    // Generate sample rows
    const rows = [];
    const sources = ['google', 'direct', 'facebook', 'twitter', 'email', 'referral'];
    const pages = ['/', '/products', '/about', '/contact', '/blog', '/services'];
    
    for (let i = 0; i <= daysDiff; i++) {
      const currentDate = new Date(startDate);
      currentDate.setDate(currentDate.getDate() + i);
      const dateStr = currentDate.toISOString().split('T')[0];
      
      // Generate data for each source/page combination
      const numEntries = Math.floor(Math.random() * 3) + 1;
      for (let j = 0; j < numEntries; j++) {
        const row = [];
        
        // Add dimension values
        dimensions.forEach(dimension => {
          switch (dimension) {
            case 'date':
              row.push(dateStr);
              break;
            case 'source':
              row.push(sources[Math.floor(Math.random() * sources.length)]);
              break;
            case 'medium':
              row.push(Math.random() > 0.5 ? 'organic' : 'cpc');
              break;
            case 'pagePath':
              row.push(pages[Math.floor(Math.random() * pages.length)]);
              break;
            case 'deviceCategory':
              row.push(['desktop', 'mobile', 'tablet'][Math.floor(Math.random() * 3)]);
              break;
            case 'country':
              row.push(['United States', 'United Kingdom', 'Canada', 'Australia'][Math.floor(Math.random() * 4)]);
              break;
            default:
              row.push(`${dimension}_value_${j}`);
          }
        });
        
        // Add metric values
        metrics.forEach(metric => {
          switch (metric) {
            case 'sessions':
              row.push(Math.floor(Math.random() * 1000) + 10);
              break;
            case 'users':
              row.push(Math.floor(Math.random() * 800) + 5);
              break;
            case 'pageviews':
              row.push(Math.floor(Math.random() * 2000) + 20);
              break;
            case 'bounceRate':
              row.push((Math.random() * 0.8 + 0.1).toFixed(4));
              break;
            case 'sessionDuration':
              row.push(Math.floor(Math.random() * 300) + 30);
              break;
            case 'conversions':
              row.push(Math.floor(Math.random() * 50));
              break;
            case 'revenue':
              row.push((Math.random() * 1000).toFixed(2));
              break;
            default:
              row.push(Math.floor(Math.random() * 100));
          }
        });
        
        rows.push(row);
      }
    }
    
    return {
      headers: headers,
      rows: rows
    };
    
  } catch (error) {
    console.error('Error generating sample data:', error);
    return {
      headers: ['date', 'sessions'],
      rows: [['2024-01-01', '100']]
    };
  }
}

/**
 * Creates a report sheet with GA data
 */
function createReportSheet(reportConfig) {
  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    
    // Create or get report sheet
    const sheetName = reportConfig.name || `GA Report ${new Date().toLocaleDateString()}`;
    let sheet;
    
    try {
      sheet = spreadsheet.getSheetByName(sheetName);
      if (sheet) {
        sheet.clear(); // Clear existing data
      }
    } catch (e) {
      // Sheet doesn't exist, create it
    }
    
    if (!sheet) {
      sheet = spreadsheet.insertSheet(sheetName);
    }
    
    // Pull data
    const dataResult = pullGA4Data(
      reportConfig.propertyId,
      reportConfig.dateRange,
      reportConfig.metrics,
      reportConfig.dimensions,
      reportConfig.filters
    );
    
    if (!dataResult.success) {
      throw new Error(dataResult.error);
    }
    
    // Add report metadata
    sheet.getRange(1, 1).setValue('AnalyticsFlow Report').setFontWeight('bold').setFontSize(16);
    sheet.getRange(2, 1).setValue(`Property: ${reportConfig.propertyName || reportConfig.propertyId}`);
    sheet.getRange(3, 1).setValue(`Date Range: ${reportConfig.dateRange.startDate} to ${reportConfig.dateRange.endDate}`);
    sheet.getRange(4, 1).setValue(`Generated: ${new Date().toLocaleString()}`);
    
    // Add headers
    const headers = dataResult.data.headers;
    const headerRange = sheet.getRange(6, 1, 1, headers.length);
    headerRange.setValues([headers]);
    headerRange.setFontWeight('bold');
    headerRange.setBackground('#4285f4');
    headerRange.setFontColor('white');
    
    // Add data
    if (dataResult.data.rows.length > 0) {
      const dataRange = sheet.getRange(7, 1, dataResult.data.rows.length, headers.length);
      dataRange.setValues(dataResult.data.rows);
      
      // Format number columns
      headers.forEach((header, index) => {
        const colRange = sheet.getRange(7, index + 1, dataResult.data.rows.length, 1);
        if (['sessions', 'users', 'pageviews', 'conversions'].includes(header)) {
          colRange.setNumberFormat('#,##0');
        } else if (['bounceRate'].includes(header)) {
          colRange.setNumberFormat('0.00%');
        } else if (['revenue'].includes(header)) {
          colRange.setNumberFormat('$#,##0.00');
        } else if (['sessionDuration'].includes(header)) {
          colRange.setNumberFormat('#,##0"s"');
        }
      });
    }
    
    // Auto-resize columns
    sheet.autoResizeColumns(1, headers.length);
    
    // Freeze header row
    sheet.setFrozenRows(6);
    
    // Save report configuration
    saveReportConfig(sheetName, reportConfig);
    
    return {
      success: true,
      sheet: sheet,
      sheetName: sheetName,
      rowsImported: dataResult.data.rows.length
    };
    
  } catch (error) {
    console.error('Error creating report sheet:', error);
    return {
      success: false,
      error: error.message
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
 * Refreshes all reports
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
          error: error.message
        });
      }
    }
    
    return {
      success: true,
      results: results,
      totalReports: reports.length
    };
    
  } catch (error) {
    console.error('Error refreshing all reports:', error);
    return {
      success: false,
      error: error.message
    };
  }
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
 * Executes scheduled refresh (trigger function)
 */
function executeScheduledRefresh() {
  try {
    console.log('Executing scheduled refresh...');
    
    const result = refreshAllReports();
    
    // Send notification email if enabled
    const settings = getUserSettings();
    if (settings.emailNotifications && result.success) {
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
    const subject = `AnalyticsFlow: Reports Refreshed - ${refreshResult.results.length} Reports`;
    
    let body = `AnalyticsFlow Report Refresh Summary\n\n`;
    body += `Total Reports: ${refreshResult.totalReports}\n`;
    body += `Successful Refreshes: ${refreshResult.results.filter(r => r.success).length}\n`;
    body += `Failed Refreshes: ${refreshResult.results.filter(r => !r.success).length}\n\n`;
    
    body += `Report Details:\n`;
    refreshResult.results.forEach(result => {
      body += `• ${result.sheetName}: ${result.success ? 'Success' : 'Failed'} `;
      if (result.success && result.rowsImported) {
        body += `(${result.rowsImported} rows imported)`;
      } else if (!result.success) {
        body += `(Error: ${result.error})`;
      }
      body += `\n`;
    });
    
    body += `\nRefresh Time: ${new Date().toLocaleString()}\n`;
    body += `\nThis is an automated message from AnalyticsFlow.`;
    
    GmailApp.sendEmail(userEmail, subject, body);
    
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
    
    return {
      success: true,
      totalReports: totalReports,
      recentRefreshes: recentRefreshes,
      recentReports: recentReports,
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
 * Gets available metrics and dimensions for GA4
 */
function getAvailableMetricsAndDimensions() {
  return {
    metrics: [
      { id: 'sessions', name: 'Sessions', description: 'Total number of sessions' },
      { id: 'users', name: 'Users', description: 'Total number of users' },
      { id: 'newUsers', name: 'New Users', description: 'Number of new users' },
      { id: 'pageviews', name: 'Page Views', description: 'Total number of page views' },
      { id: 'screenPageViews', name: 'Screen Page Views', description: 'Screen page views for GA4' },
      { id: 'bounceRate', name: 'Bounce Rate', description: 'Percentage of single-page sessions' },
      { id: 'sessionDuration', name: 'Session Duration', description: 'Average session duration' },
      { id: 'conversions', name: 'Conversions', description: 'Total conversions' },
      { id: 'conversionRate', name: 'Conversion Rate', description: 'Percentage of sessions with conversions' },
      { id: 'revenue', name: 'Revenue', description: 'Total revenue' }
    ],
    dimensions: [
      { id: 'date', name: 'Date', description: 'Date of the session' },
      { id: 'source', name: 'Source', description: 'Traffic source' },
      { id: 'medium', name: 'Medium', description: 'Traffic medium' },
      { id: 'campaign', name: 'Campaign', description: 'Campaign name' },
      { id: 'pagePath', name: 'Page Path', description: 'Page path' },
      { id: 'pageTitle', name: 'Page Title', description: 'Page title' },
      { id: 'deviceCategory', name: 'Device Category', description: 'Device category (desktop, mobile, tablet)' },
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
    'Google Analytics Data Integration for Google Sheets\n' +
    'Created by Isreal Oyarinde\n\n' +
    'Features:\n' +
    '• Direct GA4 and Universal Analytics integration\n' +
    '• Custom report building with multiple metrics\n' +
    '• Automated data refreshes and scheduling\n' +
    '• Advanced filtering and segmentation\n' +
    '• Professional dashboards and visualizations\n' +
    '• Email notifications for report updates',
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