# school-os: frontend check, phone apps and Expo Exact

Checked 2026-12-08. Status: research, not a decision. Issue: Today20092/school-os#21.

Questions: (1) What is Expo Exact, and should school-os use it? (2) What is the best way to get one UI on the web, iOS and Android? (3) As of December 2026, is TanStack (Router, Start, Query, Table, Virtual) still the best frontend choice?

Builds on [2026-12-08-school-platform-frontend-stack.md](2026-12-08-school-platform-frontend-stack.md) (stack table, Capacitor basics, iOS web push, App Store guideline 4.2, npm adoption) and [2026-12-08-laravel-rust-ui-sdk-oxc.md](2026-12-08-laravel-rust-ui-sdk-oxc.md). Facts there are linked, not repeated.

Method: GitHub API (`gh api`) for repository metadata and commit counts, the npm registry and downloads API, official docs read with `oc`/`curl`, and the js-framework-benchmark results file. Commit counts are commits on the default branch from 2026-11-08 to 2026-12-08.

## Not verified

- **Exact's speed claims** (26 KB vs React's 81 KB on RealWorld, 100 ms cold start, ~90 ms Android cold start) are Expo's own numbers. I did not read the benchmark code or run anything.
- **Exact accessibility in practice.** Only the README and reference were read. No screen-reader test was run. The README says TalkBack is not yet fully verified on physical Android devices.
- **The date Expo announced Exact** (9 November 2026) comes from secondary write-ups found in search results, not a first-party post. The repo itself was created 2026-11-02.
- **Whether Exact will ever add a React/JSX layer.** The README lists "No JSX or React tier" under "Not yet, or out by design", which does not say which.
- **Tauri 2 mobile push notifications.** The official plugin list has `notification` but no push plugin, and the notification docs page does not mention remote push. A community plugin may exist; not checked.
- **React Native RTL switching at run time** (whether it needs an app reload): the Expo localization page was read only for its defaults.
- **Per-framework agent success rates.** No benchmark with per-framework results was found (section 3.4).
- **Low-end device numbers.** The js-framework-benchmark figures are from its own test machine, not a cheap Chromebook or phone.
- **Capacitor App Store review outcome** for a parent app: still unverified, as in the earlier note.

## Answer

1. **Expo Exact: watch, do not adopt or prototype yet.** It is not React. You write UI in Expo's own language, **Contract**, and app logic in TypeScript or Rust. React libraries (TanStack Table, Base UI, Tiptap) cannot run in it. It has no release, no npm package and no API stability, and it changed 7,367 times in its first five weeks. Revisit at its first tagged release or packaged CLI.
2. **One UI on every device: the installable web app first, then Capacitor** to wrap the same build for the App Store and Google Play. Every other route either needs a second UI codebase (React Native, Lynx, Flutter, Exact) or still runs a web view (Expo DOM components, Tauri), and so gains little over Capacitor.
3. **Keep TanStack.** TanStack Start is now marked stable, Router is at 1.171, and both release weekly. Solid and Svelte ship much smaller runtimes, but school-os needs DOM-based React widgets and the most agent training data. React Router 8 stays the runner-up.

## Sources

