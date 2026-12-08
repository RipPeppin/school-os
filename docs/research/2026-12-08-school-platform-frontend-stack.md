# School platform: frontend stack, mobile and UX

Date: 2026-12-08. Status: research, not a decision. Part of the school platform plan (see `01-tech/platform/` and `2026-12-08-canvas-lms-features.md`).

Question: which frontend stack fits a modular LMS + SIS for parents, students (K–12, on cheap Chromebooks), teachers and admins, with Arabic RTL, WCAG 2.2 AA, weak Wi-Fi, and code written by AI agents?

Method: official docs, GitHub repository metadata (`gh api`), and the npm downloads API, read on 2026-12-08. Anything not checked against a primary source is marked **(unverified)**.

## Not verified

- Measured agent success by framework (no cross-framework benchmark found).
- Schedule-X premium plugins and RTL; Lexical RTL; FormatJS licence; which Tiptap features are paid; dnd-kit's current repo.
- Canvas Parent multi-child layout; Schoology, ClassDojo, Linear, Notion UX claims.
- Effect 4 module layout (`effect/http-api`).
- Whether a Capacitor parent app passes App Store guideline 4.2.
- Real bundle sizes on a low-end Chromebook (needs a prototype and measurement).
- Canvas Parent pages on community.instructure.com need JavaScript; only their search-result summaries were read.

## Answer

