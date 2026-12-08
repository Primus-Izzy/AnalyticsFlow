# AnalyticsFlow

**Author:** [Isreal Oyarinde](https://github.com/Primus-Izzy)

> **Universal Analytics is not supported, and filters/segments are not
> implemented.** Everything else below pulls live data from Google Analytics 4
> using your own OAuth token. An earlier version of this add-on never called any
> API: `pullGA4Data` returned `generateSampleAnalyticsData()` — `Math.random()`
> sessions, users, bounce rates and revenue — and wrote them into the user's
> spreadsheet under a "AnalyticsFlow Report" heading. It also listed sample
> properties whenever the (retired) UA Management API failed. Both the sample
> generator and every fallback path to it have been deleted. If a request fails,
> AnalyticsFlow shows Google's error and writes nothing.

## 1. Summary

AnalyticsFlow pulls Google Analytics 4 data into Google Sheets. You pick a GA4
property, metrics, dimensions and a date range; AnalyticsFlow builds a sheet from
the API response and can rebuild it on a schedule.

## 2. How the data is fetched

*   **Property list** — `GET https://analyticsadmin.googleapis.com/v1beta/accountSummaries`
    (paginated), returning every GA4 property the signed-in account can read.
    Universal Analytics properties are not returned.
*   **Report data** — `POST https://analyticsdata.googleapis.com/v1beta/properties/{id}:runReport`
    with the selected `metrics`, `dimensions`, `dateRanges` and a row `limit`.
*   **Authentication** — `UrlFetchApp` with `Authorization: Bearer <ScriptApp.getOAuthToken()>`.
    No API key, no service account, no stored credentials.
*   **Failures** — every call uses `muteHttpExceptions` and inspects the status
    code. 401/403/404/429/400 are translated into a specific message (API not
    enabled, no access to that property, property not found, quota exceeded,
    invalid metric/dimension combination) and returned to the UI. **There is no
    fallback to sample data anywhere.**
*   **Data is pulled before the sheet is touched**, so a failed refresh leaves
    the previous report intact rather than clearing it.

## 3. Core Features

*   **GA4 Data Connector** — select a property, metrics, dimensions and a date
    range (relative presets or a custom range).
*   **Report sheets** — headers, metadata (property, date range, pull time), the
    API rows, GA4-appropriate number formats, and a frozen header row. When GA4
    reports more matching rows than the row limit allowed, the sheet says so
    explicitly rather than presenting a truncated pull as complete.
*   **Scheduled refresh** — daily, weekly or monthly time-driven triggers that
    re-run every saved report. Each report resolves its own target sheet by
    stored **sheet ID**, so a refresh never writes into whichever sheet happens
    to be active in trigger context, and survives the user renaming the sheet.
    If the container spreadsheet is unreachable, the run raises a clear error
    instead of writing somewhere unexpected.
*   **Refresh notifications** — an email summary of each scheduled refresh,
    listing per-report success, rows imported, and any error. Sent for failures
    as well as successes; previously only successes were reported.

## 4. Not implemented

*   **Universal Analytics.** The `Analytics.Management.*` advanced-service code
    and the `analytics` v3 advanced service have been removed; the API is retired.
*   **Filters and segments.** The sidebar does not offer them and `runReport` is
    sent without `dimensionFilter` or `metricFilter`.
*   **Charts and dashboards inside the sheet.** Use the Sheets charting UI on the
    report sheet.
*   **Report list export.** The button that claimed to do this did nothing and
    has been removed.
*   **Data preview.** The "Preview Data" button showed a static message about
    sample data and has been removed. Create the report to see real rows.

## 5. Technical Stack

*   **Backend:** Google Apps Script, `UrlFetchApp` against the GA4 Data API and
    Analytics Admin API, `MailApp` for notifications, `ScriptApp` for triggers.
*   **Frontend:** Sidebar, scheduler dialog and settings dialog in HTML Service.
*   **Data Storage:** Report rows live in the user's sheet. Report configs,
    schedule configs and user settings live in `PropertiesService`.

## 6. Setup

1.  Authorise the add-on. It requests `analytics.readonly` and
    `script.external_request`.
2.  The Google Analytics Data API and Analytics Admin API must be enabled on the
    script's Cloud project. If they are not, AnalyticsFlow reports exactly that
    (HTTP 403 `accessNotConfigured`) instead of falling back to fake numbers.

## 7. OAuth Scopes

| Scope | Used for |
| --- | --- |
| `spreadsheets.currentonly` | Writing report sheets in the current spreadsheet |
| `script.container.ui` | Menu, sidebar and dialogs |
| `script.scriptapp` | Creating and deleting the refresh triggers |
| `script.external_request` | `UrlFetchApp` calls to the GA4 APIs |
| `analytics.readonly` | Reading GA4 properties and report data |
| `script.send_mail` | Refresh summary emails |
| `userinfo.email` | Addressing the summary email to the signed-in user |

The retired `analytics` v3 advanced service was removed from `dependencies`, and
`gmail.send` was narrowed to `script.send_mail` (`MailApp` instead of `GmailApp`).

## 8. Quotas and Limits

*   **GA4 Data API:** subject to Google's per-property token quotas. A 429 is
    surfaced as a quota message, not swallowed.
*   **Row limit:** capped at 10,000 rows per request (`MAX_ROWS_PER_REQUEST`),
    with a user-configurable ceiling in Settings.
*   **Script runtime:** a "Refresh All" runs one `runReport` per saved report
    sequentially; many large reports can approach the 6-minute execution cap.
*   **Mail:** consumer accounts get 100 recipients/day, Workspace accounts 1,500.

## 9. Market and Competition

*   **Target Audience:** Marketers, analysts and site owners who want GA4 data in
    a sheet they can pivot and chart.
*   **Key Competitors:** Google's own GA4 Sheets connector, Looker Studio.
*   **Competitive Advantage:** a saved-report model with scheduled rebuilds and
    plain-English API error reporting.
