# AnalyticsFlow test report

Version 1.1.0, tested 2026-12-08. This version starts from the owner's August 2026 version (`/home/user/gsheet/AnalyticsFlow`, which already calls GA4 for real) and adds what our review of the January code found.

## How it was tested

| Layer | Command | What it covers | Result |
|---|---|---|---|
| Static checks | `npm run check` (also part of `npm test`) | Syntax, sidebar/dialog to server wiring, menu handlers, Apps Script API usage typechecked against `@types/google-apps-script`, manifest scopes (including `analytics.readonly` for the enabled Analytics advanced services), inline handlers, unescaped `innerHTML` | 0 errors, 0 warnings |
| Runtime smoke tests | `npm test` | The add-on loads, `onOpen` builds the menu in `AuthMode.NONE` and `FULL` with `createAddonMenu()`, `onInstall` works, every menu item runs on a sample spreadsheet, alone and one after another | pass |
| Unit tests | `npm test` (`test/analyticsflow.test.mjs`) | 15 tests, listed below | 15/15 pass |
| Browser tests | `npm run test:ui` | `ui.test.mjs` renders the sidebar (every tab), Schedule Refreshes, Settings, Property Manager and Help in headless Chromium with `google.script.run` wired to the real server code, fills fields and clicks every visible button; `analyticsflow-flows.test.mjs` runs the property list, search, preview, create, refresh, edit, delete, dashboard, schedule and the dialogs against fake Analytics services | pass |

Totals: `npm test` 31 tests, 31 pass, 0 fail; `npm run test:ui` 8 tests, 8 pass, 0 fail.

The mock runtime provides enabled advanced services as permissive recorders that return `{ items: [], files: [], id }`, which is not what the GA4 APIs return. The unit tests therefore replace `AnalyticsAdmin` with a fake `AccountSummaries.list` (paged, 2 accounts per page) and `AnalyticsData` with a fake `Properties.runReport(request, property)` that records every request and returns realistic `RunReportResponse` objects (`dimensionHeaders`, `metricHeaders` with types, `rows` with string values, `rowCount`, `metadata`). The tests assert on the requests AnalyticsFlow builds.

### Unit tests (`test/analyticsflow.test.mjs`)