- Exact repo and README: https://github.com/expo/exact ; https://github.com/expo/exact/blob/main/README.md
- Exact docs: https://exact.expo.dev ; https://exact.expo.dev/llms.txt ; localization https://exact.expo.dev/learn/contract-for-humans/platform-facts-and-localization.md ; push recipe https://exact.expo.dev/recipes/push.md
- Exact reference (language and direction on macOS): https://github.com/expo/exact/blob/main/docs/reference.md ; long text and bidi: https://github.com/expo/exact/blob/main/docs/recipes/long-text.md ; RTL conformance test: https://github.com/expo/exact/blob/main/host/web-js/conformance/rtl-sides.contract
- Expo DOM components: https://docs.expo.dev/guides/dom-components/ (Markdown: https://docs.expo.dev/guides/dom-components.md)
- Expo web: https://docs.expo.dev/workflow/web/ ; static rendering https://docs.expo.dev/router/web/static-rendering/ ; localization and RTL https://docs.expo.dev/guides/localization/
- Tauri: https://v2.tauri.app/start/ ; plugins https://github.com/tauri-apps/plugins-workspace/tree/v2/plugins ; notification https://v2.tauri.app/plugin/notification/
- Lynx: https://github.com/lynx-family/lynx ; https://lynxjs.org/llms.txt ; https://lynxjs.org/guide/ui/elements-components.html
- Flutter web: https://docs.flutter.dev/platform-integration/web ; https://docs.flutter.dev/ui/accessibility/web-accessibility
- TanStack Start overview (stable): https://github.com/TanStack/router/blob/main/docs/start/framework/react/overview.md ; releases https://github.com/TanStack/router/releases
- React Router v8 changelog: https://github.com/remix-run/react-router/blob/main/CHANGELOG.md#v800
- React blog (19.3, Compiler v1.0, React Foundation): https://react.dev/blog ; https://react.dev/blog/2026/09/09/react-19-3 ; https://react.dev/blog/2026/02/24/the-react-foundation
- js-framework-benchmark results file: https://github.com/krausest/js-framework-benchmark/blob/master/webdriver-ts-results/src/results.ts ; latest release `chrome158` (2026-11-22) https://github.com/krausest/js-framework-benchmark/releases
- Web-Bench paper: https://arxiv.org/html/2505.07473v1 ; svelte-bench: https://github.com/khromov/svelte-bench
- npm registry `https://registry.npmjs.org/<package>` and downloads `https://api.npmjs.org/downloads/point/2026-12-01:2026-12-07/<package>`

## 1. Expo Exact

### What it is

- "An agent-native, all-platform app framework from Expo" for the web, iOS, macOS, Android, Linux and more. https://github.com/expo/exact
- It renders with each platform's own UI: the browser DOM on the web, UIKit on iOS, AppKit on macOS, and on Android a hardware-accelerated Canvas with Material 3 styling plus native `EditText`, dialogs and Compose date pickers. https://github.com/expo/exact (Platforms table)
- Web output: "Browser DOM (~20 KB runtime, zero layout engine shipped)". No app JavaScript runs before the first pixel; TypeScript compiles to Hermes bytecode and loads after it. https://github.com/expo/exact
- Expo's own benchmark claim: on RealWorld ("Conduit"), Exact's web build ships 26 KB of code against React 19's 81 KB. **Vendor claim, not checked.** https://github.com/expo/exact
- Agent loop: one driver with 10 operations (`tree`, `screenshot`, `tap`, `type`, `state`, `layout`, `logs`, `clock`, `prefer`, `perf`) works on every platform; time only moves when the driver moves it; `verify` checks light and dark mode, screen widths, accessibility trees and text-size overflow in one report. https://github.com/expo/exact

### Language: Contract + TypeScript or Rust

- UI is written in **Contract**, "a compact, strictly typed language with no hidden side effects". Views hold no JavaScript or I/O; actions have no loops and no `await`. https://github.com/expo/exact
- App logic sits behind one typed "data seam" in TypeScript (Hermes on native, the browser engine on the web) or Rust (native or Wasm). Simple HTTP or GraphQL reads can be declared in Contract with no JavaScript at all. https://github.com/expo/exact
- The compiler emits `app.contract.d.ts` types for the TypeScript side. https://github.com/expo/exact

### Relation to React and React Native

- No React. "No JSX or React tier: Nothing runs JavaScript above the data seam." https://github.com/expo/exact (What works today)
- "React Native and Flutter plugins do not work (data modules can import pure-JS npm packages, while platform APIs come from `packages/`)." https://github.com/expo/exact
- So TanStack Table, Base UI, Tiptap and PDF.js **cannot** be used in Exact screens. Pure-JS logic (for example a date library or an API client) could run in the TypeScript data module. (Analysis from the two quotes above.)

### Status and activity

