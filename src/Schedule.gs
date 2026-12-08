/**
 * AnalyticsFlow scheduled refreshes: one time-driven trigger per user and spreadsheet (an editor
 * add-on restriction) that refreshes the reports included in the schedule and can email a
 * summary to the user.
 */

const SCHEDULE_HANDLER = 'executeScheduledRefresh';
const SCHEDULE_PREFIX = 'ANALYTICSFLOW_SCHEDULE_';
const WEEK_DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const NOTIFY_OPTIONS = ['never', 'failures', 'always'];

function scheduleKey_() {
  return SCHEDULE_PREFIX + SpreadsheetApp.getActiveSpreadsheet().getId();
}

function readSchedule_() {
  return parseJson_(PropertiesService.getUserProperties().getProperty(scheduleKey_()));
}

/** Everything the Schedule dialog needs: your schedule, the reports and your email address. */
function getScheduleData() {
  return {
    schedule: getScheduleInfo_(),
    reports: listReports_().map(report => ({ id: report.id, name: report.name, propertyName: report.propertyName, dateRangeLabel: report.dateRangeLabel, autoRefresh: report.autoRefresh })),
    email: Session.getEffectiveUser().getEmail(),
    timeZone: spreadsheetTimeZone_()
  };
}

function getScheduleInfo_() {
  const schedule = readSchedule_();
  if (!schedule) return null;
  const timeZone = spreadsheetTimeZone_();
  return {
    frequency: schedule.frequency,
    everyHours: schedule.everyHours || 1,
    hour: schedule.hour === undefined ? 6 : schedule.hour,
    weekDay: schedule.weekDay || 'MONDAY',
    monthDay: schedule.monthDay || 1,
    notify: schedule.notify || 'always',
    text: scheduleText_(schedule, timeZone),
    active: ScriptApp.getProjectTriggers().some(trigger => trigger.getUniqueId() === schedule.triggerId),
    lastRun: schedule.lastRun ? { at: formatIso_(schedule.lastRun.at, timeZone), ok: schedule.lastRun.ok === true, message: String(schedule.lastRun.message || '') } : null
  };
}

/**
 * Saves the schedule: which reports are refreshed (reportIds), how often, and when to email a
 * summary. Replaces your previous schedule for this spreadsheet.
 */
function saveSchedule(options) {
  options = options || {};
  const timing = normalizeScheduleTiming_(options);
  const notify = NOTIFY_OPTIONS.indexOf(options.notify) >= 0 ? options.notify : 'always';
  const chosen = Array.isArray(options.reportIds) ? options.reportIds.map(String) : [];
  const timeZone = spreadsheetTimeZone_();
  withDocumentLock_(() => {
    const reports = readAllReports_();
    if (!reports.length) throw new Error('Create a report first. The schedule refreshes your saved reports.');
    if (!reports.some(report => chosen.indexOf(report.id) >= 0)) throw new Error('Tick at least one report to refresh on the schedule.');
    reports.forEach(report => {
      const include = chosen.indexOf(report.id) >= 0;
      if (report.autoRefresh !== include) {
        report.autoRefresh = include;
        saveReport_(report);
      }
    });
  });
  deleteScheduleTriggers_(readSchedule_());
  let builder = ScriptApp.newTrigger(SCHEDULE_HANDLER).timeBased();
  if (timing.frequency === 'hourly') builder = builder.everyHours(timing.everyHours);
  else if (timing.frequency === 'daily') builder = builder.everyDays(1).atHour(timing.hour);
  else if (timing.frequency === 'weekly') builder = builder.everyWeeks(1).onWeekDay(ScriptApp.WeekDay[timing.weekDay]).atHour(timing.hour);
  else builder = builder.onMonthDay(timing.monthDay).atHour(timing.hour);
  let trigger;
  try {
    trigger = builder.inTimezone(timeZone).create();
  } catch (error) {
    throw new Error('Google did not allow the schedule: ' + cleanMessage_(error));
  }
  const schedule = Object.assign({ triggerId: trigger.getUniqueId(), notify: notify, created: new Date().toISOString(), lastRun: null }, timing);
  PropertiesService.getUserProperties().setProperty(scheduleKey_(), JSON.stringify(schedule));
  return Object.assign(getScheduleData(), { message: `Schedule saved: ${scheduleText_(schedule, timeZone)}.` });
}

/** Stops your scheduled refresh for this spreadsheet (the reports stay). */
function removeSchedule() {
  const schedule = readSchedule_();
  deleteScheduleTriggers_(schedule);
  PropertiesService.getUserProperties().deleteProperty(scheduleKey_());
  return Object.assign(getScheduleData(), { message: schedule ? 'Schedule removed. Your reports are kept.' : 'There was no schedule to remove.' });
}