1. **Menu, manifest and code**: the menu in `AuthMode.NONE` (Open Analytics Connector, Quick Report, Refresh All Reports, Schedule Refreshes, Property Manager, Settings, Help); the manifest enables `AnalyticsAdmin` and `AnalyticsData` and requests `analytics.readonly` but not Gmail's restricted scope; the source no longer contains `Math.random`, the sample properties, `Analytics.Management` (Universal Analytics), the sample data generator or `GmailApp`; every page is an evaluated template.
2. **Properties**: `accountSummaries.list` is called with `pageSize: 200` and then the `pageToken` of the next page; properties are returned with account names, IDs and types (Subproperty) and sorted; a disabled Admin API gives "not enabled for this Apps Script project"; no access gives an empty list.
3. **runReport request**: the property name, "Last 28 days" resolved to 28 days ending yesterday in the spreadsheet's time zone, metrics, dimensions including a custom `customEvent:plan`, ordered by date, `limit` = maximum rows, `offset` 0, and an excluding "begins with /blog" filter as `notExpression`; without a date dimension the top rows come first; custom dates are sent as given; no filter means no `dimensionFilter`.
4. **Report sheet**: rows 1–4 (name, property with ID and account, exact dates, update time in New York), friendly headers with "(seconds)" and the currency "(EUR)", GA4 dates (`20261101`) as dates in the spreadsheet's time zone, numbers as numbers, a page path `/2024/sale` and a page title starting with `=` kept as text (no formula), number formats `yyyy-mm-dd`, `#,##0`, `0.00%`, `#,##0.0`, `#,##0.00`, 6 frozen rows, the report saved with its sheet and row count; the reply reaches the sidebar (1.0 returned a Sheet object, which arrived as `null`).
5. **Paging and limits**: 1,500 rows arrive in three requests (offsets 0, 700, 1400) and the sheet grows past 1,000 rows; with maximum rows 1,200 only 1,200 rows are written and both the result and the sheet say "Only the first 1,200 rows of 1,500 were written".
6. **Validation**: no property, a Universal Analytics ID, no metric, 11 metrics, 10 dimensions, an invalid API name, reversed custom dates, dates before 2015-08-14, 30 February, an invalid regular expression, 0 maximum rows, a duplicate report name, a name used by another sheet and an empty name are refused with friendly messages, without any request to Google Analytics and without touching the other sheet.
7. **Errors and empty results**: "Field users is not a valid metric" is shown as "Could not run the report for Acme Website: Field users is not a valid metric." and no sheet is created; a permission error explains that Viewer access is needed; an empty, thresholded result writes the headers, "No data for these dates." and the thresholding note.
8. **Date ranges**: today, yesterday, last 7 and 90 days (ending yesterday), this month, last month, this year and last year, calculated in the spreadsheet's time zone.
9. **Preview**: asks for 10 rows, returns them as text ("2026-11-01", "1,000", "50.00%") with "25 rows ... the first 10 are shown", and writes no sheet and no report.
10. **Edit, refresh, refresh all, delete**: editing renames the same sheet (same sheet ID) and rewrites it; refresh all reports 1 of 2 with the failing report's reason, stores the failed status and counts it in the dashboard; refreshing that report alone reports the error; a deleted report sheet is created again on refresh; deleting a report keeps its sheet.
11. **Report list and dashboard**: real counts (2 reports, 1 scheduled, 2 refreshed today, 6 rows, 0 failing, last refresh time); the "AnalyticsFlow Reports" sheet lists name, sheet, property, ID, dates, metrics, dimensions, filter ("Country is exactly "Germany""), schedule, last refresh, rows and status.
12. **Schedule**: needs a report and at least one ticked report; invalid hours and month days are refused; monthly on day 15 at 00:00 creates one trigger in the spreadsheet's time zone (midnight stays midnight); only the ticked reports are flagged; saving weekly replaces the trigger; a successful run sends no email with "only when a refresh fails", a failing run emails the user through MailApp with the failed report, the reason and the spreadsheet link; the last run is recorded; a trigger without a schedule removes itself; Remove schedule deletes the trigger and keeps the reports.
13. **Quick Report**: without a default property it opens the sidebar with the quick fields selected and sends no request; with a default property it creates "Traffic overview - Acme Website" with sessions, active users, new users, views and engagement rate by date and the default maximum rows, and a second click updates the same report.
14. **Settings and Property Manager**: defaults (last 28 days, 10,000 rows, the spreadsheet's time zone); a property ID without `properties/`, "Custom dates" as default and 100,001 rows are refused; Make default saves the property; Copy the list writes a "GA4 Properties" sheet with accounts, IDs and types.
15. **The owner's defaults and menu**: a schedule saved without a choice emails a summary after every run (also after a successful one), as the owner's version did; the menu has **Report Builder**, which opens the sidebar; the field catalog contains every metric and dimension of the owner's list (`conversions` is offered as Key events).

### Browser flow tests (`test-ui/analyticsflow-flows.test.mjs`)

1. The sidebar at 300 px with fake Analytics services: the property list (a property named `<img src=x onerror=alert(1)>` is shown as text), search, Create without a property or metric sends nothing, Preview shows rows as text and writes no sheet, Create report writes the sheet and confirms with the row count, the Reports tab lists, refreshes, edits (the same sheet is renamed) and deletes with a second click (the sheet is kept), and the dashboard.
2. The Schedule dialog (the email choice defaults to "after every scheduled refresh", nothing is scheduled until a report is ticked, one trigger, removing asks for a second click), the Settings dialog and the Property Manager (markup stays text).

### Additional checks done during the review

- **Against the earlier code**: the first 14 unit tests were run against the January `Code.gs`, `Sidebar.html` and manifest in a scratch copy; all 14 fail there. Against the owner's version most of them fail too (they need the new report model), which is why the table above was made by reproducing each bug separately.
- **Mutation checks**: removing `inTimezone`, ending "Last 28 days" today, removing paging, removing the text protection, ignoring "exclude" in filters, creating the sheet before the request, and emailing after every run each make the matching test fail.
- **Scripted browser session** (Playwright with the same `google.script.run` bridge as the UI harness and fake GA4 services): properties load, a property named `<img src=x onerror=...>` stays text (no script ran), search filters the list, Create report without a property or metric shows what is missing, Preview shows a 10-row table with "45.67%" engagement rates, Create report writes the sheet and reports "Created report "Sessions by Date" with 14 rows", the Reports tab lists it, Refresh, Edit (rename, "Update report") and Delete with confirmation work, the Dashboard shows 1 report and 14 rows, and Quick report selects its fields. No page or console errors.
- **Screenshots** of the sidebar and dialogs were reviewed at sidebar width.

## What the owner's version had already fixed

The earlier review of the January code listed 22 bugs (numbered below). The owner's version fixed **8** of them outright, resolved one (#14) by removing the two buttons, partly fixed **5** and left **8** untouched. Each was reproduced by running the owner's code in the mock (with a fake `UrlFetchApp`). Line numbers are in the owner's files (`/home/user/gsheet/AnalyticsFlow/`).

| # | Earlier bug | Owner's version |
|---|---|---|
| 1 | Reports filled with `Math.random()` data | Fixed: real `runReport` via `UrlFetchApp` (Code.gs:99-250). Replaced by the Analytics Data advanced service, with paging, typed values and Google's notes |
| 2 | UA Management API and hard-coded sample properties | Fixed: Admin API `accountSummaries` (Code.gs:126-170) |
| 3 | UA metric and dimension names | Fixed: GA4 names (Code.gs:933-962) |
| 4 | `createReportSheet` returned a Sheet object | Fixed: plain result (Code.gs:298-373) |
| 5 | Existing sheet erased, sheet created before data, locale date in the name | Partly: data is fetched first; a user's sheet with the report's name is still erased (Code.gs:317, reproduced: a sheet "Notes" was overwritten) and the default name uses the server's locale date (Code.gs:301) |
| 6 | Date ranges: 8 days, UTC, "last month" | Present: Code.gs:569-603 (reproduced: "last 7 days" was 8 days) and Sidebar.html:1100-1125, 1188-1210 (browser time, UTC dates) |
| 7 | Scheduler.html and Settings.html missing | Fixed: both added (their layout is kept in the new dialogs) |
| 8 | Schedule: `hour \|\| 9`, no time zone, trigger per save | Present: Code.gs:610-680 (reproduced: midnight became 9:00; a second schedule fails with Google's "too many time-based triggers", because an add-on may have one per person and document) |
| 9 | Refresh ignored "auto-refresh"; emails after every run through Gmail | Partly: mail goes through `MailApp` and per-report results exist (Code.gs:496-545, 789-828); the refresh still covers every report (reproduced) and the email choice is one on/off flag |
| 10 | Refresh All gives no feedback | Fixed: `refreshAllReportsFromMenu` (Code.gs:546-566) |
| 11 | Report configs keyed by sheet name, shared list without a lock | Partly: the sheet is found by its ID (Code.gs:254-277); the list and the per-name keys are still read and written without a lock (Code.gs:380-440), so renaming a report in the list is not possible |
| 12 | Settings written on first read, unused `timezone` | Present: Code.gs:831-880 (reproduced: defaults written on read; `timezone: 'America/New_York'` is a hard-coded time zone that nothing uses); the Settings dialog now exists |
| 13 | Dashboard invented numbers | Partly: rows are real (`rowsImported`, Code.gs:889-925); "recent" reports are the first five in list order; dates in the browser's time zone (Sidebar.html:1265, 1333, 1345) |
| 14 | Preview and Export only showed messages | Fixed by removal in the owner's sidebar: the buttons are gone, so there was no preview and no report list sheet; both now work |
| 15 | Quick Report, Report Builder, Property Manager only alerts | Present: Code.gs:967-996 (alert first, then the sidebar) |
| 16 | Tabs use the global `event` | Present: Sidebar.html:870 |
| 17 | Unescaped `innerHTML`, IDs in inline handlers | Fixed: `escapeHtml` everywhere (the XSS checker agrees) |
| 18 | Failures only in the browser console | Present: Sidebar.html:903, 985, 1173, 1243, 1310, 1324 |
| 19 | `.loading { display: none }` | Present: Sidebar.html:443 |
| 20 | Hint replaces other messages | Present: Sidebar.html:1125 |
| 21 | About lists features that do not exist | Fixed: accurate text (Code.gs:1024-1043); now a Help dialog |
| 22 | Manifest asked for restricted mail scope and enabled no service | Partly: `script.send_mail`, no Gmail scope; but `script.external_request` and `UrlFetchApp` instead of the advanced services, and `userinfo.email` used with `Session.getActiveUser()` |

The 14 bugs that were present, partly fixed or only resolved by removing a feature were fixed by taking the reviewed implementation (`Code.gs`, `Reports.gs`, `Schedule.gs`, the sidebar and the dialogs) and keeping the owner's decisions listed below; the earlier report's fix descriptions apply to each row.

## New findings in the owner's version

| # | Owner's file:line | Symptom | Fix |
|---|---|---|---|
| N1 | Code.gs:381-440 | Every report setting lives under a key made from the sheet name; the list of names is read, changed and written back without a lock, so two quick saves can drop a report | One property per report id, document lock |
| N2 | Code.gs:326, 818 | Times written into report sheets and emails use the script's time zone (`toLocaleString()`) | Spreadsheet time zone, `Etc/UTC` in the manifest |
| N3 | Code.gs:831-880 | Default `timezone: 'America/New_York'`, a hard-coded zone | Removed; everything uses the spreadsheet's zone |
| N4 | Code.gs:610-680, Scheduler.html | The dialog accepts several schedules, but Google lets an add-on have one time-driven trigger per person and document: the second is refused | One schedule (covering the reports you tick), replaced on save |
| N5 | Code.gs:569-603 | "Last month" on the 31st gives March 1 to February 28 (`setMonth` on today's date) | Ranges computed from calendar dates in the spreadsheet's zone |
| N6 | Code.gs:190-250 | `pullGA4Data` asked for at most 10,000 rows in one request and ignored paging; a report of more rows stopped silently (only a note that more exist) | Paging up to 100,000 rows with a note when more exist |

## Owner's features: kept, ported, changed

**Kept:** GA4 only (Universal Analytics is not supported; the owner's header comment says so and is kept word for word); real data only, with Google's error shown and nothing written when a request fails; properties listed from the Admin API with all pages, account and numeric ID; the GA4 field names of the owner's list (sessions, total/active/new users, views, event count, bounce and engagement rate, average session duration, revenue; date, source, medium, campaign, page path, title, device, country, city, browser, operating system); number formats per metric; sheets found by ID, never by whichever sheet is active, and no use of the active sheet or UI in triggers; the daily, weekly and monthly schedule with a chosen hour; the email summary after a scheduled refresh (still after every run by default); Refresh All from the menu with the result; the dashboard with real row counts; the menu items Open Analytics Connector, Quick Report, Refresh All Reports, Schedule Refreshes, Report Builder, Property Manager, Settings; the Scheduler and Settings dialogs (rebuilt on the same look).

**Ported from our review:** everything in the earlier report: report builder with up to 10 metrics and 9 dimensions, custom fields by API name, filter, preview, edit, delete, report list sheet, hourly schedules, per-schedule email choices, Quick Report that creates a report, Property Manager dialog, Help dialog, dashboard with real freshness, spreadsheet-time-zone date ranges, one property per report, document lock.

**Changed from the owner's version, and why:** UrlFetch with the user's OAuth token replaced by the Analytics Admin and Data advanced services (the same GA4 endpoints and the same user token, but no `script.external_request` scope and typed requests); multiple schedules replaced by one (Google's trigger limit); the "Conversions" metric is "Key events" in the list (renamed in GA4; `conversions` can still be typed as an API name); the owner's `getVersion`, `showAbout`, `getAllReportConfigs` and similar functions are replaced by Help and the new report functions; the version constant is `1.1.0`. **Removed from the owner's version:** nothing that worked.

## Owner's checkers

Run on the final `src/` in a scratch layout with a copy of `/home/user/gsheet/tools`: wiring, smoke, ux, xss, honesty, callgraph, scopes, apisig, run, idtest, crud, formula, injection, undo, finance, logic, tz, locale, silent, stub, dead, blast. All pass except three that disagree for reasons of their mock, not of the add-on:

- `scopes.js` reports `analytics.readonly` as EXCESS. It looks for `UrlFetchApp` hosts, but the Analytics Admin and Data **advanced services** need `analytics.readonly` (Apps Script requires the scope of an enabled advanced service; the static checker of this repository, which knows the services from the Google typings, requires it and passes).
- `run.js` reports `AnalyticsAdmin is not defined` in `listGa4Properties()`: `gasmock.js` does not provide advanced services. With the two services added to a scratch copy of the mock, `run.js` runs all 15 functions with no error.
- `smoke.js` reports `showLoading`, `clearNode` and `onServerError` as not defined: the pages include `CommonScript.html` with a template scriptlet (`<?!= include('CommonScript') ?>`), which `smoke.js` loads as plain HTML. With the includes inlined in a scratch copy, `smoke.js` reports 0 problems in all 7 pages.

`undo.js`, `locale.js` and `finance.js` have nothing to exercise (no sheet cleaning, locale parsing or finance in this add-on).

## Known limitations

- **The GA4 calls have never run against Google in either version.** `WAVES.md` lists the owner's GA4 integration among the unproven live calls; this version uses the `AnalyticsAdmin` and `AnalyticsData` advanced services (v1beta) instead of `UrlFetchApp`, and the same applies to it.
- **The GA4 APIs are faked in the tests.** The offered fields use the documented Google Analytics Data API names, but they were not checked against a live property during this review (no access to Google's APIs from the test environment). Run the manual checklist with a real property before publishing; GA4 decides which metrics and dimensions can be combined and reports incompatible ones as errors, which AnalyticsFlow shows.
- **Scheduled refreshes rely on Apps Script running the trigger in the spreadsheet's context** (`SpreadsheetApp.getActiveSpreadsheet()`, so the add-on can keep the `spreadsheets.currentonly` scope). Google does not run installable triggers in test deployments; verify once with the copy-and-paste install or a published version.
- Add-on restrictions: one schedule per person and spreadsheet, at most hourly, and Google runs it within the chosen hour. A refresh-all run stops starting new reports after about 5 minutes (Apps Script stops scripts after 6 minutes); remaining reports are reported as not refreshed.
- One date range per report (no period comparisons), one dimension filter, no metric filters, segments or real-time reports.
- Relative dates are calculated in the spreadsheet's time zone; if it differs from the property's time zone, "today" can differ by a day around midnight.
- Report sheets are rewritten on every refresh; formulas and formatting added to a report sheet are not kept.
- For a published add-on, the Google Cloud project must have the Google Analytics Admin API and Data API enabled.
- The specs in `specs/` describe a much larger product (segments, comparisons, alerts, exports to other formats) that is not implemented.

## Manual checklist (real Google Sheets)

1. Install AnalyticsFlow (copy-and-paste install or test deployment) with a Google account that has Viewer access to at least one GA4 property; open a spreadsheet and authorize.
2. **Open Analytics Connector**: your properties appear grouped by account; search works.
3. Choose a property, "Last 28 days", Sessions, Active users and Engagement rate by Date; **Preview** shows 10 rows that match the GA4 Reports > Acquisition numbers for those days.
4. **Create report**: the sheet shows the property, the dates (ending yesterday), real dates in column A and percentages in the rate column.
5. Add a filter "Page path begins with /blog" and a custom dimension by API name, create a second report and compare with GA4's Explore.
6. **Edit** the first report (rename it, add Views): the same sheet is renamed and updated.
7. **Settings**: choose the default property; **Quick Report** creates "Traffic overview - <property>".
8. **Schedule Refreshes**: hourly, tick one report, "Email me only when a refresh fails"; after a run the report's "Updated" line and the dashboard change. Remove your access to the property (or pick a report on a property you cannot read) to check the failure email.
9. **Property Manager > Copy the list to a sheet** lists the properties with IDs.
10. Before the first run in a standard Cloud project, enable the **Google Analytics Admin API** and **Google Analytics Data API** there; with the manifest's two services installed, check that the first **Open Analytics Connector** asks for read-only Analytics access and does not ask for permission to send requests to other services (no `script.external_request`).
11. **Schedule Refreshes** with the default email choice ("after every scheduled refresh"): after a successful run you get a summary email; switch to "only when a refresh fails" and check that none arrives. Check the schedule's hour in **File > Settings > Time zone** (change the spreadsheet time zone and save the schedule again).
12. **Extensions > AnalyticsFlow > Report Builder** opens the sidebar on the Create tab.
13. Rename a report's sheet by hand and press **Refresh** on it: the renamed sheet is updated, not a new one; create a sheet named like a report before creating that report: it is refused and your sheet is untouched.