- README: "Exact is pre-1.0 and changes daily. There is no packaged release, API stability guarantee, or backwards-compatibility layer yet — you build from a checkout of this repository." https://github.com/expo/exact
- Docs: "Exact has no npm package: you work from a checkout of its repository." https://exact.expo.dev
- Repo created 2026-11-02; 6,056 stars, 211 forks, 0 GitHub releases. **7,367 commits** since the first one (2026-11-02), 1,764 of them since 2026-12-01. The founder account (`ccheever`) has 4,359 commits; next are `ide` (841) and an agent account `ide-agent` (165). `gh api repos/expo/exact`, `/commits`, `/contributors`
- Licence: MIT. `gh api repos/expo/exact` (`license.spdx_id`)
- Code: mostly Rust, then Swift, JavaScript and Kotlin. `gh api repos/expo/exact/languages`
- Quick start targets macOS on Apple Silicon. Windows supports only the web dev loop and the Windows host; iOS builds from Windows need WSL 2 with Ubuntu 24.04. Needs Rust and Bun 1.4.2. https://github.com/expo/exact (Quick start). This matters: the owner works on Windows and C: is short of space, and Exact builds Rust.
- Deferred on purpose for v1: gesture arenas, general layout animation, grid/masonry virtualization, a general webview beyond `iframe`, a GUI devtools panel and a packaged CLI. https://github.com/expo/exact

### Accessibility and RTL

- Native hosts use the platform's own accessibility (UIKit, AppKit, the browser DOM). Contract elements take `aria-label`; `testId` doubles as a handle for accessibility tools. https://github.com/expo/exact
- Android: "full TalkBack verification on physical devices" is still in progress. Windows: `verify windows` does not yet run accessibility-tree checks. https://github.com/expo/exact
- RTL: the page exposes `dir` (`"ltr"` or `"rtl"`); strings live in `strings/<locale>.json`; `setLocale()` switches language at run time, and `dir` follows the selected strings table's script direction. https://exact.expo.dev/learn/contract-for-humans/platform-facts-and-localization.md
- "iOS and the web continue to take their direction from the strings table"; macOS needs `host.macos.layoutDirection: "rtl"`. https://github.com/expo/exact/blob/main/docs/reference.md
- The repo has RTL conformance tests and closed RTL bugs (button symbol side, input caret, mirrored range value, mixed-direction selection), and splits long text by paragraph because Apple text layout drops Arabic joining past a length limit. https://github.com/expo/exact/tree/main/issues/closed ; https://github.com/expo/exact/blob/main/docs/recipes/long-text.md
- Analysis: RTL is taken seriously, but Arabic + English mixed school content has not been tested by anyone at scale.

### Routing and data

- Contract has a `routes` table with per-tab stacks (`open`, `push`, `replace`, `back`, `top`). Deep links and web pages per route are documented. https://github.com/expo/exact ; https://exact.expo.dev/llms.txt
- Data: typed `resource` reads and `mutation` writes with `refreshes`, `pending()`, `failed()`. Storage: SQLite on native and in the browser, Keychain secrets, OAuth sign-in, grant-checked `fetch`. https://github.com/expo/exact
- Server-side web rendering in Rust, with the DOM adopted in place instead of hydrated. Signed over-the-air updates on Apple, Linux and Android. https://github.com/expo/exact
- Push: an "Android push through Expo" recipe (Firebase + Expo). https://exact.expo.dev/recipes/push.md
- No equivalent of TanStack Query, a sync engine (Zero) or a typed RPC client (oRPC) was found; the data module would call the school-os API itself. (Analysis.)

### Could it host school-os screens later?

Analysis: technically yes for simple, phone-shaped screens (parent home, child cards, messages, attendance list), because it has routes, lists, forms, SQLite, OAuth, push and RTL. Not for the hard widgets: gradebook grid, rich-text lessons, PDF annotation. Those depend on React DOM libraries. Using Exact would mean a second UI written in Contract next to the React web app, over the same API. That is the same cost as React Native, with a much younger tool.

**Verdict: watch.** Re-check when any of these happens: a tagged release or packaged CLI; an API stability promise; TalkBack verified; a React/JSX layer (or a firm "never"); a Windows-friendly setup.

## 2. One UI on web, iOS and Android