React + Vite SPA with TanStack Router (automatic route splitting, role-gated routes), Effect HttpApi (or oRPC) for typed APIs with OpenAPI, Base UI + Tailwind shared with the website, TanStack Table for the gradebook, Schedule-X, Tiptap, PDF.js, Recharts, an installable PWA first (Capacitor only if parents can't install it), and Paraglide JS with logical CSS for Arabic. Full table at the end; sources are cited inline per claim.

## 1. App framework

### What the app needs

- Everything is behind a login, so SEO does not matter. Server rendering matters only for first paint on a slow device, and a cached app shell (PWA) answers that better on repeat visits.
- A role must never download a module it cannot use. That means route-level code splitting, with module routes registered only for roles that have them.
- Typed routes, typed URL search params (gradebook filters, selected term, selected child), and typed loaders.
- A big ecosystem for hard widgets: data grid, calendar, rich text, drag and drop.
- Fit with the school's existing React + Base UI + Tailwind + shadcn-style setup (`02-website/docs/design-system.md`).

### Adoption (proxy for agent training data)

No independent cross-framework benchmark of AI-agent success was found. The closest first-party eval, Next.js Evals, measures models on Next.js tasks only and shows success rates with and without an `AGENTS.md` ([nextjs.org/evals](https://nextjs.org/evals)). Svelte publishes `llms.txt` / `llms-full.txt` docs and an MCP server for agents ([svelte.dev/docs/llms](https://svelte.dev/docs/llms), [svelte.dev/docs/mcp/overview](https://svelte.dev/docs/mcp/overview)), which shows framework teams treat agent knowledge as a gap to fill.

Raw usage is the best available proxy. npm downloads, week 2026-12-01 to 12-07 ([api.npmjs.org](https://api.npmjs.org/downloads/point/last-week/react)); CI installs inflate all of these:

| Package | Weekly downloads |
|---|---|
| react | 291.2 M |
| next | 94.0 M |
| react-router | 86.8 M |
| @tanstack/react-router | 34.0 M |
| vue | 28.4 M |
| @tanstack/react-start | 18.2 M |
| solid-js | 14.0 M |
| svelte | 11.3 M |
| @angular/core | 9.2 M |

React has roughly 10x the downloads of Vue and 25x Svelte. That is the strongest available evidence that models have seen the most React code. The claim that this makes agents more reliable is an inference, not a measured result **(unverified)**.

### Candidates

| Option | Notes | Fit |
|---|---|---|
| **TanStack Router + Vite (SPA)**, optionally TanStack Start later | Fully typed routes; search params validated per route with `validateSearch` and read with typed `useSearch` ([docs](https://tanstack.com/router/latest/docs/framework/react/guide/search-params)). `autoCodeSplitting: true` in the Vite plugin splits every route automatically ([docs](https://tanstack.com/router/latest/docs/framework/react/guide/automatic-code-splitting)). TanStack Start is labelled v1 ([tanstack.com/start](https://tanstack.com/start/latest)) and has an SPA mode, so moving to Start later does not mean adopting SSR ([docs](https://tanstack.com/start/latest/docs/framework/react/guide/spa-mode)). MIT ([repo](https://github.com/TanStack/router)). | Best |
| **React Router 7, framework mode** | Mature, huge usage. SSR is on by default; `ssr: false` in `react-router.config.ts` gives an SPA ([docs](https://reactrouter.com/how-to/spa)). Typed routes via generated types; search params are not schema-validated per route the way TanStack's are **(unverified detail)**. MIT ([repo](https://github.com/remix-run/react-router)). | Runner-up |
| **Next.js** | Most training data after React itself; its own agent evals exist ([nextjs.org/evals](https://nextjs.org/evals)). Built around server components and a Node or Vercel-style server; that weight buys little for an app that is all behind login. MIT ([repo](https://github.com/vercel/next.js)). | Poor fit for a login-only SPA |
| **SvelteKit / SolidStart / Nuxt** | Smaller runtime bundles are possible, but they lose the existing React/Base UI/shadcn code and the React widget ecosystem below, and have much less training data (table above). MIT ([kit](https://github.com/sveltejs/kit), [solid-start](https://github.com/solidjs/solid-start)). | Not recommended |

Bundle size on Chromebooks: React's runtime cost is fixed and paid once; what grows is per-module code. Automatic route splitting plus role-gated route registration keeps a parent from ever fetching gradebook code. Measure a real budget (for example, shell JS under a set size on a throttled low-end profile) in CI rather than picking a framework on runtime size alone (**the budget number is a proposal, not a sourced figure**).

## 2. End-to-end typing

| Option | What it gives | Module seam |
|---|---|---|
| **oRPC** | Type-safe RPC, plus **contract-first** mode (define a contract, implement it separately) and an OpenAPI handler that emits an OpenAPI spec ([orpc.dev](https://orpc.dev/docs/getting-started)). MIT ([repo](https://github.com/middleapi/orpc)). 3.7 M weekly downloads ([npm API](https://api.npmjs.org/downloads/point/last-week/@orpc/server)). | Strong: each module can own a contract package the frontend imports without importing server code. |
| **tRPC** | Typed calls with the server router type; OpenAPI only as "alpha" ([trpc.io](https://trpc.io/docs/concepts)). MIT ([repo](https://github.com/trpc/trpc)). | Client imports the server router type, so module boundaries depend on discipline. |
| **Effect HttpApi + Schema** | Define the API once with Schema; Effect derives the server routes, a typed client (`HttpApiClient.make`) and an OpenAPI spec (`OpenApi` annotations) ([Effect blog, via Context7](https://github.com/effect-ts/website/blob/main/apps/web/src/content/blog/module-of-the-week/8/index.mdx)). Context7 snippets import from `effect/http-api`, which suggests the module moves into core in Effect 4 **(unverified)**. MIT ([repo](https://github.com/Effect-TS/effect)). | Strong, and the natural pick if the backend is Effect. Frontend then either uses the Effect client or a generated OpenAPI client. |
| **Hono RPC** | Client typed from `typeof app` ([hono.dev](https://hono.dev/docs/guides/rpc)). Hono's own docs warn the IDE slows as routes grow because of type instantiation ([same page](https://hono.dev/docs/guides/rpc)). | Weak at large scale. |
| **OpenAPI codegen** | Language-neutral; any client. More build steps. | Clean, but slower agent loop. |

Recommendation: if the backend is Effect, use **Effect HttpApi** as the source of truth and generate or derive the client; publish the OpenAPI spec for other tools. If the backend is plain TypeScript, use **oRPC contract-first**. Both keep one schema per module and give OpenAPI for free.

## 3. UI building blocks (licences checked on GitHub)

| Need | Pick | Licence and notes | Runner-up |
|---|---|---|---|
| UI kit | **Base UI** + Tailwind, shadcn-style components (same as the website) | MIT, v1.9.0 released 2026-10-09 ([repo](https://github.com/mui/base-ui)). `DirectionProvider` makes components RTL-aware, but `dir="rtl"` must still be set by the app ([docs](https://base-ui.com/react/utils/direction-provider)). | — |
| Gradebook grid | **TanStack Table + TanStack Virtual** (headless, DOM-based, so screen readers and RTL work with our own markup) | Both MIT ([table](https://github.com/TanStack/table), [virtual](https://github.com/TanStack/virtual)). | **AG Grid Community**: MIT, but row grouping, aggregation, pivot, Excel export, server-side row model are Enterprise (commercial) ([README](https://github.com/ag-grid/ag-grid)). |
| — | Avoid Glide Data Grid for the gradebook | MIT, canvas-rendered ([repo](https://github.com/glideapps/glide-data-grid)). Its FAQ says none of the main developers use assistive tech, "so there are likely flaws" ([same](https://github.com/glideapps/glide-data-grid)). Risky for WCAG 2.2 AA. | — |
| Calendar | **Schedule-X** | Core MIT ([repo](https://github.com/schedule-x/schedule-x)). Whether some plugins are paid "premium" was not confirmed (**unverified**); RTL support not checked (**unverified**). | **FullCalendar Standard**: MIT. Premium (resource/timeline views) is commercial, free for non-profits, or AGPLv3 if the whole frontend and backend are AGPL ([licence page](https://fullcalendar.io/license), [workspace README](https://github.com/fullcalendar/fullcalendar-workspace)). |
| Rich text | **Tiptap** (on ProseMirror) | Core and open extensions MIT, v3.35.2 on 2026-12-07 ([repo](https://github.com/ueberdosis/tiptap)). `extension-mathematics` is in the open repo and renders LaTeX with KaTeX ([docs](https://tiptap.dev/docs/editor/extensions/nodes/mathematics)). `setTextDirection('rtl' / 'ltr' / 'auto')` per node ([docs](https://tiptap.dev/docs/editor/api/commands/nodes-and-marks/set-text-direction)). Collaboration extensions (Yjs) are in the open repo. Some Tiptap Pro/cloud features are paid (**which ones, unverified**). | **Lexical**: MIT ([repo](https://github.com/meta/lexical)), packages for rich text, tables, markdown, Yjs. RTL behaviour not checked in docs (**unverified**). ProseMirror itself moved off GitHub to `code.haverbeke.berlin` in 2026 ([README](https://github.com/ProseMirror/prosemirror-view)). |
| Quiz builder | Build in-house on Tiptap nodes + a form schema | No dedicated open-source quiz builder was evaluated (**gap**). | — |
| File viewer / annotation | **PDF.js** | Apache-2.0 ([repo](https://github.com/mozilla/pdf.js)); recent releases work on highlight, ink and signature editors ([releases](https://github.com/mozilla/pdf.js/releases)). | — |
| Drag and drop | **Pragmatic drag and drop** (Atlassian) | Apache-2.0 ([licence](https://github.com/atlassian/pragmatic-drag-and-drop)). dnd-kit repo location not confirmed (**unverified**). | dnd-kit |
| Charts | **Recharts** (shadcn's chart components wrap it, **unverified**) | MIT ([repo](https://github.com/recharts/recharts)). | — |

## 4. Mobile

- **iOS web push works only for Home Screen web apps**, from iOS/iPadOS 16.4; the permission prompt must follow a user action such as tapping a button; badging is supported ([WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)). **Declarative Web Push** (no service worker needed to show the notification) is in iOS/iPadOS 18.4 ([WebKit](https://webkit.org/blog/16535/meet-declarative-web-push/)). So a parent must "Add to Home Screen" before they can get push on iPhone. That install step is the main PWA weakness for parents.
- **Capacitor** wraps the same web app in a native shell with native plugins (push, files), MIT ([docs](https://capacitorjs.com/docs), [repo](https://github.com/ionic-team/capacitor)). One codebase: the web app is the app.
- **Expo / React Native** gives truly native UI and can also target web via React Native for Web or React DOM ([docs](https://docs.expo.dev/workflow/web/)), MIT ([repo](https://github.com/expo/expo)). But Base UI/shadcn components and DOM widgets (grid, Tiptap, PDF.js) do not run in React Native, so it means a second UI codebase.
- **App Store rule**: Apple guideline 4.2 rejects apps that are not "beyond a repackaged website" ([guidelines](https://developer.apple.com/app-store/review/guidelines/)). A Capacitor parent app needs real native value (push, offline, biometrics) to pass review (**review outcome unverified**).
- **One codebase answer**: PWA first for everyone; add a Capacitor shell for the parent app only if Home-Screen install proves too hard for parents. This matches the Canvas research note, which already put "a phone-friendly web app first" ahead of native apps (`2026-12-08-canvas-lms-features.md`).

## 5. Offline and weak Wi-Fi (brief; sync engines are covered by another agent)

- TanStack Query can persist its cache; the docs recommend an IndexedDB persister because it is faster, holds more than 5 MB and stores Dates and Files natively ([docs](https://tanstack.com/query/latest/docs/framework/react/plugins/persistQueryClient)). MIT ([repo](https://github.com/TanStack/query)).
- Service worker: serve hashed JS/CSS and fonts cache-first so repeat loads are instant (Modern Web Guidance, `performance` guide).
- Start with persisted queries + queued mutations for the few offline-critical flows (attendance, grade entry draft); pick a sync engine only if that falls short.

## 6. i18n and RTL

| Library | Notes |
|---|---|
| **Paraglide JS** | Compiles messages to typed ESM functions; the bundler drops unused messages; works with React, TanStack Start and React Router ([docs](https://inlang.com/m/gerre34r/library-inlang-paraglideJs)). MIT; the repo now lives at `generaltranslation/paraglide-js` ([repo](https://github.com/generaltranslation/paraglide-js)). Fits "unused modules cost zero bytes". |
| i18next | Most used (40 M weekly, [npm API](https://api.npmjs.org/downloads/point/last-week/i18next)), runtime JSON loading, MIT ([repo](https://github.com/i18next/i18next)). Runner-up. |
| FormatJS / react-intl | ICU message format; licence not shown by GitHub API (**unverified**). |

RTL rules:

- Use CSS logical properties (`margin-inline-start`, `padding-inline`, `inset-inline-end`) so layout flips with `dir` ([MDN](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Logical_properties_and_values)). Use physical properties only where something must not flip (Modern Web Guidance, `css` guide). Tailwind has logical utilities and `rtl:` / `ltr:` variants ([docs](https://tailwindcss.com/docs/hover-focus-and-other-states)).
- Set `dir` on `<html>` per user language, and wrap Base UI in `DirectionProvider` with the same value ([docs](https://base-ui.com/react/utils/direction-provider)).
- Mixed text (an Arabic student name inside an English sentence, a Qur'an verse inside an English lesson): wrap inserted user text in `<bdi>` or set `dir="auto"` so the Unicode bidi algorithm isolates it ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/bdi)). In the editor, use Tiptap's per-node `auto` direction (section 3).

## 7. UX references

Verified from first-party help pages:

- **Google Classroom** gives teachers a per-assignment status "To review" (submitted, or graded but not returned) and a clickable count on each assignment ([Google Help](https://support.google.com/edu/classroom/answer/16643267?hl=en)). Lesson: the teacher home should lead with a count of work waiting, by class.
- **Seesaw** signs in PreK–3 students with a printed class QR code or a short text code, no password ([Seesaw Help](https://help.seesaw.me/hc/en-us/articles/203495019-Student-sign-in-modes), [login codes](https://help.seesaw.me/hc/en-us/articles/4424230271501-Understanding-Seesaw-Login-codes)). Lesson: young children on shared Chromebooks need QR or picture sign-in.
- **Canvas Parent** lets one parent account link several students and shows each student's assignments, grades and events, with push alerts ([Instructure: Canvas Parent](https://community.instructure.com/en/kb/articles/662786-what-is-the-canvas-parent-app), [multiple students](https://community.instructure.com/en/kb/articles/661371-how-do-i-organize-multiple-students-in-my-account); search-result summaries only, pages need JavaScript). Whether it shows all children at once or one at a time via a switcher was not confirmed (the KB page needs JavaScript) (**unverified**).
- **Progressive disclosure**: show a few core options first; move advanced or rare ones to a secondary screen. It makes apps easier to learn and less error-prone ([NN/g](https://www.nngroup.com/articles/progressive-disclosure/)). This is the UX side of "a module a role doesn't need is never shown".

Not verified in this pass: Schoology, ClassDojo, Linear and Notion design claims. `linear.app/method` could not be read without a browser. Published reviews of Canvas UX were not gathered. Treat any claim about these products' UX as **unverified** until a separate pass reads first-party or credible sources.

Role home principles (analysis, drawn from the sources above):

- Parent: every child on one screen as a card (today's attendance, items due, new grades, messages), then tap into one child. No course navigation on the first screen.
- Teacher: today's classes in time order, each with a "to grade" count and attendance status; one tap to take attendance or open grading.
- Student (K–2): big picture tiles, QR sign-in, audio where possible. Students 3–12: "due next" list first.
- Admin: alerts and exceptions (absences unreported, overdue invoices) rather than raw tables.

## Proposed frontend stack (analysis)

| Layer | Pick | Runner-up |
|---|---|---|
| Framework | React 19 + Vite, SPA | — (React Router 7 if TanStack is rejected) |
| Router | TanStack Router with `autoCodeSplitting`, role-gated route trees; TanStack Start in SPA mode if server functions are wanted later | React Router 7 framework mode, `ssr: false` |
| RPC | Effect HttpApi + Schema (if backend is Effect), emits OpenAPI | oRPC contract-first |
| Data / offline | TanStack Query + IndexedDB persister | Sync engine (see sync-engine research) |
| UI kit | Base UI + Tailwind, shadcn-style components shared with the website | — |
| Grid | TanStack Table + TanStack Virtual | AG Grid Community |
| Calendar | Schedule-X | FullCalendar Standard (MIT) |
| Editor | Tiptap (math via KaTeX, per-node RTL) | Lexical |
| PDF | PDF.js | — |
| Charts | Recharts | — |
| Mobile | Installable PWA with web push (iOS 16.4+ Home Screen) | Capacitor shell for the parent app |
| i18n | Paraglide JS + CSS logical properties, `dir` on `<html>`, `DirectionProvider`, `<bdi>` / `dir="auto"` | i18next |
