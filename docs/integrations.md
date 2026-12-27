# Optional integrations

Local search, timers, the calendar, journal and the unified bar can run without accounts. Never paste browser cookies, other apps' tokens, personal session files or database administrator credentials. Use keys issued for these integrations with the least available access. Read the provider's pricing and quota terms before enabling a service.

## Gmail on Windows

Expand the floating dock, open the envelope, select **Sign in with Google** and approve access in your browser. Use **Add account** for another inbox. A managed Workspace account may need administrator approval. You can use the rest of Crest without signing in.

If you cannot find the sign-in tab, click **Open in Chrome** at the top of the Gmail panel. This option appears when Crest detects a standard Chrome installation on Windows. It starts a new sign-in in a separate Chrome window and leaves your default browser unchanged. Use the newest window and close any older sign-in tabs. **Cancel** stops the pending attempt immediately so you can use **Add account** again. Existing inboxes stay connected. If Google blocks an account, check the reason on Google's page. Changing browsers cannot override a school or workplace restriction.

### One-time setup for the publisher

1. Select a Google Cloud project owned by Crest’s publisher and [enable the Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com).
2. In [Google Auth Platform](https://console.cloud.google.com/auth/branding), enter the app name and contact details. Under [Audience](https://console.cloud.google.com/auth/audience), choose **External** for personal accounts. In Testing, add every address you’ll try as a test user.
3. In [Data Access](https://console.cloud.google.com/auth/scopes), declare `https://www.googleapis.com/auth/gmail.metadata` for inbox previews, `https://www.googleapis.com/auth/gmail.readonly` for the optional reader and `https://www.googleapis.com/auth/gmail.modify` for optional auto-read. In [Clients](https://console.cloud.google.com/auth/clients), create an OAuth client of type **Desktop app**. Download its JSON and keep it outside the repository. [Google desktop setup](https://developers.google.com/workspace/gmail/api/quickstart/python)
4. To try it on this PC first, choose **Gmail → Publisher setup** in an unconfigured build and pick the file. For distribution, pass its full path on every release build from a Windows build shell. The executable, installer and portable ZIP then share the same Google client.

```powershell
.\scripts\build-windows.ps1 -GoogleDesktopJson 'C:\private\crest-desktop.json'
.\scripts\verify-windows.ps1
```

The build accepts the equivalent `CREST_GOOGLE_DESKTOP_JSON` environment variable. It validates the `installed` section and embeds only its client ID and desktop client secret. Desktop clients are public. Anyone with the executable can extract these values. Never supply web app credentials, a service account or personal tokens. Keep the JSON out of source control and use a dedicated desktop registration. An earlier local import takes priority so existing accounts keep using the same client. [Google native apps](https://developers.google.com/identity/protocols/oauth2/native-app)

Google requires separate permission for each inbox. The publisher's [Audience settings](https://support.google.com/cloud/answer/15549945?hl=en) determine who can sign in.

- **External · Testing** requires each address on the test list. Adding an address lets that account request access. The account owner still approves Gmail access in Crest. For Gmail, this permission expires after seven days.
- **External · In production** lets any Google account attempt sign-in without a tester list. New grants have no seven-day testing expiry. Existing connections may need **Manage accounts → Reconnect** once. No rebuild is needed to change the audience.

To switch an existing project to production, first save the public homepage, privacy policy URL and matching authorized domain under **Branding**. Then select **Audience → Publish app**. The [homepage and privacy policy source](gmail-site/) for this Windows fork deploys separately from the desktop build. Update the hosted pages if Gmail data use changes.

Google classifies all three Gmail permissions as [restricted](https://developers.google.com/workspace/gmail/api/auth/scopes). Google's [personal-use exception](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification) may apply for your own accounts or a few people you know. Google can still show a warning, cap the number of accounts or restrict access. Before public distribution, complete the required verification, including the consent screen, privacy policy and scope justification.

### Using the inbox

The envelope shows unread **messages in Inbox** across connected accounts. Counts above 999 display as **999+** in the closed dock. Open the dock to see the total, switch accounts or view up to 12 unread messages per account. The initial import sets a baseline. A blue dot flags newly detected mail while Crest is running. Select **New** to filter, or the check mark to clear the indicators in Crest.

Select an inbox and choose **Recent** for its 12 newest messages, including read mail. It opens automatically if that inbox has no unread mail. **Unread** and **All inboxes** continue to show unread messages only. Recent uses the existing preview permission and leaves the unread count unchanged. Reconnecting is unnecessary for this change.

Select a message to read it in the dock. On the first use for each inbox, choose **Enable reading** and review Google's read-only permission for that same account. You can decline and keep using previews. The permission covers the mailbox. Crest requests the selected message only when you open it, displays plain text and leaves the message unread. The reader skips attachments and remote images. Some formatted, image-only or very large messages may show partial or no text.

Choose **Enable auto-read** in a message or under **Manage accounts** to mark messages as read when their text appears in the dock. Approve the same inbox in Google. You can go straight from previews to auto-read. Google’s `gmail.modify` permission covers reading, composing, sending and changing mail. Crest only [removes the unread label](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/modify) from the individual message shown. It does not modify other messages in the conversation. The badge updates after Gmail confirms the change. A failed download leaves mail unread. If a label update fails, the reader offers **Retry** or **Reconnect**.

Select **Auto-read on** under **Manage accounts** to stop future updates for that inbox. This setting is stored with the connection in Windows Credential Manager. Turning it off keeps the Google permission. To remove it, revoke access at Google and reconnect with previews or reading only.

The reader keeps web links clickable. Formatted links show the sender’s label alongside the destination host. Hover for the full address. Long URLs may be shortened on screen. Clicking a link opens it in your default browser. Only HTTP and HTTPS addresses without embedded credentials can open. Images, attachments and scripts stay inactive.

Use **Inbox** or **Escape** to go back. **Open in Gmail** opens the selected conversation in your browser, where Gmail's read settings apply. The separate **Open Gmail** button on the inbox opens Gmail without selecting an email.

An amber dot means an account may be stale. Check the panel for errors. Refresh manually or wait for the automatic check every 90 seconds. The scheduler pauses offline, while the screen sleeps, in a remote Windows session and when locked. Disable the Gmail **tool** to stop checks. Turning off only the closed-row item hides the badge. The Windows taskbar widget is optional and opens the same dock.

Crest uses the system browser, PKCE and a temporary local callback. It checks the [profile history ID](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users/getProfile) before refreshing the [Inbox label count](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.labels), [matching IDs](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list) and [message metadata](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/get). Mail headers and displayed text stay in memory and are excluded from backups. **Manage accounts** lets you disconnect individual accounts. After the last disconnect, **Remove local client** clears a manually imported client. Use [Google connections](https://myaccount.google.com/connections) to revoke Google-side consent. Keep your downloaded JSON private. Outlook and Google Calendar connections are separate.

## Microsoft To Do on Windows

Crest can sync selected lists from one personal Microsoft account. Your existing projects stay local, even if a project and a Microsoft list share a name. Outlook Calendar uses a separate connection.

1. From the repository root, run `.\scripts\setup-todo.ps1` once for your Windows user. It downloads Microsoft.Graph.Authentication 2.42.0 from PowerShell Gallery, checks the package hash and Microsoft signatures and installs it in the fork's LocalAppData folder. Repeat this step if you move a portable copy to a new PC.
2. Open **To-dos → Microsoft To Do → Sign in with Microsoft**. Choose your personal account and grant Microsoft Graph Command Line Tools permission to read and write tasks (`Tasks.ReadWrite`). The Microsoft Graph PowerShell SDK manages sign-in for the current Windows user.
3. The panel starts with the default Tasks list. Turn on the lists you want. Pick a project marked with a cloud to create a synced task. Create and rename lists in Microsoft To Do, then refresh the panel to see new lists and select them.

For a first connection with an existing Graph sign-in, quit Crest and launch `crest.exe --setup-todo` to import all currently available lists. The setup result in `todo-result.txt` in the profile contains the process ID, success flag and counts. Running this again with an existing connection retains your selection.

Crest sends changes shortly after you edit a task. It checks for remote changes every five minutes while running, when you reopen a stale view and when you click refresh. Offline edits stay in the profile until sync resumes. Sync covers task titles, completion, stars, due dates and reminders. Colors stay local. Manage notes, attachments, recurrence and checklist items in Microsoft To Do. Import skips alerts for reminders that have already passed.

**Deleting a synced task deletes it in Microsoft To Do.** Turning a list off removes its synced copy in Crest after pending edits have synced. Disconnecting instead keeps local copies of all linked projects and stops sync. The SDK stays signed in. To clear the Graph PowerShell session separately, use `Disconnect-MgGraph` in a session with the module loaded. This can affect other tools using that session.

If both sides change the same field before sync, check **Recovered tasks** for the local copy. If a new task was sent but Microsoft did not confirm it, refresh and check the Microsoft list before retrying creation. Backups keep task content and omit the connection and queued remote actions.

See [Microsoft Graph PowerShell sign-in](https://learn.microsoft.com/en-us/powershell/microsoftgraph/authentication-commands?view=graph-powershell-1.0), [Microsoft To Do API](https://learn.microsoft.com/en-us/graph/api/resources/todo-overview?view=graph-rest-1.0) and [incremental task updates](https://learn.microsoft.com/en-us/graph/api/todotask-delta?view=graph-rest-1.0).

## Calendars

Keep ICS and CalDAV in Calendar settings for read-only subscriptions. New events default to **Local to this device**. Existing local events stay local when an account is added.

**Google Calendar** uses an OAuth desktop client you create in your own project. Enable the Calendar API, configure the consent screen and allow a test user. Enter the desktop client ID in Crest. If Google requires the installed client's desktop secret, enter that local value too. Do not put a web application secret here or in a build. Crest requests calendar list read access and event read access. Enabling write access before connecting changes the event permission to calendar events read/write. The flow uses a random loopback port and PKCE. [Google desktop OAuth](https://developers.google.com/identity/protocols/oauth2/native-app), [calendar list](https://developers.google.com/workspace/calendar/api/v3/reference/calendarList/list) and [event creation](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert).

**Outlook** uses a Microsoft identity public desktop client. Register a mobile/desktop application that permits the HTTP loopback redirect on 127.0.0.1 and a dynamic port. Check the tenant and personal-account audience against the common endpoint. Grant delegated offline access plus Calendars.Read or, only when writing is enabled, Calendars.ReadWrite. No Microsoft client secret is used. [Microsoft authorization code flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow), [calendar list](https://learn.microsoft.com/en-us/graph/api/user-list-calendars?view=graph-rest-1.0) and [event creation](https://learn.microsoft.com/en-us/graph/api/calendar-post-events?view=graph-rest-1.0).

1. Choose read-only access first. Click **Connect** and finish in the system browser. A short-lived listener accepts a code on the local machine. It checks the random state. Tokens stay in Rust and Windows Credential Manager. No login is embedded in the app.
2. Pick one calendar for each connected account. A read-only choice appears in the agenda. A writable choice also appears in the new event form. Disconnect and reconnect to change permission. The picker currently reads the first 250 Google calendars or 100 Outlook calendars. The agenda pages through a bounded window of about two months back and three months ahead.
3. Verify the destination, time zone and duration. The remote action creates one appointment. Remote edits and deletes remain in the provider's own calendar. The local editor covers local CRUD. For a pending save, open Calendar settings. Check the remote calendar before retrying, particularly after a long outage. Retries reuse a Google event ID or a Graph transaction ID. Server retention and ambiguous timeouts can still require reconciliation. A pending draft is not a synced event.
4. **Disconnect** removes this app's stored refresh grant and agenda snapshot. It does not delete remote events. Remove access at the provider to revoke consent. Pending drafts remain available to inspect or delete. An old draft cannot be resent using a different connection. Notes, agenda snapshots and pending drafts are saved in the WebView profile as ordinary app data. Keep backups private.

Use a test calendar to validate sign-in, token refresh, permission denial, calendar selection, daylight saving and all-day writes. An organization's admin policy, a disabled API or an unapproved client can block login. The implementation was checked with fixtures only.

## Widgets

Open Taskbar → Widgets. Pick a source. For a new report, save the key using that entry's password field, pin the button and open it on the main bar. **Refresh** sends an explicit request to the provider. Reports hold results in memory with a timestamp. The same provider and parameters share in-flight requests in the bar. Failed refreshes can leave the last dated result visible. A rate limit pauses the new reports for two minutes. No background report polling is needed. Disconnect deletes the associated key. GitHub and Stripe share the keys used by their pre-existing Crest tools, so removing a shared key also disables those tools. Leave dashboard-only entries unconnected.

|Report|Setup and interpretation|
|---|---|
|[Stripe](https://docs.stripe.com/api/balance_transactions/object)|Use a restricted key with balance transaction read access. Payments and charges are combined with signed refunds and failed refund reversals by posting date. This is a cash activity summary. Existing Crest revenue and subscription views remain available separately.|
|[Polar](https://polar.sh/docs/api-reference/orders/list)|Use an organization token with orders:read. Paid orders are grouped by creation date, subtracting the refund and refunded tax fields. Check a partial tax refund against a test order before relying on it.|
|[Lemon Squeezy](https://docs.lemonsqueezy.com/api/orders/the-order-object)|Use an API key authorized to read orders. Order currency cents less refunded cents, grouped by original order date. Test-mode rows are excluded.|
|[Paddle](https://developer.paddle.com/api-reference/transactions/list-transactions/)|Use a production key with transaction read permission. Completed transactions use the adjusted grand total by creation date.|
|[Dodo Payments](https://docs.dodopayments.com/api-reference/payments/get-payments)|Use a live key with payments and [refund](https://docs.dodopayments.com/api-reference/refunds/get-refunds) read access. Successful payments and refunds use their separate creation dates.|
|[GitHub inbox](https://docs.github.com/en/rest/activity/notifications)|Use an explicitly issued token with notification read access. Shows the unread count capped at 100+. No marking as read.|
|[Linear](https://linear.app/developers/graphql)|Use a restricted personal API key with read-only access. Counts assigned issues outside completed and cancelled states, capped at 50+.|
|[Plausible](https://plausible.io/docs/stats-api)|Use a Stats API key and the exact site ID. Availability depends on plan. The requested metric is visitors today.|
|[Air quality](https://open-meteo.com/en/docs/air-quality-api)|Set a weather location first. Refresh sends its coordinates to Open-Meteo for current US AQI. Air-quality data from CAMS via Open-Meteo.|
|Custom API and API health|Open the pinned button and enter a public HTTPS URL without secrets, credentials, query parameters or fragments. Use a field such as `items.0.value` for JSON. API health reports the status of a successful GET. The URL and selector are kept locally after success. Remove them from the panel. No bearer keys, cookies, redirects, scripts or third-party proxy. The transport checks public addresses, pins DNS, limits time and response size, and exposes only a short scalar.|
|Existing usage and markets|Use the original Connections and Usage pages for explicitly issued keys and account setup. Claude and Cursor login discovery is disabled. Codex limits use local session rate-limit records when available. The optional agy command uses its own supported usage output. Never supply a browser session key.|

The report range selector uses UTC calendar days. A separate row is shown for each currency. The new Total revenue panel chooses a single source to avoid counting resold transactions twice. Amounts are handled as integer minor units, with explicit [Stripe currency exceptions](https://docs.stripe.com/currencies). Pages are bounded. A pagination limit or missing amount must be reconciled with the dashboard. Empty results are unknown. These views are unverified estimates, unsuitable for accounting or tax filing. They do not attempt fee, payout, dispute or cross-provider reconciliation.

Dashboard-only entries are shortcuts to their provider. They read no cookies and show no invented statistics. Some providers offer APIs that still need a scoped adapter, review or plan-specific validation. See [the matrix](parity.md) before enabling a widget.

## Additional read-only reports

These are optional manual refreshes. The names below describe the metrics Crest chose where a public example did not define a metric. Each key must be dedicated to this integration. Do not use a token copied from another app. A platform developer account, app review or a paid allowance may be needed. Disconnect a key locally and revoke it at the provider if it should no longer work. There is no automatic renewal for these manually supplied keys.

|Widget|Account setup and scope|What appears|
|---|---|---|
|[Shopify](https://shopify.dev/docs/api/admin-graphql/2026-10/objects/Order)|Enter the shop's permanent `store.myshopify.com` domain and a store-specific Admin GraphQL token with `read_orders`. The credential is bound to the shop. [Query and paging](https://shopify.dev/docs/api/admin-graphql/2026-10/queries/orders).|Net payment after refunds in shop currency by original order date, excluding test orders. Excess decimal precision returns an error. The token may expire.|
|[Supabase](https://supabase.com/docs/reference/api/v1-list-all-projects)|Create a fine-grained Management API token with only `projects_read`. Avoid service-role keys, unrestricted tokens and DB credentials.|Number of accessible projects. Project names and database details are discarded.|
|[Dub](https://dub.co/docs/api-reference/analytics/retrieve)|Read-only analytics key for a workspace with Analytics API access. Check the [plan requirement](https://dub.co/docs/concepts/analytics/referrers).|Click count for the last 24 hours.|
|[DataFast](https://datafa.st/docs/api/website/analytics/realtime)|Use an account token beginning with `dft_`, limited to the single website with `analytics:read`. Enter its Website ID separately.|Visitors active within ten minutes.|
|[YouTube](https://developers.google.com/youtube/data/reference/rest/v3/channels/list)|Enable YouTube Data API v3 and supply a restricted API key plus the channel handle. Keep a quota on the project.|Public [rounded subscriber count](https://developers.google.com/youtube/data/reference/rest/v3/channels). A hidden count is unavailable.|
|[X](https://docs.x.com/x-api/users/get-user-by-username)|Use a read-only project bearer token permitted to look up public users, and the username. API calls can cost credits.|Public followers.|
|[Instagram](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/get-started)|Use an Instagram professional account with an approved integration and a user token for Instagram Login with basic profile access. Check token expiry.|Followers of the connected professional account.|
|[TikTok](https://developers.tiktok.com/docs/en/tiktok-api-v2-get-user-info)|Use the developer platform to authorize a user access token with `user.info.stats`. Reauthorize when it expires.|Followers of that user.|
|Headlines|Use the panel to set a public, direct, UTF-8 [RSS](https://www.rssboard.org/rss-specification) or [Atom](https://www.rfc-editor.org/rfc/rfc4287/) HTTPS URL. The same restrictions as Custom API apply.|Up to eight distinct titles in feed order. Plain text only. XML document types and embedded HTML elements are rejected or skipped. No linked pages are fetched.|

Codex, DeepSeek, Gemini and GLM have separate expanded views backed by Crest's **AI usage** settings. Turn on just the sources you want there. These views reuse the shared fetcher and show a last update time where available. Pinning one does not automatically grant access. Local AI limits and token estimates may differ from a provider's bill.

The new network adapters were exercised with fixtures and structural checks only. No paid API, token, authorized account or social profile was used. A failed request can reflect access restrictions, a plan limit, a provider schema change or a missing permission. Inspect the official dashboard before relying on a figure.