| Option | Same code as the web app? | Speed on cheap phones | Store approval | Push | Offline | Fit |
|---|---|---|---|---|---|---|
| **Installable web app (PWA)** | Yes | Browser engine; React cost paid once and cached | Not in stores | Android yes; iOS only after Add to Home Screen (earlier note) | Service worker + IndexedDB | **Start here** |
| **Capacitor 9** | Yes: wraps the same build | System WebView, same as the web app | Guideline 4.2 risk without native value (earlier note) | `@capacitor/push-notifications` 9.0.2 (2026-11-30) | App files bundled locally | **Next step for store apps** |
| **Expo + React Native** (Expo SDK 58, RN 0.88) | No: native views, so Base UI / DOM widgets need rewriting | Native UI | Normal native app | Yes (Expo push) | Yes | Second UI codebase |
| **Expo DOM components** (`'use dom'`) | Partly: web React inside a native Expo app | Each DOM component is a WebView | Native shell | Yes | "Embedded exports for offline support" | Hybrid; more parts than Capacitor |
| **Tauri 2 mobile** | Yes (system WebView) | System WebView; Rust core | Normal | No official push plugin found | Yes | Weaker than Capacitor on mobile |
| **Lynx** (ByteDance) | No: own elements (`view`, `text`), React-like | Native views, multithreaded | Normal | Not checked | Not checked | Second UI; DOM libraries don't work |
| **Flutter web** | No: Dart | Draws on canvas (WebGL/WebGPU) | Normal | Yes | Yes | Poor web accessibility default |
| **Expo Exact** | No: Contract | Native views; 20 KB web runtime (claim) | Signed Play bundles; iOS builds | Android recipe | SQLite | Too early (section 1) |

Facts behind the table:

- **Capacitor**: latest `@capacitor/core` 9.1.1 (2026-12-07); 40 commits in 30 days; MIT. npm registry; `gh api repos/ionic-team/capacitor`
- **Expo DOM components**: the `'use dom'` directive renders a React DOM component inside a native app through `@expo/dom-webview` (SDK 56+). Functions cannot be passed as nested props; layout routes can never be DOM components; it supports "embedded exports for offline support". https://docs.expo.dev/guides/dom-components/
- **Expo web**: Expo Router sites can be statically rendered or client-rendered; React Native for Web wraps `react-dom` primitives and is optional, but web-only `<div>` components "won't render on native platforms". https://docs.expo.dev/workflow/web/ ; https://docs.expo.dev/router/web/static-rendering/
- **Expo RTL**: on by default in SDK 58; layout follows React Native's `I18nManager` and the device language. https://docs.expo.dev/guides/localization/
- Versions: `expo` 58.1.1 (2026-12-02), `react-native` 0.88.2 (2026-12-07), `react-native-web` 0.21.4 (2026-10-08). npm registry. `expo/expo` had 1,078 commits in 30 days. `gh api`
- **Tauri**: "tiny, fast binaries for all major desktop and mobile platforms", using "the system's native webview". https://v2.tauri.app/start/ . The official plugins are autostart, barcode-scanner, biometric, ... notification, ... updater, upload, websocket, window-state; no push plugin. https://github.com/tauri-apps/plugins-workspace/tree/v2/plugins . `@tauri-apps/cli` 2.13.0; 3.0.0-alpha.6 on `next`. npm registry. Apache-2.0.
- **Lynx**: "native rendering on Android, iOS, and Web"; Apache-2.0; latest release 4.2.0 (2026-10-27), 4.3.0-rc.1 (2026-11-13); macOS recommended for development, Windows "not yet verified". https://github.com/lynx-family/lynx . On the web a Lynx `view` "becomes a custom element", not a plain DOM tree. https://lynxjs.org/llms.txt . `@lynx-js/react` has 55 K weekly downloads, against 23.7 M for `react-native`. npm downloads API.
- **Flutter web**: renders through its CanvasKit and Skwasm renderers on WebGL/WebGPU. https://docs.flutter.dev/platform-integration/web . "For performance reasons, Flutter's web accessibility is not on by default"; a user must press a hidden "Enable accessibility" button. https://docs.flutter.dev/ui/accessibility/web-accessibility . That is a bad default for WCAG 2.2 AA.
- **Web install prompt**: the in-page install API is shipped in only one browser engine (Modern Web Guidance marks it "volatile"), so the install step still relies on each browser's own menu. (Modern Web Guidance, `install-web-app` guide.)

Analysis: for school-os the gradebook, lesson editor and PDF viewer are DOM widgets. Any option that is not a WebView loses them on phones, which means a second UI. Expo DOM components can bring them back, but each one is a WebView inside a native app, so the result is a more complex Capacitor. Capacitor keeps one build, adds real native push and local files (which help with guideline 4.2), and costs nothing until the school needs a store app.

## 3. Frontend framework check, December 2026

### 3.1 Versions and activity

