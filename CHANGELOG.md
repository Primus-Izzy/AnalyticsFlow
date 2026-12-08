# Changelog

## 1.1.0 - 2026-12-08

### Fixed

- **The analytics data was fake.** Reports never called Google Analytics: every report was filled with random numbers (`Math.random()`) for made-up sources and pages, presented as your data. Reports now come from the Google Analytics Data API (`properties.runReport`) through the Analytics Data advanced service.
- **The property list was fake or broken.** It used the Universal Analytics Management API, which Google has shut down (and which never listed GA4 properties), and whenever that failed the sidebar silently showed two hard-coded sample properties ("My Website - GA4"). Properties now come from the Google Analytics Admin API (`accountSummaries.list`, all pages), grouped by account.
- The metrics and dimensions were Universal Analytics names (users, pageviews, sessionDuration, conversionRate, revenue, source, medium, campaign) that GA4 rejects. The builder now offers valid GA4 fields (active users, total users, views, average session duration, key events, purchase revenue, session source / medium, landing page...) and accepts any other GA4 field or custom dimension/metric by its API name.
- **Create Report never reported success**: the server returned the Sheet object, which `google.script.run` cannot send, so the sidebar received nothing and stayed silent. It also created the sheet before fetching data (a failed request left an empty sheet) and erased any existing sheet that had the report's name.
- Date ranges: "Last 7 days" included today (8 days), dates were calculated in UTC (the wrong day in the evening in the Americas), and "Last month" broke near the end of a month (on March 31 it asked for March 1 to February 28). Ranges are now calculated in the spreadsheet's time zone, "Last N days" ends yesterday like in Google Analytics, and custom dates are validated.
- **Schedule Refreshes** and **Settings** failed: their dialogs were never written, and the error was hidden behind "Error opening scheduler. Please try again."
- The scheduled refresh ignored the per-report "Enable auto-refresh" setting and refreshed every report; it ran at UTC hours and turned midnight into 9:00; each save added another trigger without removing the old one (add-ons may only have one time trigger per user and spreadsheet); and it emailed after every run even when all reports had failed, through Gmail with a restricted scope.
- **Refresh All Reports** from the menu gave no feedback at all; it now shows how many reports were refreshed and why others failed.
- Report settings were stored by sheet name, so renaming a report sheet broke its refresh; they are now stored per report, the sheet is tracked by its ID, and changes are made under a document lock.
- The Dashboard's "Data Points" was an invented estimate (number of reports × 1000) and "Recent Reports" were simply the first five; the dashboard now shows real counts from your reports, and the latest refreshes.
- "Preview Data" and "Export Reports List" only displayed messages ("Report preview shows sample data structure", "Export functionality would create a summary"). Both now work.
- The Quick Report button selected Universal Analytics fields and highlighted the wrong element instead of the Create tab (it relied on the global `event`); the Quick Report and Property Manager menu items only showed messages pointing to the sidebar, and the Report Builder item showed one before opening the sidebar.
- Metric names and descriptions and the property type were inserted into the sidebar as HTML, and property IDs were pasted into inline JavaScript; several errors were only written to the browser console; every "Loading…" indicator was invisible (`display: none`); a hint appeared on every metric click and replaced other messages; times were shown in the browser's time zone.
- The About box listed features that did not exist (Universal Analytics, segmentation, dashboards and visualizations).

### Added

- Report builder with date presets, custom dates, up to 10 metrics and 9 dimensions, extra fields by API name and an optional dimension filter (contains, exact, begins with, ends with, regular expression, or exclude).
- Report sheets with a description of the property, dates, filter and update time, Google's notes (thresholding, "(other)" rows, row limit), friendly column names, real dates and number formats per metric type (counts, percentages, seconds, currency), and paging up to 100,000 rows.
- Preview of the first 10 rows; Refresh, Open, Edit and Delete per report; list of reports in a sheet.
- **Schedule Refreshes** dialog: every 1–12 hours, daily, weekly or monthly in the spreadsheet's time zone, a choice of reports, and email summaries (always, only on failure, or never) sent with MailApp to you.
- **Settings** dialog (default property, default date range, maximum rows) and **Property Manager** dialog (all properties with IDs, default property, copy the list to a sheet).
- **Quick Report** creates or refreshes a traffic overview for the default property in one click.
- **Help** dialog with usage and troubleshooting.
- Unit tests (`test/analyticsflow.test.mjs`) with fake Analytics Admin and Analytics Data services, README, TESTING.md and marketplace listing data.

### Changed

- `appsscript.json` enables the Analytics Admin and Analytics Data advanced services and requests `analytics.readonly`; Gmail's restricted `https://mail.google.com/` scope was replaced by `script.send_mail`.
- The sidebar was rebuilt on the same look (Create, Reports and Dashboard tabs); styles and helpers are shared with the new dialogs. The server code is split into `Code.gs`, `Reports.gs` and `Schedule.gs`.
- Settings are stored per spreadsheet only when you save them (1.0 wrote defaults on every read), and the setting for a time zone (which defaulted to New York and was never used) is gone: everything uses the spreadsheet's time zone.
- Report Builder in the menu opens the sidebar on its Create tab without a message first.
- Google Analytics is called through the Analytics Admin and Analytics Data advanced services instead of `UrlFetchApp` with the user's OAuth token, so the add-on no longer needs the `script.external_request` scope.
- New schedules email a summary after every run unless you choose otherwise (as the earlier version did when notifications were on); the choices are now per schedule: after every run, only when a refresh fails, or never.
- One schedule per person and spreadsheet instead of a list of schedules: Google lets an add-on have only one time-driven trigger per person and document, so a second schedule failed. The schedule now covers the reports you tick.
- The "Conversions" metric of the field list is "Key events" (GA4 renamed it); any other field, including `conversions`, can still be typed by its API name.

### Removed

- **Universal Analytics support**: Google shut down Universal Analytics and its Management and Reporting APIs. AnalyticsFlow works with Google Analytics 4 properties.
- The sample properties and generated sample data (`getSampleGA4Properties`, `generateSampleAnalyticsData`).
- Reports created by 1.0 contained generated data, not your analytics data, and their settings referred to Universal Analytics fields, so they are not carried over: create them again in the sidebar. A 1.0 scheduled trigger removes itself the next time it runs.

## 1.0.0

- Original release.
