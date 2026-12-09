# Publishing AnalyticsFlow on the Google Workspace Marketplace

This guide takes AnalyticsFlow from this repository to a public listing on the
[Google Workspace Marketplace](https://workspace.google.com/marketplace). Steps 1 to 3 are done once
per Google account; the rest once per add-on. Google's reference:
[Publish an add-on](https://developers.google.com/workspace/add-ons/how-tos/publish-add-on-overview),
[Configure the Marketplace SDK](https://developers.google.com/workspace/marketplace/enable-configure-sdk),
[Create a store listing](https://developers.google.com/workspace/marketplace/create-listing).

**OAuth verification needed:** yes, sensitive-scope verification (free; Google asks for a demo video and it typically takes up to about 10 days).
Check the classification Google shows for each scope on the consent screen's Data Access page; it is authoritative.

## 1. Prepare your computer (once)

1. Install [Node.js](https://nodejs.org) 22 or later and [Git](https://git-scm.com).
2. Turn on the Apps Script API for your Google account: <https://script.google.com/home/usersettings>.
3. In this folder: `npm install`, then `npm run deploy -- login` (opens a browser to sign in).

## 2. Website and domain (once for all add-ons)

The listing needs a homepage, privacy policy, terms of service and support URL. They are already
written for AnalyticsFlow and served by GitHub Pages:

| Page | URL |
|---|---|
| Homepage | https://primus-izzy.github.io/AnalyticsFlow/ |
| Privacy policy | https://primus-izzy.github.io/AnalyticsFlow/privacy.html |
| Terms of service | https://primus-izzy.github.io/AnalyticsFlow/terms.html |
| Support | https://github.com/Primus-Izzy/AnalyticsFlow/issues |

They are published from the `Primus-Izzy.github.io` repository (Settings > Pages > Deploy from
branch `main`, folder `/`). For the OAuth consent screen, Google must see that you own the domain:
in [Google Search Console](https://search.google.com/search-console) add the URL-prefix property
`https://primus-izzy.github.io/`, choose *HTML file* verification, and put the downloaded file in `publish/site-extra/` of
the GSheet-Addons repository (the website is rebuilt from that repository each time it is published,
so a file committed straight to `Primus-Izzy.github.io` would be removed). Once the website has been
published again with the file, press Verify. One verification covers all add-ons.

## 3. Create the Apps Script project

```bash
npm run deploy -- setup
npm run deploy -- push
```

`setup` creates a standalone Apps Script project called "AnalyticsFlow" and writes `.clasp.json`
(keep it; it is ignored by git). To try the add-on before publishing: `npm run deploy -- open`, then
in the Apps Script editor **Deploy > Test deployments > Install**, open any spreadsheet and use
**Extensions > AnalyticsFlow**.

## 4. Google Cloud project

1. In the [Google Cloud console](https://console.cloud.google.com/projectcreate) create a project
   named `analyticsflow`. Note its **project number** (Dashboard).
   Publishing needs this *standard* project; the default one Apps Script creates cannot be used.
2. In the Apps Script editor: **Project Settings > Google Cloud Platform (GCP) Project > Change
   project**, paste the project number, and confirm.

## 5. OAuth consent screen (Google Auth Platform)

In the Cloud console open **Google Auth Platform** (formerly *OAuth consent screen*):

- **Branding**: App name `AnalyticsFlow` (50 characters max, must not contain "Google"); user support
  email; app logo `docs/assets/logo-120.png`; app homepage, privacy policy and terms links from the
  table above; authorized domain `primus-izzy.github.io`; developer contact email.
- **Audience**: User type **External**, then **Publish app** so the status is *In production* (an app
  left in *Testing* or set to *Internal* is a common rejection reason).
- **Data access**: add exactly these scopes (the same list as `src/appsscript.json`):

| Scope | What users see | Justification to paste |
|---|---|---|
| `https://www.googleapis.com/auth/analytics.readonly` | See and download your Google Analytics data | Lists the Google Analytics 4 properties you can read and runs the reports you build on them, through the Google Analytics Admin and Data APIs. Read only: AnalyticsFlow cannot change anything in Google Analytics. |
| `https://www.googleapis.com/auth/script.container.ui` | Display and run third-party web content in prompts and sidebars inside Google applications | Shows the AnalyticsFlow menu, the sidebar, the Schedule, Settings, Property Manager and Help dialogs and messages inside Google Sheets. |
| `https://www.googleapis.com/auth/script.scriptapp` | Allow the add-on to run when you are not present (triggers) | Creates and removes the time-driven trigger that runs your scheduled refresh while the spreadsheet is closed. |
| `https://www.googleapis.com/auth/script.send_mail` | Send email as you | Emails you the summary of a scheduled refresh: after every run by default, or only when a refresh fails, or never, as you choose for the schedule. It cannot read your email. |
| `https://www.googleapis.com/auth/spreadsheets.currentonly` | View and manage the spreadsheet you use the add-on in | Writes report sheets, the report list and the property list into the spreadsheet where you use AnalyticsFlow. It cannot access any other spreadsheet. |
| `https://www.googleapis.com/auth/userinfo.email` | See your primary Google Account email address | Reads your email address so the scheduled refresh summary can be sent to you. |

- **Verification**: submit the app for verification. Record a short screen video (unlisted YouTube
  link) that shows installing AnalyticsFlow, the consent screen with the scopes above, and each feature
  that uses them.
  You can configure the Marketplace listing while verification is pending, but cannot publish until
  it is approved.

## 6. Google Workspace Marketplace SDK

1. **APIs & Services > Library**: enable **Google Workspace Marketplace SDK**.
2. Create a version to publish:
   ```bash
   npm run deploy -- release "AnalyticsFlow 1.1.0"
   ```
   It prints the **Script ID** and **version number**.
3. Marketplace SDK > **App Configuration**:
   - App visibility: **Public**. This choice is permanent.
   - Installation settings: Individual + Admin install.
   - App integration: **Google Workspace add-on > Editor add-on > Sheets add-on**: enter the Script
     ID and the version number.
   - OAuth scopes: the same scopes as in step 5.
   - Developer information: name, website `https://primus-izzy.github.io/AnalyticsFlow/`, email.
4. Marketplace SDK > **Store Listing**:

| Field | Value |
|---|---|
| App name | AnalyticsFlow |
| Short description (200 characters max) | Build Google Analytics 4 reports in a sidebar and get them as Google Sheets: pick a property, dates, metrics and dimensions, preview, refresh with one click or on a schedule. |
| Detailed description | the `description` text in `marketplace.json` (copy below) |
| Category | Marketing & analytics |
| Application icon 128x128 | `docs/assets/icon-128.png` |
| Application icon 32x32 | `docs/assets/icon-32.png` |
| Card banner 220x140 | `docs/assets/banner-220x140.png` |
| Screenshots (1280x800) | `docs/assets/screenshot-1.png`; add real screenshots from your own spreadsheets too |
| Terms of service URL | https://primus-izzy.github.io/AnalyticsFlow/terms.html |
| Privacy policy URL | https://primus-izzy.github.io/AnalyticsFlow/privacy.html |
| Support URL | https://github.com/Primus-Izzy/AnalyticsFlow/issues |

Detailed description to paste:

```text
AnalyticsFlow brings your Google Analytics 4 data into Google Sheets. Open the sidebar, pick one of the GA4 properties your Google account can read, choose a date range, metrics such as sessions, active users, views, key events and revenue, and dimensions such as date, channel group, source / medium, landing page or country. Custom dimensions and metrics can be added by their API name, and an optional filter keeps or excludes rows.

Preview the first rows, then create the report. Each report gets its own sheet with a short description of the property, the exact dates and the time of the last update, followed by the data: real dates, percentages for rates, seconds for durations and your property's currency for revenue. When Google Analytics withholds rows for privacy or groups rare values, the sheet says so.

Keep reports up to date with one click, refresh them all from the menu, or schedule a refresh every few hours, daily, weekly or monthly, even while the spreadsheet is closed. You can get an email summary after every scheduled refresh (the default), only when something fails, or never.

Quick Report creates a 28-day traffic overview for your default property in one click, the Property Manager lists all your properties with their IDs, and the dashboard shows how many reports you have and how fresh they are.

AnalyticsFlow uses Google's official Analytics Admin and Analytics Data APIs with read-only access through your own Google account. It has no server of its own: your data goes only from Google Analytics into your spreadsheet.

Features:
- Lists all Google Analytics 4 properties you can read, grouped by account
- Report builder with date presets or custom dates, up to 10 metrics and 9 dimensions
- Custom dimensions and metrics by API name, and an optional include or exclude filter
- Preview the first 10 rows before creating a report
- Report sheets with real dates, percentages, durations and currency, up to 100,000 rows
- Notes on thresholding, (other) rows and row limits in every report
- Refresh, edit, open and delete saved reports; list them in a sheet
- Scheduled refreshes every few hours, daily, weekly or monthly in your time zone
- Email summary after scheduled refreshes: after every run (default), only on failure, or never
- One-click Quick Report for your default property
- Property Manager with property IDs and a copy-to-sheet option
- Dashboard with report counts, rows and the latest refreshes

How to use:
1. Open a spreadsheet and choose Extensions > AnalyticsFlow > Open Analytics Connector.
2. Allow AnalyticsFlow to read your Google Analytics data (read only).
3. Click a property, choose a date range and tick the metrics and dimensions you need.
4. Click Preview to check the first rows, enter a report name and click Create report.
5. Refresh reports from the Reports tab or with Extensions > AnalyticsFlow > Refresh All Reports.
6. Choose Extensions > AnalyticsFlow > Schedule Refreshes to keep the reports up to date automatically.

AnalyticsFlow is free and open source: https://github.com/Primus-Izzy/AnalyticsFlow
```

5. Press **Publish**. Google reviews the listing (and the OAuth verification if needed) and emails
   you the result.

## 7. Releasing updates

```bash
npm test && npm run test:ui
npm run deploy -- release "What changed"
```

Then change the version number on the Marketplace SDK **App Configuration** page and save. Do not
create a new *deployment* for updates; editor add-ons are published by version number.
