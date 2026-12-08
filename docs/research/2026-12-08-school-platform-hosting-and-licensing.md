# School platform: self-hosting, managed hosting, operations and licence

Checked 2026-12-08. Part of the research for a new open-source LMS + SIS (see `01-tech/platform/project.md`). The licence and privacy parts are research, not legal advice; an attorney should confirm them before the project picks a licence or signs hosting contracts with other schools.

**Question:** How do well-loved self-hostable open-source apps ship, upgrade, back up, host many customers and fund themselves, and what should the school platform copy?

## Not verified

- **Moodle partner fees.** Moodle's partner page says partners are certified; it does not state the royalty share partners pay Moodle. I did not find a primary source for the figure.
- **Discourse multisite and Moodle Workplace pricing.** I read only that Discourse links a "Multisite Configuration" guide and that Moodle Workplace has multi-tenancy. I did not read the Discourse multisite guide (meta.discourse.org) or Workplace pricing.
- **Outline hardware and Docker steps.** Outline's hosting docs page rendered empty (JavaScript-only). Only its licence was read.
- **Mattermost editions page.** JavaScript-only; not read. The open-core split below comes from the licence file and the Cal.diy README, not from Mattermost's editions page.
- **Cal.com closed-source date.** Cal.com's own posts carry no visible date. Secondary news says 15 April 2026 (https://www.how2shout.com/news/cal-com-closed-source-cal-diy-open-source-ai-security.html); not confirmed on a primary page.
- **Cal.com hardware.** Cal.diy's install page says "pretty minimal hardware requirements" and gives no figure.
- **Plausible's CLA text.** Plausible says external contributors must sign a CLA; I did not read the CLA itself.
- **OpenTelemetry JS component status.** The status table on the page did not render in text; I did not confirm which signals (traces, metrics, logs) are "stable" today.
- **Kamal, Fly.io per-tenant cost.** Kamal's homepage was read; no per-school cost was measured.
- **No install was run.** All hardware figures are what the projects state, not measured.

## Answer (short)

1. **Packaging.** The easiest installs are one command that writes a Docker Compose stack and a `.env` (Discourse, Coolify, Supabase, Plausible CE, Immich), or a single binary (PocketBase). The easiest upgrades are a dedicated CLI that backs up, migrates and can roll back (Ghost-CLI `ghost update --rollback`, Zulip `upgrade-zulip` with a `last` deployment to fall back to). Kubernetes/Helm is offered as an extra by Immich, GlitchTip and Mattermost, never as the default.
2. **Agent-friendly ops** exist in pieces: Ghost-CLI has `install`, `doctor`, `backup`, `update`, `log`; Zulip has `manage.py backup`; Nextcloud has `occ`; Coolify has a CLI and REST API; Supabase and Discourse ship MCP servers. No app studied ships all of them plus AGENTS.md/llms.txt for operators. That gap is the platform's chance.
3. **Backups.** Best practice from the apps: built-in scheduled DB dumps with retention (Immich: daily at 2:00, keep 14), backup to S3-compatible storage (PocketBase, Zulip WAL streaming to S3), one-archive full restore (Nextcloud AIO, Zulip). Uploads stored in S3 are usually *not* in the app backup and must be covered separately.
4. **Multi-tenancy.** Two working models: one deployment with a tenant column (Zulip realms on subdomains, Moodle Workplace tenants, Plausible Cloud, Discourse multisite) or one instance per customer on shared infrastructure (Mattermost Cloud installations on shared Kubernetes clusters). For student data and per-school modules, one instance per school is the safer start.
5. **Licence.** AGPL-3.0 is the common choice for apps that fund themselves with hosting (Plausible, Immich, Nextcloud; Mattermost with exceptions). Plausible later added open-core features and a CLA; Cal.com went from AGPL to closed source in 2026 and left an MIT fork. Ghost (MIT) and Moodle (GPL-3.0) rely on trademark plus a paid hosted service or a partner network.

