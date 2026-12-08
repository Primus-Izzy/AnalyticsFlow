# AnalyticsFlow

Pull your Google Analytics 4 data into Google Sheets as report sheets you can refresh with one click or on a schedule.

**Author:** [Isreal Oyarinde](https://github.com/Primus-Izzy) · **Repository:** https://github.com/Primus-Izzy/AnalyticsFlow · **Website:** https://primus-izzy.github.io/AnalyticsFlow/

## Features

- **Your GA4 properties**: lists every Google Analytics 4 property your Google account can read, grouped by account (Google Analytics Admin API), with a search box.
- **Report builder** in the sidebar: choose a property, a date range (today, yesterday, last 7 / 28 / 30 / 90 days, this or last month, this or last year, or custom dates), up to 10 metrics and 9 dimensions from a list of common GA4 fields (active users, sessions, engagement rate, views, key events, revenue...; date, month, channel group, source / medium, campaign, landing page, page path, device, country...), plus any other GA4 field or custom dimension/metric by its API name (for example `customEvent:plan`).
- **Filter** rows by a dimension: contains, is exactly, begins with, ends with or matches a regular expression, or exclude the matching rows.
- **Preview** the first 10 rows before creating the report.
- **Report sheets** filled by the Google Analytics Data API (`runReport`): four lines describing the property, the exact dates, the filter and when the data was updated (including Google's notes on thresholding, "(other)" rows or rows cut off by the row limit), the column names in row 6 and the data below. Dates are real dates, rates are percentages, durations are in seconds and revenue is labelled with your property's currency. Up to 100,000 rows per report, with paging.
- **Saved reports**: refresh one report or all of them (relative date ranges move forward), open a report's sheet, edit a report (the sheet is updated, not duplicated), delete it (its sheet is kept), and list all reports in a sheet.
- **Scheduled refreshes** of the reports you choose: every 1–12 hours, daily, weekly or monthly at a chosen hour in the spreadsheet's time zone, also while the spreadsheet is closed, with an email summary after every run (the default), only when a refresh fails, or never.
- **Quick Report**: one menu click creates or refreshes a "Traffic overview" of the last 28 days for your default property (sessions, active users, new users, views and engagement rate by date).
- **Dashboard** tab with the real number of reports, scheduled reports, refreshes in the last 24 hours, rows in your reports, failed reports and the latest refreshes.
- **Property Manager** (all properties with their IDs, choose the default property, copy the list to a sheet), **Settings** (default property, default date range, maximum rows) and **Help**.

## Install

**Google Workspace Marketplace:** coming soon.

### Try it from source

**(a) Without any tools**

1. Create a new Google Sheets spreadsheet.
2. Open **Extensions > Apps Script**.
3. For each file in [`src/`](src/), create a file with the same name in the Apps Script editor and paste its contents: the script files `Code.gs`, `Reports.gs` and `Schedule.gs`, and the HTML files `Sidebar.html`, `Scheduler.html`, `Settings.html`, `PropertyManager.html`, `Help.html`, `Styles.html` and `CommonScript.html` (enter the names without `.html`).
4. Open **Project Settings**, tick **Show "appsscript.json" manifest file in editor**, then replace the contents of `appsscript.json` with [`src/appsscript.json`](src/appsscript.json). It enables the **Google Analytics Admin API** and **Google Analytics Data API** advanced services (you can also add them under **Services**).
5. Save, then reload the spreadsheet. The AnalyticsFlow menu appears under **Extensions**.

**(b) With clasp**

```bash
npm install
npm run deploy -- login     # sign in to Google once
npm run deploy -- setup     # creates the Apps Script project and .clasp.json
npm run deploy -- push      # uploads src/
```

Then, in the Apps Script editor (`npm run deploy -- open`), choose **Deploy > Test deployments > Install** and open a spreadsheet to try it. (Google does not run installable triggers in test deployments, so try scheduled refreshes with the copy-and-paste install (a) or a published version.)

If the script uses a standard Google Cloud project (needed to publish), enable the **Google Analytics Admin API** and the **Google Analytics Data API** in that project.

## Usage

1. **Extensions > AnalyticsFlow > Open Analytics Connector** opens the sidebar. The first time, Google asks you to allow access to your Analytics data (read only).
2. **Create** tab: click a **property**, choose a **date range**, tick the **metrics** and **dimensions** (or type more API names), optionally set a **filter**, then click **Preview** to see the first rows.
3. Enter a **report name** (it is also the sheet name) and the **maximum rows**, and click **Create report**. The report sheet opens.
4. **Reports** tab: **Refresh**, **Open**, **Edit** or **Delete** a report; **Refresh all reports**; **List reports in a sheet**.
5. **Extensions > AnalyticsFlow > Schedule Refreshes**: choose how often, tick the reports to refresh, choose whether to get an email summary, and click **Save schedule**.
6. **Extensions > AnalyticsFlow > Settings**: choose a default property (used by **Quick Report**), the default date range and the maximum rows per report.
7. **Extensions > AnalyticsFlow > Quick Report** creates or refreshes the traffic overview of the default property. **Refresh All Reports** refreshes everything and shows the result.
8. **Report Builder** opens the sidebar on the Create tab. **Property Manager** lists all your properties; **Help** explains every option.

Relative date ranges are calculated in the spreadsheet's time zone (**File > Settings**); "Last N days" ends yesterday, like in Google Analytics. Report sheets are rewritten on every refresh, so build charts and formulas on another sheet that refers to them.

## Permissions

| Scope | Why |
|---|---|
| `https://www.googleapis.com/auth/analytics.readonly` | List the Google Analytics 4 properties you can read and run reports on them (Analytics Admin and Analytics Data APIs). Read only: AnalyticsFlow cannot change anything in Google Analytics. |
| `https://www.googleapis.com/auth/spreadsheets.currentonly` | Write report sheets and the lists you ask for in the spreadsheet where you use AnalyticsFlow. It cannot open any other spreadsheet. |
| `https://www.googleapis.com/auth/script.scriptapp` | Create and remove the time-driven trigger of your scheduled refresh. |
| `https://www.googleapis.com/auth/script.send_mail` | Email you the result of a scheduled refresh, if you choose that in Schedule Refreshes. It cannot read your email. |
| `https://www.googleapis.com/auth/userinfo.email` | Know your email address, to send that summary to you. |
| `https://www.googleapis.com/auth/script.container.ui` | Show the AnalyticsFlow menu, sidebar, dialogs and messages inside Google Sheets. |

## Privacy

AnalyticsFlow has no server of its own and does not collect analytics. It reads your Google Analytics data with your own Google account through Google's APIs and writes it only into your spreadsheet. Report definitions and settings are stored in the spreadsheet's document properties; your schedule (and whether you want email summaries) is stored in your user properties. Email summaries are sent from your Google account to your own address. No data is sent to any service outside Google.

## Development

```bash
npm install
npm test          # static checks, runtime smoke tests and unit tests (node:test)
npm run test:ui   # renders the sidebar and dialogs in headless Chromium (needs: npx playwright install chromium)
npm run check     # readable static-check report
```

Layout:

- `src/` - the add-on: `Code.gs` (menu, dialogs, settings, properties, field catalog, helpers), `Reports.gs` (report definitions, GA4 requests, report sheets, refreshes, dashboard, Quick Report), `Schedule.gs` (scheduled refreshes and email summaries), the HTML pages (`Sidebar`, `Scheduler`, `Settings`, `PropertyManager`, `Help`) with the shared `Styles` and `CommonScript`, `appsscript.json`
- `test/` - unit tests (`analyticsflow.test.mjs`, with fake Analytics Admin and Analytics Data services) plus the generic static and smoke tests
- `test-ui/` - browser tests: every page clicked through (`ui.test.mjs`) and the report, schedule and dialog flows against fake Analytics services (`analyticsflow-flows.test.mjs`)
- `tools/` - static checker, Apps Script mock runtime, UI harness and clasp deploy helper
- `specs/` - original design notes (they describe a much larger product than this add-on implements)

See [TESTING.md](TESTING.md) for the test report and [CHANGELOG.md](CHANGELOG.md) for changes.

## Contributing

Issues and pull requests are welcome on GitHub: https://github.com/Primus-Izzy/AnalyticsFlow. Please run `npm test` and `npm run test:ui` before opening a pull request.

## License

MIT. See [LICENSE](LICENSE).