| Package | Latest (date) | Weekly downloads (2026-12-01 to 07) | Repo commits, 30 days | Notes |
|---|---|---|---|---|
| `@tanstack/react-router` | 1.171.0 (2026-12-05) | 34.0 M | 43 (main) | Weekly batched releases (`release-2026-12-05-1858`) |
| `@tanstack/react-start` | 1.170.1 (2026-12-05) | (18.2 M in earlier note) | same repo | Docs: "TanStack Start is stable" |
| `react-router` | **8.5.3** (2026-11-24) | 86.8 M | 117 | v8.0.0 on 2026-06-17 |
| `next` | 16.5.1 (2026-12-07) | 94.0 M | 588 | |
| `@solidjs/start` / `solid-js` | 2.2.4 / **2.0.5** | 0.30 M / — | 10 | Solid 2.0.0 on 2026-11-17 |
| `@sveltejs/kit` / `svelte` | **3.5.2** / 5.60.2 | 5.3 M | 103 | Kit 3.0.0 on 2026-10-01 |
| `@qwik.dev/core` | 2.0.0-rc.6 | 21 K (+62 K for `@builder.io/qwik` 1.20.5) | 613 | Qwik 2 still RC |
| `astro` | 7.4.14 (2026-12-01) | 13.6 M | — | |
| `react` | 19.3.1 (2026-10-14) | (291 M in earlier note) | 82 | |
| `babel-plugin-react-compiler` | 1.0.0 (2025-10-07) | 33.0 M | — | |

Sources: npm registry and downloads API; `gh api repos/<repo>/commits?since=2026-11-08`. Note the task brief said "React Router 7" and "SvelteKit 5": the current majors are React Router 8 and SvelteKit 3 (with Svelte 5).

- **TanStack Start**: "TanStack Start is stable. If you're upgrading from a release candidate, follow Migrate from the Release Candidate." https://github.com/TanStack/router/blob/main/docs/start/framework/react/overview.md . The repo has 926 open issues. `gh api repos/TanStack/router`
- **React Router 8**: first release on a yearly major cadence under open governance; needs Node 22.22+, React 19.2.7+, Vite 7+; ESM-only; `react-router-dom` removed; middleware always on; `splitRouteModules` on by default. https://github.com/remix-run/react-router/blob/main/CHANGELOG.md#v800
- **React**: 19.3 (2026-09-09) adds View Transitions, Fragment Refs and Trusted Types. React Compiler v1.0 was released 2025-10-07 as the first stable version. React moved to the React Foundation under the Linux Foundation (2026-02-24). https://react.dev/blog . The React repo now lives at `react/react` (`gh api repos/facebook/react` resolves there).

### 3.2 Bundle size and speed (measured)

js-framework-benchmark, current results file (latest release `chrome158`, 2026-11-22), keyed implementations, medians computed from the raw runs. Size = brotli-compressed size of all implementation files. https://github.com/krausest/js-framework-benchmark/blob/master/webdriver-ts-results/src/results.ts

| Implementation | Brotli size | First paint | Create 1,000 rows | Select row (4x CPU slowdown) | Memory after load |
|---|---|---|---|---|---|
| vanilla JS | 2.5 KB | 49.5 ms | 20.0 ms | 2.4 ms | 0.57 MB |
| Solid 1.9.3 | 4.5 KB | 47.5 ms | 21.1 ms | 3.1 ms | 0.60 MB |
| Solid 2.0 RC | 20.3 KB | 86.6 ms | 21.2 ms | 3.1 ms | 0.74 MB |
| Preact 11 (hooks) | 5.9 KB | 60.3 ms | 25.1 ms | 13.7 ms | 0.63 MB |
| Svelte 5.42 | 9.7 KB | 61.8 ms | 21.7 ms | 4.8 ms | 0.67 MB |
| Vue 3.5 | 23.3 KB | 94.8 ms | 23.7 ms | 3.6 ms | 0.87 MB |
| Qwik 1.20 | 30.5 KB | 104 ms | 76.0 ms | 7.1 ms | 0.86 MB |
| Angular 22 (zoneless) | 33.2 KB | 128.5 ms | 33.3 ms | 5.9 ms | 1.13 MB |
| React 19.2 (hooks) | 51.4 KB | 228.9 ms | 24.6 ms | 5.5 ms | 1.18 MB |
| React 19 + Compiler | 50.0 KB | 219.3 ms | 24.9 ms | 7.3 ms | 1.16 MB |