Full recommendation: [Proposed hosting model (analysis)](#proposed-hosting-model-analysis).

## Sources

Packaging and upgrades
- Plausible CE README: https://github.com/plausible/community-edition
- Cal.diy README (repo formerly calcom/cal.com): https://github.com/calcom/cal.diy
- Cal.diy install / Docker docs: https://cal.com/docs/self-hosting/installation , https://cal.com/docs/self-hosting/docker
- Immich requirements: https://docs.immich.app/install/requirements
- Immich upgrading: https://docs.immich.app/install/upgrading
- Mattermost hardware: https://docs.mattermost.com/deployment-guide/software-hardware-requirements.html
- Zulip requirements: https://zulip.readthedocs.io/en/latest/production/requirements.html
- Zulip upgrade and rollback: https://zulip.readthedocs.io/en/latest/production/upgrade.html
- Discourse install: https://github.com/discourse/discourse/blob/main/docs/INSTALL-cloud.md
- Ghost on Ubuntu: https://ghost.org/docs/install/ubuntu/
- Ghost-CLI: https://ghost.org/docs/ghost-cli/
- PocketBase going to production: https://pocketbase.io/docs/going-to-production/
- PocketBase README: https://github.com/pocketbase/pocketbase
- Supabase self-hosting with Docker: https://supabase.com/docs/guides/self-hosting/docker
- Coolify install: https://coolify.io/docs/get-started/installation
- Coolify README: https://github.com/coollabsio/coolify
- Nextcloud system requirements: https://docs.nextcloud.com/server/latest/admin_manual/installation/system_requirements.html
- Nextcloud AIO: https://github.com/nextcloud/all-in-one
- Moodle installing: https://docs.moodle.org/503/en/Installing_Moodle
- Moodle upgrading: https://docs.moodle.org/503/en/Upgrading
- Moodle CLI: https://docs.moodle.org/503/en/Administration_via_command_line
- Kamal: https://kamal-deploy.org/

Agents
- llms.txt proposal: https://llmstxt.org/
- AGENTS.md: https://agents.md/
- Supabase MCP server: https://supabase.com/docs/guides/getting-started/mcp
- Discourse MCP: https://github.com/discourse/discourse-mcp

Backups
- Immich backup and restore: https://docs.immich.app/administration/backup-and-restore
- Zulip backups, export and import: https://zulip.readthedocs.io/en/latest/production/export-and-import.html
- Nextcloud backup: https://docs.nextcloud.com/server/latest/admin_manual/maintenance/backup.html
- Nextcloud occ: https://docs.nextcloud.com/server/latest/admin_manual/occ_command.html
- Moodle site backup: https://docs.moodle.org/503/en/Site_backup
- Cloudflare R2 S3 API: https://developers.cloudflare.com/r2/api/s3/api/

Multi-tenancy and domains
- Zulip multiple organizations: https://zulip.readthedocs.io/en/latest/production/multiple-organizations.html
- Mattermost Cloud provisioner: https://github.com/mattermost/mattermost-cloud
- Moodle Workplace multi-tenancy: https://docs.moodle.org/503/en/Multi-tenancy
- PostgreSQL row security policies: https://www.postgresql.org/docs/current/ddl-rowsecurity.html
- Caddy automatic HTTPS / On-Demand TLS: https://caddyserver.com/docs/automatic-https
- Cloudflare for SaaS: https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/

SSO
- Better Auth SSO plugin (OIDC and SAML, per organization), via Context7 from https://github.com/better-auth/better-auth/blob/main/docs/content/docs/plugins/sso/reference.mdx and https://www.better-auth.com/docs/plugins/sso

Observability
- GlitchTip install: https://glitchtip.com/documentation/install
- Sentry self-hosted: https://develop.sentry.dev/self-hosted/
- Uptime Kuma: https://github.com/louislam/uptime-kuma
- OpenTelemetry JavaScript: https://opentelemetry.io/docs/languages/js/

Licence and business
- Plausible, MIT to AGPL (2020): https://plausible.io/blog/open-source-licenses
- Plausible Community Edition (open core, CLA, trademarks): https://plausible.io/blog/community-edition
- Plausible Cloud vs CE: https://plausible.io/self-hosted-web-analytics
- Cal.com closed source: https://cal.com/blog/cal-com-goes-closed-source-why
- Cal.diy technical changes (AGPL to MIT): https://cal.com/blog/cal-diy-open-source-to-closed-source
- Outline licence (BSL 1.1): https://github.com/outline/outline/blob/main/LICENSE
- Mattermost licence: https://github.com/mattermost/mattermost/blob/master/LICENSE.txt
- Mattermost CLA: https://mattermost.com/mattermost-contributor-agreement/
- Discourse README (GPL-2.0+, CLA): https://github.com/discourse/discourse
- Discourse pricing: https://www.discourse.org/pricing
- Ghost about (non-profit, funded by Ghost(Pro)): https://ghost.org/about/
- Ghost trademark policy: https://ghost.org/trademark/
- Moodle partners: https://moodle.com/partners/
- Moodle trademark policy: https://moodle.com/trademarks/
- Developer Certificate of Origin: https://developercertificate.org/
- GitLab DCO and CLA: https://about.gitlab.com/community/contribute/dco-cla/
- Repo licences from the GitHub API (`gh api repos/<owner>/<repo>`): Immich AGPL-3.0, Zulip Apache-2.0, Supabase Apache-2.0, Coolify Apache-2.0, Nextcloud AGPL-3.0, Moodle GPL-3.0, Ghost MIT, Plausible AGPL-3.0, PocketBase MIT, Uptime Kuma MIT, Better Auth MIT.

## 1. Packaging, hardware, upgrades

### How each app ships

| App | Default package | Stated minimum | Source |
|---|---|---|---|
| Plausible CE | Docker Compose (app + Postgres + ClickHouse) | 2 GB RAM recommended; CPU with SSE 4.2 or NEON | https://github.com/plausible/community-edition |
| Cal.diy (ex-Cal.com) | Docker image / Node + Postgres ≥13 | "pretty minimal", no figure | https://github.com/calcom/cal.diy , https://cal.com/docs/self-hosting/installation |
| Immich | Docker Compose (recommended); Kubernetes and experimental install script also offered | 6 GB RAM min (8 rec.), 2 cores min (4 rec.) | https://docs.immich.app/install/requirements |
| Mattermost | Several (incl. Helm, operator) | 1–1,000 users: 1 vCPU, 2 GB RAM | https://docs.mattermost.com/deployment-guide/software-hardware-requirements.html |
| Zulip | Installer on a dedicated Ubuntu/Debian VM (Docker also) | 2 GB RAM (4 GB + 2 CPU for 100+ users), 10 GB free | https://zulip.readthedocs.io/en/latest/production/requirements.html |
| Discourse | One `wget … install-discourse \| sudo bash` that installs Docker and builds a container | 1 GB RAM with swap (2 GB+ rec.), 1 core, 10 GB | https://github.com/discourse/discourse/blob/main/docs/INSTALL-cloud.md |
| Ghost | Ghost-CLI on Ubuntu + Nginx + MySQL 8 (Docker Compose method also) | 1 GB memory | https://ghost.org/docs/install/ubuntu/ |
| PocketBase | Single binary, `rsync` it up, optional systemd unit | none stated | https://pocketbase.io/docs/going-to-production/ |
| Supabase | Docker Compose via a `setup.sh` that writes `.env`, generates secrets, pulls images | 4 GB RAM min (8 rec.), 2 cores, 40 GB SSD | https://supabase.com/docs/guides/self-hosting/docker |
| Coolify | `curl -fsSL …/install.sh \| bash` | 2 CPU, 2 GB RAM, 10 GB disk | https://coolify.io/docs/get-started/installation |
| Nextcloud | PHP app; AIO Docker master container is the easy path | 128 MB/process min, 512 MB rec. | https://docs.nextcloud.com/server/latest/admin_manual/installation/system_requirements.html |
| Moodle | PHP app on LAMP/LEMP | 512 MB RAM min, 1 GB+ rec.; 5 GB disk realistic minimum | https://docs.moodle.org/503/en/Installing_Moodle |

What makes install easy, from these:
- **One command that asks a few questions and writes the config.** Discourse's installer installs Docker and git, then walks through admin email, hostname and SMTP (https://github.com/discourse/discourse/blob/main/docs/INSTALL-cloud.md). Supabase's `setup.sh` prompts for URLs, generates all secrets and records the version for later `update.sh` upgrades (https://supabase.com/docs/guides/self-hosting/docker).
- **A single binary is the lightest** (PocketBase), but PocketBase warns that backward compatibility is not guaranteed before v1.0 (https://github.com/pocketbase/pocketbase).
- **Many containers raise the floor.** Supabase's full stack needs 4 GB; Sentry self-hosted needs 4 cores and 16 GB RAM + 16 GB swap (https://develop.sentry.dev/self-hosted/). A school platform should keep its default stack to app + Postgres (+ optional Redis-like cache).

### Upgrades, migrations, rollback

- **Zulip:** `upgrade-zulip` runs apt upgrades, installs dependencies, shuts down, runs `puppet apply`, runs database migrations, then starts the new version. Each version is a full copy under `/home/zulip/deployments/` with `current`/`last` symlinks, so a minor-version rollback is `deployments/last/scripts/restart-server`; rolling back across major versions needs migrations undone first. It also has pre- and post-deploy hooks (https://zulip.readthedocs.io/en/latest/production/upgrade.html).
- **Ghost-CLI:** `ghost update` with automatic rollback on failure (`--no-auto-rollback` to disable) and manual `ghost update --rollback`; releases every 1–2 weeks; `ghost doctor` runs automatically on install, update, start and setup (https://ghost.org/docs/ghost-cli/).
- **Immich:** `docker compose pull && docker compose up -d`; semantic versioning with breaking changes limited to major versions; downgrading is not supported, even within a minor version (https://docs.immich.app/install/upgrading).
- **Discourse:** upgrade from the web UI at `/admin/upgrade`, or `./launcher rebuild app` (https://github.com/discourse/discourse/blob/main/docs/INSTALL-cloud.md).
- **Moodle:** enable maintenance mode, `git pull`, `php admin/cli/upgrade.php`, disable maintenance mode; back up the database first (https://docs.moodle.org/503/en/Administration_via_command_line).
- **Kamal** offers zero-downtime deploys and rolling restarts for any Docker app on any server (https://kamal-deploy.org/).
- **Zero-downtime migrations:** Zulip documents its rules for migrations that run on a live Zulip Cloud (always set a database default, add nullable then backfill then NOT NULL, care with indexes and constraints on large tables), in its schema-migration guide linked from the upgrade page (https://zulip.readthedocs.io/en/latest/production/upgrade.html, nav links to `subsystems/schema-migrations.html`; that page itself not read).

Lesson: rollback is only cheap when the old code still runs against the migrated schema. Use expand/contract migrations (add, backfill, switch, later remove), take a DB snapshot before every migration, and keep the previous image or release ready to restart.

## 2. Agent-driven setup and operation

What the apps already do well for an agent:
- **One CLI with verbs.** Ghost-CLI: `install` (runs `doctor`, downloads, runs `setup`), `setup`, `doctor`, `update`, `backup`, `ls`, `log`, `restart` (https://ghost.org/docs/ghost-cli/). Zulip: `manage.py backup` with `--output`, `--skip-db`, `--skip-uploads` (https://zulip.readthedocs.io/en/latest/production/export-and-import.html). Nextcloud: `occ` for maintenance mode and admin (https://docs.nextcloud.com/server/latest/admin_manual/occ_command.html). Moodle: `admin/cli/upgrade.php`, `maintenance.php` (https://docs.moodle.org/503/en/Administration_via_command_line). Coolify: REST API and CLI (https://github.com/coollabsio/coolify).
- **Config written by the installer, not by hand** (Supabase `setup.sh`, Discourse installer).
- **MCP servers.** Supabase's MCP server has a read-only mode, project scoping, feature groups, and confirmation prompts for destructive SQL; its docs say to connect to production only when the task needs it (https://supabase.com/docs/guides/getting-started/mcp). Discourse MCP is read-only by default and needs `--allow_writes` plus an admin API key for writes (https://github.com/discourse/discourse-mcp).
- **Docs for agents.** AGENTS.md is "a README for agents", used by over 60k open-source projects; nested files serve subprojects (https://agents.md/). llms.txt is a proposal for a Markdown index of a site's docs for LLMs (https://llmstxt.org/).

What none of them combine: a CLI where every command has `--json` output, non-interactive flags, stable exit codes, a `doctor` that prints fixes, plus an operator AGENTS.md shipped in the release. That combination is what lets an IT person say "set this up on my server" to an agent. (Analysis.)

## 3. Backups and restore

- **Immich:** automatic DB dumps, default daily at 2:00 AM keeping the last 14, set in the admin UI; restore from the web UI or CLI; DB dumps do not contain photos, which must be backed up from `UPLOAD_LOCATION`; recommends 3-2-1 (https://docs.immich.app/administration/backup-and-restore).
- **PocketBase:** built-in backup and restore (v0.16+) from the dashboard; local or S3-compatible storage, with a separate bucket recommended (https://pocketbase.io/docs/going-to-production/).
- **Zulip:** `manage.py backup` makes one tarball with database, settings, secrets and local uploads, enough to restore on another machine; S3 uploads are not included. Optional continuous WAL streaming to S3 for off-host DB backup. A separate data export moves one organization between servers but resets passwords and API keys (https://zulip.readthedocs.io/en/latest/production/export-and-import.html).
- **Nextcloud AIO:** BorgBackup managed from the UI: daily backups, integrity check and repair, remote borg repository, full restore on a new AIO instance from the archive plus password (https://github.com/nextcloud/all-in-one). Manual backups need config, data, theme folders and the DB, in maintenance mode (https://docs.nextcloud.com/server/latest/admin_manual/maintenance/backup.html).
- **Ghost:** `ghost backup` writes a zip with content as JSON, a members CSV, themes and media (https://ghost.org/docs/ghost-cli/). Open formats, easy to inspect.
- **Moodle:** back up three parts: database, `moodledata` and code (https://docs.moodle.org/503/en/Site_backup).
- **Off-site target:** Cloudflare R2 implements the S3 API (with some operations missing), so S3-compatible backup code works against it (https://developers.cloudflare.com/r2/api/s3/api/).

For a school: built-in scheduled encrypted backups to any S3-compatible bucket, uploads included, a `restore --verify` that restores into a scratch database and runs checks (a restore drill), and a per-school export of all records as CSV/JSON plus files (for leaving the service, and for records requests). See `05-research/2026-11-30-florida-student-privacy.md` for why deletion and data return matter in vendor contracts. (Analysis.)

## 4. Multi-tenancy for managed hosting

Models seen:
- **One deployment, tenant column.** Zulip hosts several organizations ("realms") on one server, each on its own subdomain; most Zulip servers host one (https://zulip.readthedocs.io/en/latest/production/multiple-organizations.html). Moodle Workplace tenants share one site; each tenant has its own users, roles, theme and courses, with site-wide features global (https://docs.moodle.org/503/en/Multi-tenancy). Plausible Cloud is one service; the features it uses to run that service (sites API, CRM) are kept out of CE (https://plausible.io/blog/community-edition). Discourse links a multisite guide from its install docs (https://github.com/discourse/discourse/blob/main/docs/INSTALL-cloud.md).
- **One instance per customer on shared infrastructure.** Mattermost Cloud's provisioner creates Kubernetes clusters, then "installations" per customer, e.g. `cloud installation create --dns … --size 100users --affinity multitenant` (https://github.com/mattermost/mattermost-cloud).
- **Database guard for the shared model.** PostgreSQL row-level security denies all rows when no policy exists, but superusers, `BYPASSRLS` roles and normally table owners bypass it unless `FORCE ROW LEVEL SECURITY` is set (https://www.postgresql.org/docs/current/ddl-rowsecurity.html). So the app must connect as a non-owner role for RLS to protect anything.

Trade-offs (analysis):

| | One deployment, tenant_id + RLS | One instance per school |
|---|---|---|
| Isolation / privacy | One bug or missed policy can leak across schools | Separate DB per school; a leak stays in one school |
| Per-school modules, version | Hard: everyone on one version, modules as feature flags | Easy: each school picks modules; staged upgrades |
| Cost per school | Lowest (shared RAM) | Higher: app + Postgres per school, roughly 0.5–1 GB RAM each (estimate, not measured) |
| Upgrades | One migration for all; big blast radius | Roll out school by school; more runs to watch |
| Export / leave | Must filter by tenant | Hand over the dump |
| Same code as self-host | Needs tenant code self-hosters don't use | Identical to self-host |

**Custom domains and TLS.** Caddy's On-Demand TLS gets a certificate during the first TLS handshake for a name it hasn't seen, for customer domains you don't control (https://caddyserver.com/docs/automatic-https); it must be gated by an "ask" check so strangers can't make it issue certificates (same page). Cloudflare for SaaS adds customer domains as custom hostnames on your zone and routes them to your origin (https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/). Default: `school.<platform-domain>` with a wildcard certificate; custom domain as an option.

## 5. Email, file storage and SSO as adapters

- **Email:** every app studied needs SMTP credentials at install (Zulip lists "credentials for sending email" as a requirement: https://zulip.readthedocs.io/en/latest/production/requirements.html; Discourse's installer asks for SMTP). Ship an SMTP adapter first (works with Google Workspace, Microsoft 365, any relay); note that some VPS hosts block SMTP ports (see `05-research/2026-12-07-zulip-vps-hosting.md`).
- **Files:** Zulip supports local or S3 uploads (https://zulip.readthedocs.io/en/latest/production/export-and-import.html); PocketBase stores backups locally or in S3 (https://pocketbase.io/docs/going-to-production/). One "local disk or S3-compatible" interface covers R2, Backblaze B2, MinIO, AWS.
- **SSO:** Better Auth (MIT, TypeScript) has an SSO plugin that registers OIDC and SAML providers per domain and per organization (https://www.better-auth.com/docs/plugins/sso). Google and Microsoft are OIDC providers, so one OIDC path covers both. Note the open-core pattern: Plausible keeps SSO for paid cloud plans (https://plausible.io/self-hosted-web-analytics); Cal.diy lists SSO/SAML among removed enterprise features (https://github.com/calcom/cal.diy). For schools, SSO should be in the free product.

## 6. Observability for a tiny team

- **Errors:** GlitchTip is Sentry-SDK compatible, needs Postgres 14+ and one service; 512 MB RAM recommended, 256 MB minimum all-in-one; Helm chart available (https://glitchtip.com/documentation/install). Sentry self-hosted needs 4 cores, 16 GB RAM + 16 GB swap (https://develop.sentry.dev/self-hosted/): too heavy for a school.
- **Uptime:** Uptime Kuma (MIT) checks HTTP, TCP, keyword, JSON, Docker containers at 20-second intervals, 90+ notification services, status pages mapped to domains (https://github.com/louislam/uptime-kuma).
- **Traces/metrics/logs:** OpenTelemetry has a JavaScript SDK for Node and browser covering traces, metrics and logs (https://opentelemetry.io/docs/languages/js/). Ship OTel off by default, with an OTLP endpoint setting.
- **In-app:** structured JSON logs to stdout, a `/healthz` (liveness) and `/readyz` (DB + migrations + storage reachable) endpoint, and `doctor`. (Analysis.)

## 7. Licence and hosting business

| Project | Licence | How managed hosting is funded / protected | Contributions |
|---|---|---|---|
| Plausible | AGPL-3.0 (from MIT in 2020) | Paid cloud; CE released twice a year; some business features and scale tools excluded from CE under a different licence; trademarks registered | CLA required for external contributors |
| Cal.com | Was AGPL-3.0 + commercial `ee`; in 2026 moved production code to a private repo, citing AI-driven security risk; public repo became Cal.diy under MIT, with no hosted version | Paid closed product | — |
| Mattermost | Source AGPL-3.0 with exceptions or commercial; compiled binaries MIT; admin tools/config Apache-2.0; trademark needs approval | Paid enterprise editions and cloud | CLA, which the CLA page says allows relicensing |
| Discourse | GPL-2.0 or later | Hosting plans ($100 and $500/month tiers; education and 50% non-profit discounts) | CLA |
| Ghost | MIT | Non-profit foundation funded entirely by Ghost(Pro) hosting; trademark rules ("Hosting for Ghost" allowed, "Ghost Hosting" not) | — |
| Moodle | GPL-3.0 | Moodle Certified Partners host and support; trademark policy bars using "Moodle" for services like hosting in a confusing way, "to protect the very business model" | — |
| Outline | BSL 1.1: no competing "Document Service"; becomes Apache-2.0 on 2030-11-15 | Paid cloud | — |
| Zulip, Supabase, Coolify | Apache-2.0 | Paid cloud (Coolify: "Nothing is locked behind a paywall") | — |
| Immich, Nextcloud | AGPL-3.0 | — (not researched here) | — |

Sources: Plausible https://plausible.io/blog/open-source-licenses , https://plausible.io/blog/community-edition ; Cal.com https://cal.com/blog/cal-com-goes-closed-source-why , https://cal.com/blog/cal-diy-open-source-to-closed-source ; Mattermost https://github.com/mattermost/mattermost/blob/master/LICENSE.txt , https://mattermost.com/mattermost-contributor-agreement/ ; Discourse https://github.com/discourse/discourse , https://www.discourse.org/pricing ; Ghost https://ghost.org/about/ , https://ghost.org/trademark/ ; Moodle https://moodle.com/trademarks/ , https://moodle.com/partners/ ; Outline https://github.com/outline/outline/blob/main/LICENSE ; Coolify https://github.com/coollabsio/coolify .

**CLA vs DCO.** The DCO is a per-commit certification ("Signed-off-by") that the contributor has the right to submit the work under the project's licence, and that the record is public (https://developercertificate.org/). A CLA grants the company extra rights; Mattermost says its CLA lets it relicense later (https://mattermost.com/mattermost-contributor-agreement/). GitLab uses DCO for open-source code and a CLA only for its `ee` directory (https://about.gitlab.com/community/contribute/dco-cla/). Since all code here is written by AI agents for the school, outside contributions are few at first; a DCO is enough and keeps trust. (Analysis.)

## Proposed hosting model (analysis)

**Packaging.** One Docker image (Node/TypeScript app, web and worker in one image, role chosen by a flag) plus a Compose file with Postgres. An install script writes `.env` with generated secrets, like Supabase's `setup.sh`. Caddy in the Compose file for TLS. No Kubernetes in the default path; a Helm chart only if someone asks.

**Default database.** PostgreSQL. Every comparable app with relational school data uses Postgres or MySQL; Postgres gives row-level security if a shared model is ever needed, and continuous WAL backup to S3 as Zulip does. SQLite (PocketBase-style) is tempting for one school but makes managed hosting and concurrent grading load harder.

**Single-instance vs multi-tenant.** Build single-school instances only: one app + one database per school, the same artefact self-hosters run. Managed hosting = many such instances on shared servers, provisioned by the admin CLI (Coolify or Kamal can run them; Mattermost Cloud is the precedent). Keep a `school_id` column out of the schema at first; revisit a shared deployment only if the managed service grows past what per-school instances can serve cheaply. Reasons: student-data isolation, per-school modules and versions, staged upgrades, trivial export, and one code path.

**Admin CLI (`school-os` working name), all with `--json` and non-interactive flags, stable exit codes:**
- `install` (checks host, writes config, starts stack, creates first admin)
- `doctor` (host, ports, DNS, TLS, SMTP, storage, DB, migrations; prints the fix for each failure)
- `status` / `health` (versions, queue depth, last backup, disk)
- `config get|set|validate` (one typed config file with a JSON Schema)
- `backup create|list|prune` and `backup schedule` (DB + files to local or S3-compatible, encrypted)
- `restore <backup>` and `restore --verify` (restore drill into a scratch DB)
- `upgrade [version]` (auto-backup, migrate, health-check, auto-rollback) and `rollback`
- `export school` (all data as CSV/JSON + files) and `import`
- `user create-admin|reset-password`, `module enable|disable|list`
- `logs`, `maintenance on|off`
- For managed hosting only: `tenant create|list|upgrade|suspend|destroy` wrapping per-school instances.
Ship an operator `AGENTS.md` and `llms.txt` in each release, and an MCP server that is read-only by default with writes behind a flag (the Supabase and Discourse pattern).

**Licence recommendation.** AGPL-3.0 for the platform, DCO for contributions, and a registered trademark with a Ghost-style policy for the name. AGPL keeps every hosted fork open, including competitors' managed services, while schools self-host for free; it is the licence Plausible, Immich and Nextcloud chose for user-facing apps. Avoid open core: SSO, backups and export must be free for schools, and Cal.com's and Plausible's later moves show open core drifts toward closed. Fund the managed service by hosting and support, as Ghost and Moodle partners do, protected by the trademark, not by withheld features. Libraries split out for reuse (SDKs, module API) can be MIT so others can build modules freely. This is research, not legal advice; an attorney should confirm the licence choice.
