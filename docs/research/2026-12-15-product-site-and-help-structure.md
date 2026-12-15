# How should the product website and the help site be structured, addressed and stored?

Question: school-os needs a public product website (landing page, information pages, later a live demo on fake data) for school boards and principals, built with Astro and hosted on Cloudflare ([#441](https://github.com/Today20092/school-os/issues/441)). The Starlight help site already exists in `apps/help` ([#29](https://github.com/Today20092/school-os/issues/29)), in English and Arabic, and is planned to be versioned per release. The name is not final ([#13](https://github.com/Today20092/school-os/issues/13)), so there is no domain yet. (1) One Astro project for site and help, or two? (2) If two, help on a subdomain or a subpath, and how does Cloudflare serve it? (3) Website code in this monorepo or in its own repository?

Local constraints read for this note: `AGENTS.md`, [ADR 0001](../adr/0001-frontend-stack.md), [ADR 0009](../adr/0009-repo-layout-and-tooling.md), `apps/help/astro.config.mjs`, issues #29, #441 and #13. #441 already records that the owner wants the site "built with Astro, in its own folder in this repo (2026-12-15)".

Not verified:

- **Moodle.** `moodle.org` and `docs.moodle.org` returned HTTP 403 to every automated fetch, so the framework of both and whether `docs.moodle.org` is still MediaWiki are unchecked. The layout (separate subdomain, separate from the `moodle/moodle` app repo) is from the host names alone. Developer docs at `moodledev.io` are Docusaurus from `moodle/devdocs` (verified).
- **Closed-source marketing sites.** No public repository was found for the marketing sites of Cal.com, Twenty's docs host, Mattermost, Ghost, Penpot, Documenso or Canvas (Instructure). "Separate repo" in the table means "not in the app's public repo"; it may be private.
- **docs.getoutline.com** answers with `Server: Heroku` and no generator tag; it is probably Outline itself serving public pages, but this was not confirmed.
- **starlight-versions with Starlight nested under a content subfolder** (option A in §1) was not tested. The plugin's own docs describe only a top-level version folder; the claim that versions and locales would land in front of `/help/` is an inference from Starlight's folder-to-URL rule, not a test.
- **starlight-versions with Arabic and Astro `base` together** was not tested. Each is supported and fixed separately (see §2), not proven in combination on our pages.
- **The Workers subpath setup in §3** (`assets.base_path` on a route next to a Custom Domain) is assembled from Cloudflare's docs; it was not deployed.

## Answer

1. **Two Astro projects: keep `apps/help` (Starlight) as it is, add `apps/site` (plain Astro) for the marketing pages.** The app already imports the help pages by file path (`apps/web/src/components/help-button.tsx` globs `apps/help/src/content/docs/**/*.md`, and each manifest's `helpSlug` is a path under that folder), so moving help into a combined project would rename every slug. Starlight can only sit at a subpath inside a shared project by nesting all content in a `help/` folder, which puts locale and version prefixes in front of it (`/ar/help/…`, `/1.0/help/…`). Help is versioned per release and should ship inside every self-hosted server; the marketing pages are not and should not. Zulip, the closest precedent, does exactly this: a separate Starlight project with `base: "help"` next to its product pages, in the app's repo.
2. **Serve the help at a subpath, `example.org/help/`, with Arabic at `/help/ar/`.** Google says the choice does not matter for ranking ("do whatever makes sense for your business"); the deciding reasons are product ones: one address on the QR code and in board papers, and the same `/help/` path on a school's own server. On Cloudflare, Pages cannot do this on the free plan (Pages has no non-root routes, and the Origin Rule that maps a path to a Pages project needs Enterprise), so **use Workers Static Assets, Cloudflare's recommended host for new static sites**: one Worker for `apps/site` on the Custom Domain `example.org`, one for `apps/help` on the route `example.org/help/*` with `assets.base_path = "/help"` and Astro `base: "/help"`. If the owner wants to stay on Pages, the fallback is a subdomain, `help.example.org`, which needs no routing at all.
3. **Keep the website in this monorepo as `apps/site`.** That is what the owner already chose in #441. Among comparable products, docs usually live in the app's repo (9 of 15), but the marketing site usually does not: only Supabase, Twenty and Zulip keep it there, all three developer-run like school-os. The others build the marketing site in a separate repo or a hosted tool (Framer, Hugo, Jekyll), which pays off when non-developers own the site; nothing in #441 suggests that. Use build watch paths so a change in `apps/web` does not rebuild the site, and keep the site out of `packages/fake-data` (#305).

## 1. What comparable products do

Checked on 2026-12-15 with `gh api` on each repository and a fetch of each live page (framework from the page's `generator` tag or build-asset paths).

| Product | Marketing site | Docs / help | Layout | Docs in the app's repo? | Marketing site in the app's repo? |
|---|---|---|---|---|---|
| Plausible | plausible.io (Jekyll, `plausible/website`) | plausible.io/docs (Docusaurus, `plausible/docs`, `baseUrl: '/docs/'`) | **Subpath** | No (`plausible/docs`) | No (`plausible/website`) |
| Cal.com | cal.com (Next.js) | cal.com/docs → API reference (Mintlify) | **Subpath** | Yes (`apps/docs`, `docs/api-reference`) | No public repo found |
| Twenty | twenty.com (Next.js, `packages/twenty-website`, deployed with `wrangler.jsonc`/OpenNext) | docs.twenty.com (Mintlify, `packages/twenty-docs`; twenty.com/developers redirects there) | **Subdomain** | Yes | **Yes** |
| Documenso | documenso.com (Framer) | docs.documenso.com (Next.js, `apps/docs`) | **Subdomain** | Yes | No (Framer) |
| Supabase | supabase.com (Next.js, `apps/www`) | supabase.com/docs (Next.js, `apps/docs`, `basePath: '/docs'`, stitched in by `zoneRewrites('/docs', …)` in `apps/www/lib/rewrites.js`) | **Subpath, two deploys** | Yes | **Yes** |
| Astro | astro.build (Astro, `withastro/astro.build`, has `cloudflare.config.ts`) | docs.astro.build (Starlight, `withastro/docs`) | **Subdomain** | No | No |
| Starlight | — | starlight.astro.build (Starlight, `docs/` in `withastro/starlight`) | Subdomain of astro.build | Yes | n/a |
| Canvas LMS | instructure.com/canvas (proprietary) | community.instructure.com guides (proprietary) | Separate domains | No | No |
| Moodle | moodle.org / moodle.com | docs.moodle.org (unverified), moodledev.io (Docusaurus, `moodle/devdocs`) | **Subdomain / other domain** | No | No |
| Mattermost | mattermost.com (Astro 5) | docs.mattermost.com (Docusaurus, `docs/site` in `mattermost/mattermost`; old `mattermost/docs` repo archived) | **Subdomain** | Yes (moved in) | No public repo found |
| Zulip | zulip.com (Django templates in `templates/corporate`, same app) | zulip.com/help/ (Starlight, `starlight_help/` with `base: "help"`; nginx serves `starlight_help/dist` at `/help` on every server) | **Subpath, separate Astro project** | **Yes** | **Yes** |
| Ghost | ghost.org (Hugo) | docs.ghost.org (Mintlify, `TryGhost/docs`); ghost.org/docs/ redirects there | **Subdomain** | No | No public repo found |
| Outline | getoutline.com (Next.js, `outline/website`) | docs.getoutline.com (probably Outline itself, unverified) | **Subdomain** | No | No |
| Penpot | penpot.app (Next.js) | help.penpot.app (Eleventy, `docs/` in `penpot/penpot`; old `penpot/penpot-docs` archived) | **Subdomain** | Yes (moved in) | No public repo found |
| Immich | immich.app (SvelteKit, `immich-app/static-pages`) | docs.immich.app (Docusaurus, `docs/` in `immich-app/immich`, `url: 'https://docs.immich.app'`) | **Subdomain** | Yes | No (`static-pages`) |

Sources: https://github.com/plausible/docs/blob/master/docusaurus.config.js, https://github.com/plausible/website, https://github.com/calcom/cal.com/tree/main/apps/docs, https://github.com/twentyhq/twenty/tree/main/packages/twenty-website, https://github.com/twentyhq/twenty/tree/main/packages/twenty-docs, https://github.com/documenso/documenso/tree/main/apps/docs, https://github.com/supabase/supabase/blob/master/apps/docs/next.config.mjs, https://github.com/supabase/supabase/blob/master/apps/www/lib/rewrites.js, https://github.com/withastro/astro.build, https://github.com/withastro/docs, https://github.com/withastro/starlight/tree/main/docs, https://github.com/moodle/devdocs, https://github.com/mattermost/mattermost/tree/master/docs/site, https://github.com/mattermost/docs (archived), https://github.com/zulip/zulip/blob/main/starlight_help/astro.config.mjs, https://github.com/zulip/zulip/blob/main/puppet/zulip/templates/nginx.conf.template.erb, https://github.com/TryGhost/docs, https://github.com/outline/website, https://github.com/penpot/penpot/tree/develop/docs, https://github.com/immich-app/static-pages, https://github.com/immich-app/immich/blob/main/docs/docusaurus.config.js; live pages listed in the table.

What this shows (analysis):

- **Docs move into the app's repo.** Mattermost and Penpot both archived their separate docs repositories and moved docs into the main repo. Nine of the fifteen keep docs in the app's repo; separate docs repos remain at Astro (a large docs team with its own translation workflow), Ghost, Plausible and Moodle, and Canvas and Outline docs are not open source or not checked.
- **Marketing sites usually stay apart from the app**, often in a different tool (Framer, Hugo, Jekyll) owned by non-developers. Only Supabase, Twenty and Zulip keep the marketing site in the app's repo, and all three are developer-run, as school-os is.
- **Subdomain is more common, but subpath is not rare.** Plausible, Cal.com, Supabase and Zulip serve docs at `/docs` or `/help`. Supabase and Plausible do it with two deploys stitched together by rewrites, which is the pattern §3 uses on Cloudflare.
- **Zulip is the closest match**: open source, self-hosted, Starlight help in a separate Astro project with `base: "help"`, shipped with every server so each install has help that matches its version. That is the "school's own copy" #29 asks for.

## 2. One Astro project or two

### What Starlight supports

- Starlight takes its pages from `src/content/docs/` and can live next to custom routes in `src/pages/` in the same project: "you can add custom pages by creating a `src/pages/` directory" and wrap them in `<StarlightPage>` to reuse the docs design (https://starlight.astro.build/guides/pages/).
- To put all Starlight pages under a subpath in a shared project, the only documented method is a nested folder: "place all your docs content inside a subdirectory of `src/content/docs/`" (e.g. `src/content/docs/guides/`); Starlight adds "In the future, we plan to support this use case better to avoid the need for the extra nested directory" (https://starlight.astro.build/manual-setup/#use-starlight-at-a-subpath).
- Locales are folders directly under `src/content/docs/` (`ar/`), and a root locale keeps its pages "directly in `src/content/docs/`" (https://starlight.astro.build/guides/i18n/). So in a combined project, Arabic help would be at `src/content/docs/ar/help/…`, served at `/ar/help/…`, not `/help/ar/…` (inference from the folder rule).
- Astro's `base` moves a whole project: "The base path to deploy to. Astro will use this path as the root for your pages and assets" (https://docs.astro.build/en/reference/configuration-reference/#base). It cannot apply to only the Starlight part of a project.
- Pagefind search in Starlight indexes only pages that render Starlight's layout, which marks its main content with `data-pagefind-body` (https://github.com/withastro/starlight/blob/main/packages/starlight/src/components/Page.astro). Marketing pages with their own layout stay out of help search in either option.

### Versioning (starlight-versions)

- `starlight-versions` 0.10.2, peer `@astrojs/starlight >=0.39.0` (we run 0.43.2), last pushed 2026-10-30. It warns: "an opinionated plugin that is still in early development. Expect frequent updates" (https://github.com/HiDeoo/starlight-versions/blob/main/docs/src/content/docs/getting-started.mdx).
- It uses **folder-based** versioning: the current docs stay in `src/content/docs/`, and creating version `1.0` copies them to `src/content/docs/1.0/`, with assets copied to `src/assets/images/1.0/` (https://github.com/HiDeoo/starlight-versions/blob/main/docs/src/content/docs/guides/about-versioning.mdx). Each release adds a full copy of every page in both languages.
- Astro `base` is supported: "Fix link generation with Astro `base` option" (#21) and "Fix base path issues" (#79, closed 2026-08-21, which fixed #77, multi-segment `base` breaking version filtering) (https://github.com/HiDeoo/starlight-versions/issues/79, https://github.com/HiDeoo/starlight-versions/issues/77).
- i18n is supported through Starlight's own i18n, with translated UI strings (https://github.com/HiDeoo/starlight-versions/blob/main/docs/src/content/docs/guides/i18n.mdx); earlier bugs with locales were fixed (#32 "Usage on versioning with locales is not working properly", #64 Windows path separators with i18n, both closed).
- Combined with the nested-folder trick, version folders sit at the top of `src/content/docs/`, so versioned help would be at `/1.0/help/…` and `/1.0/ar/help/…` (inference; not tested).

### Comparison

| | A. One project (`apps/site` holds Starlight under `src/content/docs/help/`) | B. Two projects (`apps/site` + `apps/help` with `base: "/help"`) |
|---|---|---|
| Help URLs | `/help/x`, `/ar/help/x`, `/1.0/help/x` | `/help/x`, `/help/ar/x`, `/help/1.0/x` |
| App's Help panel and `helpSlug` | Every glob path and slug moves under `help/` (`help-button.tsx`, `help-markdown.test.ts`, `menu.test.ts`, `packages/contract/src/module.ts`) | Unchanged |
| Versioning per release | Every release copies the marketing project's docs folder; marketing pages are not versioned, so the two release rhythms share one build | Help versions alone; the site deploys whenever its copy changes |
| Ship help inside each school's server (#29) | Must strip the marketing pages out | Copy `apps/help/dist` as is, like Zulip does |
| Shared look (header, colours, fonts) | One layout | Two layouts; share colours through `packages/ui` tokens and copy the header |
| Builds | One | Two (seconds each) |
| Arabic URLs | `/ar/` prefix covers both site and help, consistent | Site and help choose prefixes separately (`/ar/` and `/help/ar/`) |

**Recommendation: B.** A saves one layout but costs a rename across the app and contract, mixes a versioned, shipped product (help) with an unversioned, public-only one (marketing), and relies on a nested-folder method Starlight itself calls a stopgap.

What B costs: about 36 root-absolute links in `apps/help/src/content/docs/index.md` and `ar/index.md` (e.g. `](/ar/see-grades/)`) must become relative or base-aware, because "all of your internal page links must be prefixed with your `base` value" (https://docs.astro.build/en/guides/deploy/github/#how-to-deploy). Zulip also had to work around Astro's trailing-slash handling for the base root (`/help/` vs `/help`) in dev (comments in its `astro.config.mjs`).

## 3. Subdomain or subpath, and how Cloudflare serves it

### Search (Google Search Central only)

- "Subdomains versus subdirectories: From a business point of view, do whatever makes sense for your business. For example, it might be easier to manage the site if it's segmented by subdirectories, but other times it might make sense to partition topics into subdomains", listed under "Things we believe you shouldn't focus on" (https://developers.google.com/search/docs/fundamentals/seo-starter-guide).
- Site names in results are per domain or subdomain: "Google Search does not support site names at the subdirectory level" (`https://news.example.com` supported, `https://example.com/news` not). Without its own `WebSite` data, "the domain-level site name may be used for the subdomain as a fallback" (https://developers.google.com/search/docs/appearance/site-names). For us this only means `/help/` shows the product's name, which is what we want.
- A Search Console Domain property covers "any subdomains of example.com … and any subpaths", so either layout reports in one property (https://support.google.com/webmasters/answer/34592).

So search gives no reason either way. The reasons for a subpath are ours: one address for the QR code and board papers; the help path is the same on the public site and on a school's own server (`school-host/help/`), which makes the app's "?" link one setting, the host; and no second DNS name to explain to schools that self-host.

### What Cloudflare Pages can do

- Monorepos: several Pages projects can connect to one repository, each with its own build command and root directory (https://developers.cloudflare.com/pages/configuration/monorepos/).
- Build watch paths: "by default a change to any file in the repository will trigger a Pages build"; include/exclude paths skip others. `*` "matches zero or more characters, including path separators". Exception: a push with "3000+ file changes or 20+ commits" always builds (https://developers.cloudflare.com/pages/configuration/build-watch-paths/).
- Custom domains are host names: an apex domain must be a Cloudflare zone; a subdomain can be a CNAME to `<site>.pages.dev` from any DNS host (https://developers.cloudflare.com/pages/configuration/custom-domains/).
- `_redirects` proxying (status 200) "will only support relative URLs on your site. You cannot proxy external domains", so one Pages project cannot pull in another's pages (https://developers.cloudflare.com/pages/configuration/redirects/).
- Cloudflare's Pages-vs-Workers table lists **"Non-root routes": Workers yes, Pages no** (https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/).
- Cloudflare's tutorial for putting a Pages project at `example.com/blog/*` uses an Origin Rule that overrides the Host header and DNS record (https://developers.cloudflare.com/rules/origin-rules/tutorials/point-to-pages-with-custom-domain/); both overrides are **Enterprise only** (Free, Pro and Business: No) (https://developers.cloudflare.com/rules/origin-rules/#availability).

### What Workers Static Assets can do

- Cloudflare: "Workers Static Assets is the recommended way to deploy static sites … If you are starting a new project, use Workers instead of Pages. Pages continues to work, but new features and optimizations are focused on Workers." A static site needs no script, only `assets.directory` (https://developers.cloudflare.com/workers/best-practices/workers-best-practices/#use-workers-static-assets-for-new-projects).
- Subpath serving: "Set `assets.base_path` to serve static assets from a URL subpath", with a route such as `example.com/blog/*`; "Your Worker's routes must include the base path". Requires Wrangler 4.148.0 or later (https://developers.cloudflare.com/workers/static-assets/routing/advanced/serving-a-subdirectory/).
- Routes and Custom Domains on one host: a Custom Domain makes the Worker the origin for a host name; Routes "take precedence if configured on the same hostname" (https://developers.cloudflare.com/workers/configuration/routing/routes/, https://developers.cloudflare.com/workers/best-practices/workers-best-practices/).
- Workers Builds has the same monorepo support: root directory per Worker and build watch paths (https://developers.cloudflare.com/workers/ci-cd/builds/advanced-setups/#monorepos, https://developers.cloudflare.com/workers/ci-cd/builds/build-watch-paths/).
- `_headers` and `_redirects` work the same as on Pages (https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/).
- Limit to know: Workers custom domains need the domain's nameservers on Cloudflare ("Unlike Pages, Workers does not support any domain whose nameservers are not managed by Cloudflare", same page). Plan for the product domain to be a Cloudflare zone.

### The setup (analysis, not deployed)

| Piece | Source folder | Cloudflare | Astro |
|---|---|---|---|
| Product site | `apps/site` | Worker `site`, Custom Domain `example.org`, `assets.directory = "dist"`, watch paths `apps/site/*`, `packages/ui/*` | `site: "https://example.org"` |
| Help | `apps/help` | Worker `help`, route `example.org/help/*`, `assets.directory = "dist"`, `assets.base_path = "/help"`, watch paths `apps/help/*` | `site: "https://example.org"`, `base: "/help"` |
| Demo (later) | the real app | its own host, e.g. `demo.example.org`, because it needs the server and PostgreSQL | — |

Fallback if staying on Pages: two Pages projects, `example.org` and `help.example.org`, each with its root directory and watch paths. No routing needed. Moving help from the subdomain to `/help/` later needs one redirect rule per old URL pattern.

## 4. Same repository or a separate one

For this monorepo (analysis):

- The owner already decided "its own folder in this repo" (#441), and ADR 0009 puts apps in `apps/`.
- The landing page should show real screens and use the same names and colours as the app. In one repo it can import `packages/ui` tokens and the README screenshots, and a later demo page can link to routes that are checked in the same pull request.
- Costs: CI time (`pnpm check` must cover or skip `apps/site`, as CI already type-checks `apps/help`), and a site copy change goes through the same pull-request rules as code. Watch paths keep the Cloudflare builds separate, but GitHub CI still runs on every change.
- A separate repo would pay off only if non-developers edit the site in another tool (Ghost, Documenso, Plausible pattern). Nothing in #441 suggests that.
- Keep the site free of `packages/fake-data`: only `apps/server` imports it (#305). Screens on the site should be images made from the fake school, the same way the README's are.

## Recommendation for school-os

1. **Two Astro projects.** Add `apps/site` (plain Astro, no Starlight) for the landing and information pages; keep `apps/help` as the Starlight help, unchanged except for `base: "/help"` and base-aware links. Trade-off: two layouts to keep in step; in return the app's Help panel, the `helpSlug` contract and #29's per-release versioning and shipped copy stay simple.
2. **Help at `example.org/help/`, served by Cloudflare Workers Static Assets**: `site` Worker on the Custom Domain, `help` Worker on the route `example.org/help/*` with `assets.base_path`. Google gives no search reason to prefer either layout; the subpath gives one address for boards and the same `/help/` path on self-hosted servers. Trade-off: it uses Workers rather than Pages, needs the domain on Cloudflare nameservers, and the exact route setup is untested. If the owner wants Pages specifically, use `help.example.org` instead; it costs nothing to set up and only a redirect later.
3. **Same monorepo, `apps/site`,** with Cloudflare build watch paths per app so app changes don't rebuild the site. This matches #441, ADR 0009 and the three products in the table whose marketing site is developer-run code (Supabase, Twenty, Zulip). Trade-off: site copy changes go through the repo's pull-request and CI rules.

Open for the #441 grilling: whether the site has Arabic at launch (which decides `/ar/` on the site), the domain (#13), and whether starlight-versions is adopted at all, since it copies every page per release and is still marked early development.