Reading it (analysis):

- Once loaded, React is close to the others on updates (24.6 ms vs 21–24 ms to create 1,000 rows). Its cost is **start-up**: about 50 KB compressed and the slowest first paint here. On a cheap Chromebook that gap grows, because parsing and running JS scales with CPU speed.
- That cost is paid once per app version. A service worker serves the hashed JS from cache on later visits (earlier note, section 5), and route splitting keeps module code out of the first load.
- Solid or Svelte would save roughly 40 KB and 150 ms of first paint. To get that, school-os would give up the React widgets (TanStack Table, Base UI, Tiptap's React bindings) and most of the agent training data. For a login app used every day, that trade is not worth it.
- These numbers come from the benchmark's own machine, not a low-end device. A school-os prototype should be measured on a real cheap Chromebook (open item from the earlier note).

### 3.3 Code splitting per role and typed routes

- TanStack Router: `autoCodeSplitting` and per-route `validateSearch` (earlier note, section 1). Role-gated route trees mean a parent never downloads gradebook code.
- React Router 8 turns on `splitRouteModules` by default, which splits route modules further. https://github.com/remix-run/react-router/blob/main/CHANGELOG.md#v800 . Its search params are still not schema-validated per route the way TanStack's are (earlier note, unverified detail).
- Next.js, SvelteKit, SolidStart and Qwik all split by route too, but they are built around a server; school-os is login-only, so server rendering buys little (earlier note).
- Astro islands: Astro is built for content sites. An app with many interactive screens would be mostly islands, which is a React SPA with extra steps. Keep Astro for the school website. (Analysis.)

### 3.4 Agent reliability

- No benchmark was found that reports agent success **per framework**. Web-Bench (ByteDance, 2025) has 50 projects spanning React, Vue, Angular, Svelte, Next.js and more, but reports scores by model; per-framework figures, if any, are in charts I could not extract. https://arxiv.org/html/2505.07473v1
- `svelte-bench` measures LLMs on Svelte 5 only. https://github.com/khromov/svelte-bench . Next.js Evals cover Next.js only (earlier note).
- So the evidence is still the adoption proxy: React-family packages lead downloads by a wide margin (table 3.1 and the earlier note). Exact has the opposite position: a new language (Contract) that no model was trained on. Expo answers that with in-repo agent docs (`docs/contract-for-agents.md`, `llms.txt`) and a compiler that "teaches back". https://github.com/expo/exact ; https://exact.expo.dev/llms.txt

## Verdict (analysis)

**Keep TanStack.** Nothing in December 2026 beats it for school-os. TanStack Start is now stable, Router ships weekly, and Router's typed search params and automatic route splitting fit role-gated modules better than React Router 8, the runner-up. Solid and Svelte are faster to start (about 5–10 KB vs 51 KB compressed, and roughly 50–60 ms vs 229 ms first paint in js-framework-benchmark). But school-os depends on DOM React widgets (TanStack Table, Base UI, Tiptap, PDF.js) and on agents knowing the stack well. React's start-up cost is paid once and then served from cache, while a framework switch would cost the widgets and the training data. Measure the real start-up cost on a cheap Chromebook in the first prototype.

**Path to phone apps with the same UI:** (1) ship the installable web app for everyone; (2) when the school wants store apps, or parents cannot manage Add to Home Screen on iPhone, wrap the same build in **Capacitor 9** with native push and local files; (3) only if a phone screen must feel fully native, use Expo DOM components or a native rewrite for that screen alone. Do not start with React Native, Lynx, Flutter or Tauri mobile: each needs a second UI or offers less than Capacitor.

**Where Expo Exact fits: later, maybe, as a separate phone client. Not now.** It is impressive and built for agent workflows, with RTL work and real native views. But it replaces React with a new UI language, cannot use school-os's React widgets, has no release, and its main dev setup targets a Mac. Watch for: a tagged release or packaged CLI, an API stability promise, a React/JSX layer (or a firm "never"), TalkBack verification, data-grid and rich-text support, and Windows-friendly builds. If those land, prototype the parent home screen in Exact against the school-os API and compare it with the Capacitor build on a cheap Android phone.
