<img src="public/brand-mark.png" alt="" width="88" height="88">

# Social Post Desk

Social Post Desk runs on your computer. Schedule LinkedIn Company Page posts, see what brings people to your website, and save project reports from GA4, Search Console and LinkedIn. Connect Google Ads for campaign reporting. The MIT-licensed dashboard uses Node.js and SQLite.

### Try it locally

With Node.js 24 or newer installed, run these commands in a terminal.

```sh
git clone https://github.com/JefferyHus/social-post-desk.git
cd social-post-desk
npm run demo
```

Open [the local demo](http://127.0.0.1:3010) and sign in with `social-desk-demo`. Choose **Example Studio → Reports & calendar** to explore fictional data. The demo needs no API credentials or package install. Press Ctrl+C to stop it.

https://github.com/user-attachments/assets/6e20a12b-07af-4601-8162-b01b8dac2bfc

[Contribute](CONTRIBUTING.md)

## What it does

- Keep separate drafts, publishing activity, and data source connections for multiple projects.
- Review SEO opportunities in a separate view: Google filters finalized web queries to eight or more words before returning a bounded shortlist of page/query pairs. Adjust impression and CTR filters, then export the selected rows with the window and filters; edit pages manually. The shortlist can omit data and is not a complete ranking.
- Connect a read-only Google Analytics 4 property per project. See active users, sessions, views, key events, daily traffic, acquisition channels and top pages. Export the selected 7-, 28- or 90-day report to CSV. Build an on-demand custom report with selected metrics, breakdowns and dates, and save its definition per project.
- Write a text or link post, review its exact content and company page, then publish it on demand.
- Keep the LinkedIn permalink and check ambiguous publishing attempts without automatically resending them.
- Look up the latest 20 company posts and their lifetime organic metrics. View company-wide totals for the last 7, 28, or 90 complete UTC days.
- Download the selected project’s report as a CSV with page totals and per-post lifetime metrics.
- Prepare and copy drafts before connecting LinkedIn. Use the official company page to publish manually when needed.

The LinkedIn date filter applies to company totals. The recent-post list and each post's lifetime metrics are separate views. If two projects use the same LinkedIn Page, each project's drafts and activity remain separate. LinkedIn returns the same page-level totals and recent company posts for both connections.

## Try the demo

Run `npm run demo` with Node.js 24 or later. Open [the demo](http://127.0.0.1:3010) and sign in with `social-desk-demo`. It runs on loopback with fictional projects, an in-memory database and simulated LinkedIn and Google Analytics providers. Open **Analytics** for the example website report and custom report builder; all demo report data is fictional. To try a simulated connection, select **Example Workshop** and enter property ID `4242001`. Demo changes reset on restart.

## Run a private instance

Use Node.js 24 or newer on macOS or Linux. On Windows, use a Linux environment such as WSL2 and clone into its Linux home directory so private file permissions work. From the checkout, initialize the instance once.

```sh
npm run setup
```

Setup writes a private `.env` containing independently generated credentials and preserves an existing configuration. Open the file in your editor to read the sign-in password. For manual setup, copy `.env.example` to `.env` under `umask 077`.

For manual setup, set `SOCIAL_DESK_PASSWORD` to a long, unique password and `SOCIAL_DESK_ENCRYPTION_KEY` to a separate 64-character hexadecimal value. To generate the key, run `openssl rand -hex 32` in a private terminal and put the result directly in `.env`. Keep the key and a private database backup together in your secure backup process. Losing the key makes stored platform credentials unreadable.

```sh
npm start
```

Open [the local app](http://127.0.0.1:3000). Sessions expire after eight hours. A restart signs users out and cancels unfinished OAuth handshakes. Use a private data directory that is writable only by the operating-system account running the app. The default is `data/`.

For remote access, run one process on a loopback address behind a TLS reverse proxy on the same host. Set `APP_ORIGIN` to the exact external HTTPS origin. Preserve the public Host header, and prevent the proxy from logging query parameters on all `/oauth/` callback routes. Restrict access to your team, ideally through a private network or a trusted access gateway. This version has a single operator login, so each authenticated operator can see all projects in that instance.

## Connect a LinkedIn Company Page

1. Obtain [LinkedIn Community Management API access](https://learn.microsoft.com/en-us/linkedin/marketing/community-management-app-review) for an app owned by your organization. LinkedIn vets apps for development access and separately reviews standard access for production use.
2. Register the exact OAuth redirect URL `<APP_ORIGIN>/oauth/linkedin/callback` in the developer app. Use a registered HTTPS origin for remote use.
3. Set `LINKEDIN_CLIENT_ID` and `LINKEDIN_CLIENT_SECRET` in the private server environment. The application requests `r_organization_social`, `w_organization_social` and `rw_organization_admin`. Update `LINKEDIN_API_VERSION` as LinkedIn retires older releases.
4. Add a project with its numeric LinkedIn Page ID, then select **Connect LinkedIn**. Complete the official LinkedIn consent flow with a Page administrator. The app checks that administrator access is active for that exact Page and shows the verified company name.
5. Save a draft, review the page and text, and then choose **Publish post**. Check **Activity** for its permalink and **Performance** for organic metrics.

If your app's approval is pending, leave the LinkedIn credentials unset and use the draft workflow. Reconnect when the access token expires. Disconnecting removes the local access token. Use LinkedIn's authorized-app controls to revoke the grant at LinkedIn.

An unconfirmed publish is held for review. **Check status** looks for exactly one matching recent post on the verified Page. If the app cannot match it, check the Page before submitting a replacement.

## Connect Google Analytics 4

1. Enable the [Google Analytics Data API](https://developers.google.com/analytics/devguides/reporting/data/v1/quickstart) in a Google Cloud project you control.
2. Configure the consent screen and create a [Web application OAuth client](https://developers.google.com/identity/protocols/oauth2/web-server). Register the exact **Authorized redirect URI** `<APP_ORIGIN>/oauth/google/callback`. For the default local instance, use `http://127.0.0.1:3000/oauth/google/callback`.
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the private server environment, then restart the app. If the OAuth app is in testing mode, add your Google account as a test user. Google may require consent verification for a broader rollout.
4. In Social Post Desk, select a project and open **Analytics**. Enter the numeric GA4 property ID shown in Google Analytics Admin under **Property details**, then choose **Connect Google Analytics**. Sign in with a Google account that can view that property. The grant requests only `analytics.readonly`.
5. Select a period and view or export the report. GA4 uses the property's reporting timezone and includes the selected number of days through yesterday. Recent values may still be processing. Counts suppressed or omitted by Google appear as unavailable.

The custom report builder offers 7-, 28- and 90-day presets or an exact range within the last 90 completed days in the property's timezone. Choose totals with active users, sessions, views and key events; channel, session source/medium or session campaign with sessions and key events; or page path with views. This deliberately limited catalog avoids unsupported combinations. Save, load, rename or delete up to 50 templates per project. A template stores its name, fields and date rule, not report data; custom dates may become too old and need editing when rerun. Preview fetches data on demand, at most 100 rows, and shows Google warnings, dates and timezone. The CSV is created locally from that preview, includes the same report rows and metadata, and prefixes potentially executable spreadsheet cells. An empty report produces a clearly marked metadata row. A dash or an empty CSV metric means unavailable, never an assumed zero. The builder makes two read-only Data API requests per preview: one obtains the property timezone and the other runs the selected report.

Each project has one Google Analytics connection. Disconnecting removes its saved grant from this instance. To revoke Google's grant as well, use your Google Account's third-party connections settings. That can affect other projects connected to the same OAuth app and Google account.

## Google Search Console

Enable the Google Search Console API in your Google Cloud project. Configure the same Google OAuth client credentials used for GA4 and register `<APP_ORIGIN>/oauth/google/search-console/callback` as a second redirect. Search Console asks for its own `webmasters.readonly` consent. In Website analytics, connect Google and select an authorized Domain or URL-prefix property. Disconnect removes its locally stored refresh token independently of GA4; use Google's account controls to revoke the authorization at Google.

The report shows finalized web search data for the displayed Pacific Time dates. Totals come from Google's aggregate response; daily, query and page tables may be incomplete and query/page rows are limited to 100. Empty or unavailable values are not interpreted as zero. CSV export uses the currently displayed report. The demo uses fictional properties and data.

## Project reports and scheduled work

In **Reports & calendar**, choose 7, 28 or 90 days. The CSV includes each source's account, dates, timezone, scope, and warnings. Search Console CTR is a fraction. LinkedIn company totals end at an exclusive UTC boundary. Lifetime post metrics have their own rows. A dash in the dashboard and a blank CSV cell indicate an unavailable value.

Recurring reports use the selected period and sources. Choose daily or Monday delivery at 09:00 in an IANA timezone such as `Europe/Paris`. Keep the server running to execute jobs. After downtime it processes one overdue report per schedule, then resumes the regular cadence. The project retains its latest 20 successful snapshots and CSVs in private SQLite storage. View the last attempt, download a snapshot, pause, resume or remove schedules in the same panel.

To schedule a LinkedIn post, save a draft, open **Review & publish**, verify the Page and complete text, then expand **Schedule for later**. Enter the local date and time with the correct UTC offset and timezone. The offset distinguishes the two occurrences of a repeated autumn hour. Cancel or reschedule a queued post from the publishing calendar. Cancel before editing its text. The worker allows 15 minutes after the due time to catch up. A later restart marks the post missed. Unconfirmed sends require reconciliation in **Activity**. Successful posts appear there with their permalink.

## Connect Google Ads

1. Enable Google Ads API in the Cloud project that owns your OAuth client. Test access works with test customers. Production reporting requires Explorer, Basic or Standard access. Google now assigns access to the Cloud project and ignores legacy developer tokens. [Google's access levels](https://developers.google.com/google-ads/api/docs/api-policy/access-levels) and [developer token migration](https://developers.google.com/google-ads/api/docs/api-policy/developer-token).
2. Authorize a Google account with read access to the target Ads customer and obtain its offline refresh token with the `https://www.googleapis.com/auth/adwords` scope. Use a dedicated read-only Ads user. [Google Ads OAuth setup](https://developers.google.com/google-ads/api/docs/oauth/overview).
3. Put `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET` and `GOOGLE_ADS_REFRESH_TOKEN` in the private server environment. If using a manager account, also set its ten-digit `GOOGLE_ADS_MANAGER_ID`. Restart the app.
4. Under **Reports & calendar → Google Ads campaigns**, enter the ten-digit client customer ID. The app verifies access before binding it to the project. Choose inclusive start and end dates to preview or download campaigns. Spend and average CPC use the customer's currency. CTR is a fraction, and conversions follow the customer's attribution settings and can be fractional. Disconnect removes the project binding. To revoke the shared server credential, revoke its Google authorization.

## Data handling

- The application has no tracking scripts or hosted dependencies.
- OAuth app secrets and platform tokens stay on the server. GA4 reports are visible to signed-in operators and exported on request.
- SQLite keeps project information, drafts and publishing activity private to the instance. LinkedIn access tokens and Google refresh tokens are encrypted with AES-256-GCM. Google access tokens and reports are cached briefly in process memory. Keep the database private because draft text, schedule snapshots and saved reports are readable on disk.
- LinkedIn receives the contents of a post only when you confirm publication. Public posts appear on LinkedIn. The repository contains application code and synthetic tests.

See [SECURITY.md](SECURITY.md) before deploying remotely.

## Tests

Run `npm test`. Tests use synthetic credentials, disposable databases and mocked LinkedIn and Google Analytics APIs. No test connects to a real Page or publishes a live post.

Provider references: [LinkedIn OAuth](https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow), [Posts API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api), and [Organization Share Statistics](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/share-statistics).

## Local read-only MCP reporting (optional)

A local MCP host can list its authorized project and read aggregate GA4 or LinkedIn metrics for 7, 28 or 90 days. GA4 uses the property's reporting timezone. LinkedIn uses a UTC interval. Null means a value is unavailable. Each grant covers one project and expires after 1, 7 or 30 days. The app stores the grant's SHA-256 digest and checks revocation before returning a report.

The bridge runs as a local child process and talks to an opt-in listener bound to `127.0.0.1`. Keep the listener on the same machine as the bridge and outside your reverse proxy. Any local process with the grant can read the permitted aggregates until expiry or revocation. The agent host may send tool results to its model provider. Choose a host and model service approved for the project's reporting data.

1. With Node.js 24 or newer, run `cd mcp && npm ci --omit=dev --ignore-scripts` to install the optional bridge dependencies.
2. Set `MCP_REPORT_PORT=3011` in the server's private `.env` and restart the app. Choose a free port distinct from the app's port. An empty value disables the listener.
3. Sign in, select the project and open **Project settings → Local reporting access**. Choose a lifetime and create a grant. Copy the secret while it is visible. Use the same panel to revoke it.
4. Save the secret in an owner-only file outside the checkout. For example, create an empty private file, set its permissions with `chmod 600 /absolute/private/path/report-grant`, then paste the secret into it with your editor. Give the MCP host the file path. Remove the file after revocation.

### OpenAI Agents SDK (local stdio)

In an application on the same machine, after installing `@openai/agents` in that application's own environment:

```js
import { Agent, MCPServerStdio } from "@openai/agents";

const reports = new MCPServerStdio({
  name: "Social Post Desk reports",
  clientSessionTimeoutSeconds: 45,
  command: "/absolute/path/to/node", // Node 24+
  args: ["/absolute/path/to/social-post-desk/mcp/server.js"],
  env: {
    SOCIAL_DESK_MCP_PORT: "3011",
    SOCIAL_DESK_MCP_TOKEN_FILE: "/absolute/private/path/report-grant",
  },
});
await reports.connect();
try {
  const agent = new Agent({ name: "Reporting assistant", mcpServers: [reports] });
  // Use the agent with your own run() call.
} finally {
  await reports.close();
}
```

### Claude Desktop and Claude Code

For Claude Desktop, add an entry to your local `claude_desktop_config.json`, substitute absolute paths, then fully restart Claude Desktop. Use the private grant file's path in the following configuration.

```json
{
  "mcpServers": {
    "social-post-desk": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/social-post-desk/mcp/server.js"],
      "env": {
        "SOCIAL_DESK_MCP_PORT": "3011",
        "SOCIAL_DESK_MCP_TOKEN_FILE": "/absolute/private/path/report-grant"
      }
    }
  }
}
```

For Claude Code, register the same command and environment in your user-scoped configuration. Use `/mcp` to verify the listed tools. [Claude Code MCP setup](https://code.claude.com/docs/en/mcp)

This setup supports local stdio hosts. Hosted OpenAI Responses and Anthropic Messages connectors require a separately deployed, reachable HTTP MCP server with TLS, OAuth resource-server authorization, user and project scopes, and audit controls. [OpenAI MCP transports](https://openai.github.io/openai-agents-js/guides/mcp/), [Anthropic Messages MCP connector](https://platform.claude.com/docs/en/agents-and-tools/mcp-connector)

For a fictional end-to-end demo, run `SOCIAL_DESK_DEMO_MCP_REPORT_PORT=3011 npm run demo`, create a grant for Example Studio, and connect a local host as above. The listener and all its data are synthetic. To run the isolated SDK interoperability tests, install development dependencies in `mcp` with `npm ci --ignore-scripts`, then run `npm test` there. Tests use mock providers and localhost only.