function deleteScheduleTriggers_(schedule) {
  const inThisDocument = ScriptApp.getUserTriggers(SpreadsheetApp.getActiveSpreadsheet()).filter(trigger => trigger.getHandlerFunction() === SCHEDULE_HANDLER);
  const saved = schedule && schedule.triggerId ? ScriptApp.getProjectTriggers().filter(trigger => trigger.getUniqueId() === schedule.triggerId) : [];
  const deleted = {};
  inThisDocument.concat(saved).forEach(trigger => {
    const id = trigger.getUniqueId();
    if (deleted[id]) return;
    deleted[id] = true;
    ScriptApp.deleteTrigger(trigger);
  });
}

function normalizeScheduleTiming_(options) {
  const frequency = String(options.frequency || '');
  if (['hourly', 'daily', 'weekly', 'monthly'].indexOf(frequency) < 0) throw new Error('Choose how often the reports should be refreshed.');
  if (frequency === 'hourly') {
    const everyHours = Number(options.everyHours);
    if ([1, 2, 4, 6, 8, 12].indexOf(everyHours) < 0) throw new Error('Choose every 1, 2, 4, 6, 8 or 12 hours.');
    return { frequency: frequency, everyHours: everyHours };
  }
  const hour = Number(options.hour);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw new Error('Choose the hour of the day (0 to 23).');
  if (frequency === 'daily') return { frequency: frequency, hour: hour };
  if (frequency === 'weekly') {
    const weekDay = String(options.weekDay || '').toUpperCase();
    if (WEEK_DAYS.indexOf(weekDay) < 0) throw new Error('Choose the day of the week.');
    return { frequency: frequency, hour: hour, weekDay: weekDay };
  }
  const monthDay = Number(options.monthDay);
  if (!Number.isInteger(monthDay) || monthDay < 1 || monthDay > 28) throw new Error('Choose a day of the month from 1 to 28.');
  return { frequency: frequency, hour: hour, monthDay: monthDay };
}

function scheduleText_(schedule, timeZone) {
  const hour = `${String(schedule.hour).padStart(2, '0')}:00`;
  let text;
  if (schedule.frequency === 'hourly') text = schedule.everyHours === 1 ? 'every hour' : `every ${schedule.everyHours} hours`;
  else if (schedule.frequency === 'daily') text = `every day around ${hour}`;
  else if (schedule.frequency === 'weekly') text = `every ${schedule.weekDay.charAt(0) + schedule.weekDay.slice(1).toLowerCase()} around ${hour}`;
  else text = `on day ${schedule.monthDay} of every month around ${hour}`;
  return `${text} (${timeZone})`;
}

/** Time-driven trigger handler: refreshes the scheduled reports and emails a summary if asked. */
function executeScheduledRefresh(e) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    console.error('AnalyticsFlow scheduled refresh: the spreadsheet of this schedule is not available.');
    return;
  }
  const triggerId = e && e.triggerUid ? String(e.triggerUid) : '';
  const schedule = readSchedule_();
  if (!schedule || (triggerId && schedule.triggerId !== triggerId)) {
    // A trigger without a schedule (for example one created by version 1.0): remove it.
    ScriptApp.getProjectTriggers().filter(trigger => trigger.getUniqueId() === triggerId).forEach(trigger => ScriptApp.deleteTrigger(trigger));
    return;
  }
  let result;
  try {
    result = refreshAllReports({ onlyScheduled: true });
  } catch (error) {
    result = { ok: false, total: 0, refreshed: 0, failed: 0, results: [], message: cleanMessage_(error) };
  }
  schedule.lastRun = { at: new Date().toISOString(), ok: result.ok, message: truncate_(result.message, 300) };
  PropertiesService.getUserProperties().setProperty(scheduleKey_(), JSON.stringify(schedule));
  if (schedule.notify === 'always' || (schedule.notify === 'failures' && !result.ok)) sendRefreshSummary_(ss, result);
}

/** Emails the result of a scheduled refresh to the user who owns the schedule. */
function sendRefreshSummary_(ss, result) {
  try {
    const email = Session.getEffectiveUser().getEmail();
    if (!email || MailApp.getRemainingDailyQuota() < 1) return;
    const subject = result.ok
      ? `AnalyticsFlow: ${result.refreshed} of ${plural_(result.total, 'report')} refreshed in "${ss.getName()}"`
      : `AnalyticsFlow: report refresh problems in "${ss.getName()}"`;
    const lines = result.results.map(item => `- ${item.name}: ${item.ok ? 'OK' : 'FAILED'} - ${item.message}`);
    const body = [
      `AnalyticsFlow refreshed the scheduled reports of "${ss.getName()}" on ${formatIso_(new Date().toISOString())} (${spreadsheetTimeZone_()}).`,
      '',
      result.message,
      ''
    ].concat(lines, ['', `Open the spreadsheet: ${ss.getUrl()}`, '', 'You receive this email because of your AnalyticsFlow schedule. Change it in Extensions > AnalyticsFlow > Schedule Refreshes.']).join('\n');
    MailApp.sendEmail({ to: email, subject: truncate_(subject, 200), body: body });
  } catch (error) {
    console.error('AnalyticsFlow could not send the refresh summary: ' + cleanMessage_(error));
  }
}
