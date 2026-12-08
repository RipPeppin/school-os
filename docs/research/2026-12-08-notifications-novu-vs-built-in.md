# school-os: notifications, Novu or a small built-in module

## Not verified

- Whether the Novu Inbox works well right to left. The docs don't mention RTL. The source reads the CSS `direction` in at least one place, and an old RTL issue is closed as done. It needs a hands-on test with Arabic.
- How much RAM a Novu stack really uses at 100 students. The figures below are Novu's own recommendations, not measurements.
- SMS prices per provider. Not checked.
- Licenses were read from LICENSE files, package.json and the GitHub API only, not checked dependency by dependency.

## Question and answer

**Question (2026-12-08, school-os issue #27):** should school-os send its notifications (in-app bell and inbox, email, Web Push, SMS for emergency alerts, per-person settings, daily summaries, several languages including Arabic) through a self-hosted Novu, or through a small module built into school-os?

**Answer:** build a small module into school-os. Novu would add MongoDB, Redis and four more containers to a one-server, Postgres-only install, and its own single-server guide asks for about 12 GB of RAM. The free self-hosted edition also lacks two things school-os needs: translated notification content and removing the Novu branding from the inbox. Everything school-os needs can be done with pieces it already plans to use (PostgreSQL, pg-boss) plus two small MIT/MPL libraries (Nodemailer, web-push). Revisit only if school-os ever runs as one hosted service for many schools.

**Sources:** https://docs.novu.co/community/self-hosting-novu/overview, https://docs.novu.co/community/self-hosted-and-novu-cloud, https://github.com/novuhq/novu/blob/next/docker/community/docker-compose.yml, https://github.com/novuhq/novu/blob/next/LICENSE-ENTERPRISE, https://github.com/timgit/pg-boss, https://github.com/web-push-libs/web-push, https://github.com/nodemailer/nodemailer

Follows on from `2026-12-08-school-os-messaging-and-notifications.md`, which left this choice open.

## Novu

### What it is

An open-source notification service: you send it an event ("homework posted, for these people"), and it runs a workflow that decides channels, waits, batches into a digest, and delivers by email, SMS, push, chat or its in-app Inbox ([self-hosted vs cloud matrix](https://docs.novu.co/community/self-hosted-and-novu-cloud)). It runs as its own set of services next to your app.

### Version and release pace

- Latest server release: **v3.21.0, 2026-11-24**. Before that v3.20.0 (2026-11-16), v3.19.0 (2026-08-07), v3.18.0 (2026-07-08), v3.17.0 (2026-06-01). Roughly one server release every one to two months in 2026 ([releases](https://github.com/novuhq/novu/releases)).
- Client packages ship more often: `@novu/react` 3.21.1 on 2026-12-02 ([releases](https://github.com/novuhq/novu/releases)).
- Very active: about 40,000 stars, code pushed today (GitHub API, 2026-12-08).

### License

- Everything is MIT **except** the `enterprise/packages` folder, which is under the "Novu Proprietary Software License": internal use only, no redistribution, no commercial hosting ([LICENSE-ENTERPRISE](https://github.com/novuhq/novu/blob/next/LICENSE-ENTERPRISE)).
- The enterprise folder holds: `agents`, `ai`, `api`, `audit-logs`, `auth`, `billing`, `shared-services`, `translation` ([enterprise/packages](https://github.com/novuhq/novu/tree/next/enterprise/packages)).
- The React Inbox package `@novu/react` is ISC; the API app is MIT ([packages/react/package.json](https://github.com/novuhq/novu/blob/next/packages/react/package.json), [apps/api/package.json](https://github.com/novuhq/novu/blob/next/apps/api/package.json)).
- MIT and ISC are compatible with school-os's AGPL-3.0, but school-os can't ship or depend on the enterprise parts.

### What the free self-hosted edition lacks

From Novu's own comparison table ([self-hosted vs cloud](https://docs.novu.co/community/self-hosted-and-novu-cloud)):

| Feature | Self-hosted | Matters for school-os? |
|---|---|---|
| Email, in-app, SMS, chat, push channels | yes | |
| Digest | yes | |
| Inbox, bell and preferences components | yes | |
| **Workflow and layout translations** | **no** | Yes. Parents need notices in Arabic and English (#25). |
| **Remove Novu branding** (Inbox and email) | **no** | Yes. A school's app would show another company's brand. |
| Snooze in the Inbox | no | Minor. |
| Email delivery and open tracking | no | Minor. |
| Dashboard team members | **1** | One admin login for the Novu dashboard. |
| MFA, SSO, RBAC on the dashboard | no | The dashboard holds provider keys; one shared password protects it. |
| More than 2 environments, environment variables | no | Minor. |

Self-hosting also has no social login ([self-hosting overview](https://docs.novu.co/community/self-hosting-novu/overview)).

### Self-host requirements

- **Containers:** `redis`, `mongodb` (mongo 8.0.17), `api`, `worker`, `ws`, `dashboard` ([docker-compose.yml](https://github.com/novuhq/novu/blob/next/docker/community/docker-compose.yml)). It also needs S3-compatible storage (`S3_*` settings in the [.env.example](https://github.com/novuhq/novu/blob/next/docker/community/.env.example)).
- **Single-server sizing, Novu's recommendation:** 4 vCPU and 8 GB RAM for the Novu services, plus 2 GB for MongoDB, plus 2 GB for Redis with append-only persistence, plus 10 GB S3 storage. About **12 GB RAM** in total. The recommended production layout is several VMs per service and two Redis clusters of 8 GB each ([self-hosting overview](https://docs.novu.co/community/self-hosting-novu/overview)).
- **Upgrades:** Novu does not run database migrations on deploy. Self-hosters run them by hand against MongoDB with a script from `apps/api`, using the matching Node and pnpm versions; "not all migrations are fully documented in the release notes" ([data migrations](https://docs.novu.co/community/self-hosting-novu/data-migrations)).
- **Fit with "one small server, Postgres only":** poor. It adds MongoDB and Redis, which school-os has chosen not to run, two more databases to back up, and a second admin login to secure. For a school of 100 students the Novu stack would likely need more RAM than school-os itself.

### Features school-os would use

- **Inbox (React):** `<Inbox />` with bell, notification list, and a preferences screen ([localization page](https://docs.novu.co/platform/inbox/advanced-features/localization.md)). It needs the Novu `ws` service for live updates.
- **Localization:** a `localization` prop replaces the Inbox's UI labels; missing keys fall back to `en-US`. It "doesn't translate the content of your notifications"; that needs Translations ([localization page](https://docs.novu.co/platform/inbox/advanced-features/localization.md)), which is cloud only (table above). RTL is not documented (see Not verified).
- **Preferences:** subscriber and workflow preferences, with a ready-made preferences component ([llms.txt index](https://docs.novu.co/llms.txt)).
- **Digests:** a digest step batches events in a time window ([digest step](https://docs.novu.co/platform/workflow/add-and-configure-steps/configure-action-steps/digest.md)).
- **Providers:** many SMS providers (Twilio, AWS SNS, Vonage, Plivo, Infobip and others) and email providers. **Push goes through FCM, APNS, Expo, OneSignal, Pusher Beams, Pushpad or a webhook**; there is no built-in standard Web Push (VAPID) sender ([push integrations](https://docs.novu.co/platform/integrations/push.md)). So iPhone web-app push would go through Firebase, a paid push service, or a webhook back into school-os.

## Alternatives

### A. Built-in module: pg-boss + Nodemailer + web-push (recommended)

| Piece | Version (2026-12-08) | License | Facts |
|---|---|---|---|
| [pg-boss](https://github.com/timgit/pg-boss) | 12.41.0 (2026-12-04) | MIT | Job queue inside PostgreSQL using `SKIP LOCKED`. Cron and RRULE schedules, delayed jobs, retries with backoff, dead-letter queues, optional dashboard. Needs Node 22.12+ or Bun and PostgreSQL 13+. Already in the school-os plan. |
| [Nodemailer](https://github.com/nodemailer/nodemailer) | 10.6.5 (2026-12-08) | MIT-0 | Sends email over SMTP to any provider, or the school's own mail server. |
| [web-push](https://github.com/web-push-libs/web-push) | 4.0.0 (2026-11-10) | MPL-2.0 | Sends standard Web Push with VAPID keys. No Firebase or paid service. iPhone supports it for Home Screen web apps since iOS 16.4 ([WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)). |
| [React Email](https://github.com/resend/react-email) (optional) | 6.11.19 (2026-12-04) | MIT | Email templates as React components. Plain HTML templates also work. |
| SMS | n/a | n/a | One provider's HTTP API (for example Twilio) called from a pg-boss job. No library needed. |

- **Extra services:** none. Runs in the school-os server and its existing PostgreSQL.
- **RAM:** no extra containers; only the app's own memory.
- **Upgrades:** ordinary Drizzle migrations shipped with school-os releases, same as every other table.
- **Inbox UI, RTL, translations:** built from school-os's own React components and translation files, so Arabic and RTL work the same way as the rest of the app (#25), and there is no outside branding.
- **Cost:** school-os writes and keeps the code. Estimate below.

### B. Novu (self-hosted community edition)

See above. Strong features, but wrong shape for a one-server, Postgres-only install, and missing translations and unbranded Inbox in the free edition.

### C. Apprise (as a delivery layer only)

- [Apprise](https://github.com/caronc/apprise): BSD-2-Clause, v2.4.0 (2026-12-06), about 18,000 stars. A Python library and optional API server that sends to many services (email, SMS gateways, Telegram, Slack and more) through one URL format.
- No inbox, preferences or digests; it only delivers. Adding it means a Python container next to a TypeScript app. Useful only if schools later want many odd channels (Telegram, WhatsApp gateways) without code changes.

Also looked at: [notifme-sdk](https://github.com/notifme/notifme-sdk), MIT, a Node library that sends email, SMS and push through many providers. Last release v1.16.25 on 2025-03-25, so it is slow and not worth a dependency over calling one provider directly.

## Minimum scope of the built-in module

What school-os must build for the pilot. Everything else waits.

1. **Tables:** `notification` (recipient, type, title, body, link, created, read at), `notification_preference` (person, type or category, channel, mode: now, daily summary, off), `push_subscription` (person, endpoint, keys, user agent), `delivery` (notification, channel, status, attempts, error).
2. **One function, `notify(recipients, type, data)`**, that writes `notification` rows and queues one pg-boss job per channel the person's preferences allow.
3. **Channel jobs:** email (Nodemailer), Web Push (web-push; delete the subscription when the push service answers 404 or 410), in-app (just the row). SMS only for emergency alerts (#23): one provider, sent to everyone regardless of preferences.
4. **Daily summary:** a pg-boss cron job per time zone that gathers unsent "daily summary" items per person and sends one email.
5. **Templates per type and per language,** chosen by the recipient's language, using the same translation files as the screens. Email HTML sets `dir="rtl"` and `lang` for Arabic.
6. **Screens:** a bell with unread count, an inbox list (mark read, mark all read), and a preferences screen. Live unread count by server-sent events, or polling at first.
7. **Safety:** quiet hours (beta in `features.md`), a per-recipient rate limit, and emergency alerts that bypass both.

Rough size: a few hundred lines of server code plus three screens, which agents can build and test with fake data. Snooze, open tracking, a workflow editor and multi-step workflows are left out.

## Open

- Pick the SMS provider for emergency alerts (#23), and whether schools bring their own account.
- Whether reply-by-email (beta in `features.md`) needs inbound mail handling, which this module does not cover.
- Test RTL in a real iPhone and Android push notification and in common mail apps once the module exists.
