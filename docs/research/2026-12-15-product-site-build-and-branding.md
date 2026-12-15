# How should the product site be built, and how do the site and the help site get the app's look?

Question: [#441](https://github.com/Today20092/school-os/issues/441) adds a product website, `apps/site` (plain Astro, no Starlight), beside the Starlight help in `apps/help` ([#29](https://github.com/Today20092/school-os/issues/29)). Both should look like the app: the same logo, colours, fonts, and light and dark themes. (1) How does `apps/site` reuse the app's tokens and logo? (2) How does Starlight 0.43 take the same colours, fonts and logo? (3) What folder structure fits the landing page, and how do copy from `docs/` and the fake-school screenshots get in? (4) How does theme switching work on a static site, and do `check:ui` and `check:rtl` cover the new app? (5) Which accessibility checks and WCAG 2.2 AA points matter most for this page? (6) How is it wired into `pnpm check`, `pnpm build`, CI and Cloudflare?

This follows [Product site and help structure](2026-12-15-product-site-and-help-structure.md), which settled two Astro projects in this repo, help at `/help/` on Cloudflare Workers static assets, and English only at launch. #441 settled the seven landing-page sections and "Done means".

Local files read: `packages/ui/package.json`, `packages/ui/src/styles/{tokens,globals}.css`, `packages/ui/src/components/meadow.tsx`, `packages/ui/src/components/theme-toggle.tsx`, `packages/ui/src/hooks/use-theme.ts`, `apps/web/index.html`, `apps/help/{package.json,astro.config.mjs,tsconfig.json}`, the installed Starlight 0.43.2 under `apps/help/node_modules/@astrojs/starlight/dist`, `brand/README.md`, `brand/palette.json`, `docs/design-system.md`, root `package.json`, `.github/workflows/ci.yml`, `.github/CODEOWNERS`, `scripts/check-raw-colors.mjs`, `scripts/check-contrast.mjs`, `scripts/check-logical-direction.mjs`, `apps/web/e2e/layout.e2e.ts`, `README.md`, and the `site-structure`, `web-design-system` and `web-ui-accessibility` skill references.

Not verified:

- **Nothing here was built.** No `apps/site` exists yet. Every config in this note is assembled from docs and source, not run.
- **Importing `tokens.css` without Tailwind (in `apps/help`).** The file holds a Tailwind `@theme inline` block (`tokens.css:155`). Browsers drop unknown at-rules, but whether Astro's CSS pipeline passes it through without a warning or error was not tested.
- **Logo and screenshot imports from outside the project.** Starlight imports `logo.light`/`logo.dark` through Vite's `resolveId` (`dist/integrations/vite-virtual-modules.js:57`), and Vite allows files up to the workspace root, so `../../brand/svg/...` should resolve. Astro's docs say `<Image />` optimizes "local images located within the `src/` folder"; whether it also optimizes an image imported from `docs/images/` was not tested.
- **The `.dark` mirror script for Starlight (§2).** Assembled from Starlight's source; not run.
- **pnpm peer warnings.** `@school-os/ui` lists `react`, `react-dom` and `react-i18next` as peers. Whether pnpm 11 warns or fails when `apps/site` depends on the package without them was not checked.
- **Workers Builds in a pnpm monorepo.** Root directory and watch paths are documented; whether its install step runs `pnpm install` at the repo root for a subfolder Worker was not checked.
- **`@astrojs/check` with TypeScript 7.** Its peer range is `typescript ^5.0.0 || ^6.0.0` (npm, 2026-12-15); the repo uses `~7.0.2`. The `site-structure` skill notes that TypeScript 7.0.2 broke `astro check` on 2026-11-24. Not re-tested.

## Answer

1. **Tokens: Tailwind v4 in `apps/site` plus the app's own `tokens.css`, imported through a new `@school-os/ui` export.** Today the package exports only `./globals.css` (`packages/ui/package.json:7`), which also pulls in shadcn's CSS, `tw-animate-css`, and `@source` lines that scan every app and module (`globals.css:1–15`), so the site would ship CSS for the whole app. Add two CSS exports, `./tokens.css` and a new `./fonts.css` (the three Fontsource imports moved out of `globals.css`), and let `globals.css` import them too. The site's `global.css` is then `@import "tailwindcss"`, the two exports, and the same `@custom-variant dark` line. CSS imports carry no JavaScript, so nothing from React loads. Use the brand SVGs directly from `brand/svg` (Astro SVG components or `<img>`), the same files `MeadowLogo` uses. Don't use the React components from `packages/ui` on the site: the only interactive part is the theme switch, and a React island for it would add React, UI SDK and lucide to an otherwise script-free page.
2. **Help: plain `customCss`, not `@astrojs/starlight-tailwind`.** Starlight's colours are `--sl-color-*` variables in `@layer starlight.base`, dark by default on `:root` and light on `:root[data-theme='light']` (installed `props.css:1–165`). Unlayered `customCss` overrides them. One small `brand.css` imports `@school-os/ui/tokens.css` and maps Starlight's names onto our semantic tokens (`--sl-color-accent: var(--primary)`, `--sl-color-black: var(--background)`, …). The catch: our dark values sit under `.dark` (`tokens.css:105`), and Starlight sets `data-theme` instead. A five-line inline script (Starlight's `head` option) that mirrors `data-theme="dark"` onto the `.dark` class fixes that without touching the sensitive check scripts. `@astrojs/starlight-tailwind` 5.0.0 does support Tailwind 4 and Starlight ≥0.38. But it maps Starlight onto 11-step accent and grey scales, and our tokens have no scales, so it adds a layer without removing one. Logo: `logo: { light: horizontal-sunlit.svg, dark: horizontal-reverse.svg, replacesTitle: true }`. Link back to the site with a sidebar link, or by overriding `SiteTitle`.
3. **Structure: one page, seven section components, one layout, two data files.** Follow the site-structure standard (tree in §3). Don't render `docs/*.md` on the landing page. Astro's `glob()` loader can read `../../docs` ("from anywhere on the filesystem"), but those files are long reference pages without frontmatter, and their relative links would break. Write short, stable summaries on the site and link each one to its home in `docs/`. That is how #441's "link to or read from its one home" works without copying values that change. Import the README screenshots from `docs/images/screenshots/` and reuse their README alt text.
4. **Theme: copy the app's boot script into an `is:inline` `ThemeBoot.astro`, and use a plain Astro three-button switch.** The script is already the standard one (`apps/web/index.html:14–51`). Store the choice under Starlight's key, `starlight-theme`, rather than the app's `theme`. Site and help share an origin, so one choice then carries across both; the app runs on each school's own host and can't share it anyway. `check:ui`'s raw-colour scan already covers `apps/site` and `.astro` files (`check-raw-colors.mjs:21`, `package.json:23`). The contrast check covers the site for free as long as it uses only tokens. `check:rtl` does not cover `.astro` files or `apps/site` (`check-logical-direction.mjs:19`, `package.json:30`). That doesn't matter while the site is English only, but use logical classes from the start.
5. **Accessibility: reuse the app's Playwright + axe setup (`@axe-core/playwright` 4.14.1, `apps/web/e2e/layout.e2e.ts:76–95`) in a small `apps/site` test.** Run it against `astro preview` at 375, 768, 1024 and 1440 px in light and dark, and fail on serious and critical findings, as CI already does for the app. Add a manual keyboard, 200 % zoom and screen-reader pass. `pnpm verify:screen` is for signed-in app screens and does not fit. The WCAG points that matter most here are 1.1.1 (screenshot alt text), 1.4.10 (reflow at 320 px), 2.5.8 (24 × 24 px targets, mainly the theme switch and the nav), 2.4.11 (sticky header must not hide focus), 1.4.1 (underline links in text), 2.4.1 (skip link) and 3.2.3/3.2.6 (the same navigation and help link on the site and the help site).
6. **Plumbing: add `@school-os/site` to the root `build` script, and make its `build` run `astro check && astro build`.** CI's `pnpm build` (`ci.yml:54`) then covers it without editing `.github/`. Note that `.github/**`, `/scripts/check-*` and `tsconfig*.json` (any folder, so `apps/site/tsconfig.json` too) are in CODEOWNERS (`CODEOWNERS:9–12`), so that pull request needs the owner's `human-approved` label. `oxlint` 1.97 lints `.astro` frontmatter; `oxfmt` 0.82 skips `.astro` files (tested on a scratch file). Deploy with a `wrangler.jsonc` that has only `assets.directory: "./dist"` and `not_found_handling: "404-page"`. Set `site` to the `workers.dev` address now and change that one line when the domain exists. Leave `base` unset on the site, and use `trailingSlash: "always"` to match Astro's default directory output and Cloudflare's `auto-trailing-slash`.

## 1. Shared brand and tokens

### What the app has

- `tokens.css` is "the only file allowed to hold raw colours". Tier 1 primitives (`--neutral-*`, `--brand-*`, …) are followed by tier 2 semantic tokens, light in `:root` and dark in `.dark`, and then a Tailwind `@theme inline` block that exposes them as utilities (`packages/ui/src/styles/tokens.css:1–6, 52–54, 104–105, 154–210`). The default accent is `--brand-hue: 47`, "Meadow's Sunlit Apricot" (`tokens.css:25`).
- `globals.css` imports `tailwindcss`, `tw-animate-css`, `shadcn/tailwind.css`, three Fontsource packages, `tokens.css` and `typeset.css`. It declares `@custom-variant dark (&:where(.dark, .dark *))` and `@source "../../../../apps"` and `"../../../../modules"` (`globals.css:1–15`). Only Rubik's Latin 700 files load (`globals.css:6–8`).
- `@school-os/ui` exports `./globals.css`, `./lib/*`, `./components/*` and `./hooks/*`; there is no export for `tokens.css` or the fonts (`packages/ui/package.json:6–11`). The fonts are dependencies of the UI package (`package.json:16–18`).
- The app loads it with one line, `import "@school-os/ui/globals.css"` (`apps/web/src/main.tsx:1`). Its favicon and icons are copies of `brand/` files in `apps/web/public` (`apps/web/index.html:9–12`, `docs/design-system.md` "Product identity and school identity").
- `MeadowLogo` points at `brand/svg/horizontal-sunlit.svg` (light) and `horizontal-reverse.svg` (dark), and the logo is never recoloured (`packages/ui/src/components/meadow.tsx:8–9`, `docs/design-system.md` "Product identity").
- The brand type is Rubik 700 for headings, and Geist 400/500/600 for body, labels and buttons (`brand/README.md` "Typography", `docs/design-system.md` "Type").
- The brand palette includes `paper #FFF8EE` as a "warm canvas" (`brand/palette.json`, `brand/README.md`). The app's `--background` is pure white (`neutral-0`, `tokens.css:56`), so the tokens do not carry paper.

### What Astro and Tailwind offer

- Astro supports Tailwind 4 "through a Vite plugin"; `astro add tailwind` installs `@tailwindcss/vite` and a `global.css` with `@import "tailwindcss"`, imported from a layout (https://docs.astro.build/en/guides/styling/#tailwind).
- Astro imports SVG files as components and inlines them (since 5.7) (https://docs.astro.build/en/guides/images/#svg-components).
- Vite's `server.fs.allow` "defaults to the workspace root", which it finds by searching up from the project (https://vite.dev/config/server-options). So files in `brand/` and `docs/` are reachable from `apps/site`.
- Astro components and SVG components cannot be used inside framework components, and an island "must contain only valid code for its own framework" (https://docs.astro.build/en/guides/images/#images-in-ui-framework-components). Using `packages/ui`'s React components means adding `@astrojs/react` and shipping React to the browser for each `client:*` island.

### Options

| | A. Import `globals.css` | B. New `tokens.css` + `fonts.css` exports, site has its own `global.css` | C. Copy the values into plain CSS in `apps/site` |
|---|---|---|---|
| Same values as the app | Yes | Yes | No: a second copy that drifts, and `check:ui` would flag the raw colours |
| CSS shipped | Utilities for every class in `apps/` and `modules/` (the `@source` lines), plus shadcn and animation CSS | Only the classes the site uses | Smallest |
| JS shipped | None | None | None |
| Change to `packages/ui` | None | Two export lines, and move three `@import`s from `globals.css` to `fonts.css` | None |
| Rule fit | Breaks nothing, but the `@source` scan makes the site's CSS depend on app code (analysis) | Fits "import through `exports`" (`AGENTS.md`) | Breaks "tokens live in one file" |

**Choose B.** The site's stylesheet becomes:

```css
@import "tailwindcss";
@import "@school-os/ui/fonts.css";
@import "@school-os/ui/tokens.css";
@custom-variant dark (&:where(.dark, .dark *)); /* design-system-allow: defines the dark variant itself */
```

`apps/site` lists `@school-os/ui: workspace:*` only for these CSS files. CSS imports bring in no React code (analysis), but see "Not verified" for peer warnings.

### Should the site reuse the React components?

No (analysis). The landing page is static text, images and links. The only state is the theme choice. `ThemeToggle` needs React, `@ui-sdk/react` (through `ToggleGroup`) and `lucide-react` (`theme-toggle.tsx:1–4`), plus `useTheme`, which reads `window.__theme` from the boot script (`use-theme.ts:11–16`). A plain Astro button group with `aria-pressed` does the same job in about 20 lines with no framework (`web-design-system/references/theme-switching.md` "Toggle"). For buttons and links, copy the two `buttonVariants` class strings you need (primary and outline) rather than importing `button.tsx`, which imports React and UI SDK at module level (`button.tsx:1–5`). Revisit when the demo or a form needs real interaction.

## 2. Starlight theming

### What Starlight 0.43.2 does (installed source)

- Colours are CSS variables inside `@layer starlight.base` (`dist/style/props.css:1`, `layers.css`). **Dark is the default** on `:root` (`--sl-color-black` is the page background, `--sl-color-white` the strongest text, `--sl-color-gray-1…6`, `--sl-color-accent-low/accent/accent-high`, `--sl-color-text`, `--sl-color-text-accent`, `--sl-color-bg-nav`, `--sl-color-bg-sidebar`, …). **Light** values are on `:root[data-theme='light']` (`props.css:2–51, 123–165`). The font is `--sl-font` (`props.css:92–98`).
- Theme switching: an inline `ThemeProvider` sets `document.documentElement.dataset.theme` to `light` or `dark` before paint, from `localStorage['starlight-theme']` or the system setting (`dist/components/ThemeProvider.astro`). `ThemeSelect` stores `light`, `dark` or `''` (auto) under the same key and updates `data-theme` live (`dist/components/ThemeSelect.astro:45–80`).
- `customCss` takes local files and npm CSS such as `'@fontsource/roboto'` (https://starlight.astro.build/reference/configuration/#customcss). Starlight's own CSS is layered, so unlayered custom CSS wins (CSS cascade layers; analysis).
- Logo: `logo.src`, or `logo.light` plus `logo.dark`, with `replacesTitle` to hide the title text visually but keep it for screen readers (https://starlight.astro.build/guides/customization/#add-your-logo; schema in `dist/schemas/logo.js`).
- Components can be overridden by name, including `ThemeProvider`, `ThemeSelect`, `SiteTitle`, `Header` and `SocialIcons` (`dist/schemas/components.js:6–15`).
- Fonts: set `--sl-font` in custom CSS, and load Fontsource files through `customCss` (https://starlight.astro.build/guides/customization/#custom-fonts).

### `@astrojs/starlight-tailwind`

- It exists. Version 5.0.0 has peers `@astrojs/starlight >=0.38.0` and `tailwindcss ^4.0.0` (npm, 2026-12-15), so it supports Starlight 0.43 and Tailwind 4. Starlight's guide sets it up with `@tailwindcss/vite` and a three-line `global.css` in `customCss` (https://starlight.astro.build/guides/css-and-tailwind/#tailwind-css).
- What it does (from its `tailwind.css`): it sets `@custom-variant dark` on `[data-theme=dark]`, defines `--color-accent-50…950` and `--color-gray-50…950` scales, and maps each `--sl-color-*` onto a step of those scales, in both themes.
- Fit for us (analysis): our tokens are semantic pairs with two brand steps, not 11-step scales, so we would have to invent scales just to feed it. The help pages are Markdown with no Tailwind classes. It adds a dependency and a build step and removes nothing.

### Mapping Starlight onto our tokens (analysis)

One file, `apps/help/src/styles/brand.css`, listed in `customCss` after `@school-os/ui/fonts.css` and `@school-os/ui/tokens.css`:

```css
:root {
  --sl-font: "Geist Variable", "Noto Sans Arabic Variable", sans-serif;
  --sl-color-black: var(--background);
  --sl-color-white: var(--foreground);
  --sl-color-text: var(--foreground);
  --sl-color-gray-2: var(--muted-foreground);
  --sl-color-gray-5: var(--border);
  --sl-color-gray-6: var(--muted);
  --sl-color-accent: var(--primary);
  --sl-color-text-accent: var(--primary);
  --sl-color-accent-low: var(--accent);
  --sl-color-accent-high: var(--primary);
  /* …the rest of gray-1…7 and bg-nav/bg-sidebar onto background, card, muted, border */
}
:is(h1, h2, h3) { font-family: "Rubik", var(--sl-font); font-weight: 700; }
```

- Use one `:root` block, not a light and a dark one. The semantic tokens already change with `.dark`, so the mapping needs no theme selectors and no primitives.
- `--font-sans` exists only inside Tailwind's `@theme inline`, so help must spell out the font stack (above).
- **The gap:** `.dark` never appears on Starlight's `<html>`. The smallest fix is an inline script through Starlight's `head` option that copies `data-theme` to the class, and keeps it in step:

  ```js
  const root = document.documentElement;
  const sync = () => root.classList.toggle("dark", root.dataset.theme === "dark");
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  sync();
  ```

  The alternative is to change `tokens.css`'s dark selector to `:is(.dark, [data-theme="dark"])`. But `check-contrast.mjs` finds the dark block with the regex `\.dark\s*\{` (`scripts/check-contrast.mjs:30`), so the contrast check would silently stop testing dark mode. Fixing that means editing a `/scripts/check-*` file, which needs the owner's label. The script keeps all of that untouched.
- Starlight-only pairs (text on `bg-nav`, inline code background) are not in `check-contrast.mjs`. If each one maps to an existing token pair, the token check covers them; otherwise only axe on the rendered pages does (§5).

### Logo, favicon and the way back to the site

- `logo: { light: "../../brand/svg/horizontal-sunlit.svg", dark: "../../brand/svg/horizontal-reverse.svg", alt: "school-os help", replacesTitle: true }`. These are the same pair `MeadowLogo` uses. See "Not verified" for out-of-project paths; the fallback is a copy in `apps/help/src/assets/`.
- Favicon: Starlight's `favicon` option, pointing at a copy of `brand/svg/symbol-sunlit.svg` in `apps/help/public/`, as the app does in `apps/web/public` (analysis).
- Back to the site: the cheapest is a sidebar entry `{ label: "school-os home", link: "<site URL>" }`; Starlight sidebars accept links. A header link needs a `SiteTitle` or `Header` override. Use the same link text and position on the site's header ("Help") and the help's header ("school-os home"), so WCAG 3.2.3 and 3.2.6 hold across both (analysis).

## 3. Site structure

### Rules applied

From `site-structure/references/standard.md`: page → layout → section → component; `src/pages` routes only; `layouts/BaseLayout.astro` owns `<html>`, `<head>`, global CSS, header, footer and `<main>`; `components/layout`, `components/sections`, `components/ui`; `data/*.ts` for the site name, URLs and navigation; "Copy used by one section" stays in that section's markup; a shared component at "the third real use, or sooner when behavior or accessibility must stay identical"; alias `@/*` → `src/*`; "`.astro` with a small `<script>` by default". For a landing page: "Add a `links` collection. Usually skip `features/`, topic folders". `new-project.md` adds `site`, a head/SEO component, a custom 404 and a type-check script from the start.

### Proposed tree (analysis)

```text
apps/site/
  package.json            @school-os/site: dev, build ("astro check && astro build"), preview, test
  astro.config.mjs        site, trailingSlash, Tailwind Vite plugin
  tsconfig.json           extends astro/tsconfigs/strict, paths @/* → src/*  (CODEOWNERS: needs owner label)
  wrangler.jsonc          assets only (§6)
  public/                 favicon.ico, icon.svg, apple-touch-icon.png (copied from brand/, as apps/web/public)
  src/
    pages/
      index.astro         BaseLayout + the seven sections in #441's order
      404.astro
    layouts/
      BaseLayout.astro    lang="en", ThemeBoot, SeoHead, skip link, Header, <main id="main">, Footer
    components/
      layout/             Header.astro, Footer.astro, SeoHead.astro, ThemeBoot.astro
      sections/           Hero, Problem, RoleScreens, Features, Status, PrivacyOpenSource, Contact (.astro)
      ui/                 Section.astro (width, rhythm, aria-labelledby), Screenshot.astro, ThemeSwitch.astro
    data/
      site.ts             name, helpUrl, repoUrl, contact email, Discussions URL, docs links
      roles.ts            teacher/parent/student/principal: screenshot import, alt, caption
    styles/
      global.css          the four lines in §1
```

- `Section.astro` is used seven times, so it is shared from the start. `Screenshot.astro` is used in the hero and four times in RoleScreens, and its alt text, sizes and lazy loading must stay the same, so it is shared too.
- No `content/` and no `content.config.ts` at launch: there is no repeated prose yet.
- `ThemeBoot.astro` holds the only raw colours outside `tokens.css` (`theme-color` metas), each with a `design-system-allow` comment, as `apps/web/index.html:18` does.

### Copy from `docs/` (analysis on documented behaviour)

- `glob()` "creates entries from directories of files from anywhere on the filesystem", and `base` is "a relative path or URL" (https://docs.astro.build/en/reference/content-loader-reference/#glob-loader). So `glob({ pattern: "roadmap.md", base: "../../docs" })` is allowed.
- But the target files are long reference documents: `docs/features.md` has more than 30 headings, `docs/roadmap.md` lists each stage's contents and "done means", and `docs/privacy.md` has retention and breach plans. None has frontmatter. Their links are relative to `docs/` (for example `](releasing.md)`), so they break when rendered under the site's URLs.
- So: each section writes two or three plain sentences that change rarely ("school-os is in alpha and runs on made-up data only"), and links to the full page in `docs/` on GitHub for anything that changes (the stage list, the feature list, the privacy rules). That follows #441's "do not restate values that change" with no loader. Use a `glob()` collection only if a later page renders a whole doc, such as a `/privacy/` page, and then rewrite its relative links.
- Keep every GitHub URL in `data/site.ts`, so a repository rename is a one-line change.

### Screenshots

- The four role screens and the hero already exist at 1440 × 900: `docs/images/screenshots/{teacher-home,teacher-gradebook,parent-grades,student-home,principal-home}.png`, with full alt text in `README.md:21, 42, 47, 54, 59`.
- Import them in `data/roles.ts` with relative paths and render them with `<Picture>`. If Astro will not optimize images outside `src/` (see "Not verified"), fall back to plain `<img>` with `width`/`height` from the import, or a `public/` copy made by a build script.
- They come from the fake school, so they meet the "fake data only" rule. The site never imports `packages/fake-data` (#305).
- On phones, a 1440-wide screenshot shrunk to 343 px is unreadable. Show a crop on narrow screens (`<picture>` with a `media` source) or a phone-width capture (analysis; Refactoring UI point in `web-ui-accessibility/references/sections-layouts.md`). `verify:screen` already takes `--viewport phone --screenshot <file>` (`scripts/verify-screen.mjs:11–15`), so phone captures can come from the same fake school.

## 4. Theme switching and design-system checks on a static site

### Theme

- The app's boot script already does what the `web-design-system` skill asks: it runs before paint, sets `.dark` and `color-scheme`, keeps the choice in `localStorage` with System as no stored value, updates `theme-color`, and suppresses transitions during a switch (`apps/web/index.html:14–51`; `theme-switching.md` "Behaviour"). Copy it into `ThemeBoot.astro` as `<script is:inline>`, which "leaves the script unbundled so it runs synchronously" (`theme-switching.md`).
- **Storage key.** The app uses `theme` with values `light`/`dark`. Starlight uses `starlight-theme` with `light`/`dark`/`''` (installed `ThemeSelect.astro:47–62`). Site and help are on one origin, so they share `localStorage`; the app is on each school's host and never does. If the site's script reads and writes `starlight-theme`, a reader who picks Dark on the site gets Dark in the help (analysis). The script stays the same apart from the key.
- No view transitions at launch (one page), so the `astro:after-swap` re-apply step is not needed (`theme-switching.md` "Astro view transitions").
- Assert the theme is really applied before any dark-mode axe run, or the run silently tests the light theme (`web-design-system/references/guardrails.md` "The false-pass trap").

### Layout primitives

- `layout-primitives.md` asks for `Container`, `Section`, `PageHeader`, `Stack` and `Cluster` when a pattern repeats. On a single landing page only `Section` (with a container inside it) repeats enough; the others stay as utility classes until a second page exists (analysis, deletion test from `AGENTS.md`).
- Colour comes only from semantic utilities (`bg-muted`, `text-muted-foreground`), never `dark:` variants (`docs/design-system.md` "Forbidden").

### Do the existing checks cover `apps/site`?

| Check | Covers `apps/site` today? | Evidence |
|---|---|---|
| Raw colours, `dark:` and `.dark` outside tokens | **Yes.** It scans `apps`, and `.astro` is in its extension list | `package.json:23`; `check-raw-colors.mjs:21–22` |
| Token contrast, both themes, every hue | **Yes, for tokens.** The site adds no tokens. Images and Starlight-only pairs are not covered | `package.json:23`; `check-contrast.mjs:29–30` |
| Physical left/right (`check:rtl`) | **No.** Its paths are `apps/web/src modules packages/ui/src`, and it reads only `.ts`, `.tsx` and `.css` | `package.json:30`; `check-logical-direction.mjs:19` |
| Primitive tokens outside `tokens.css` | No check exists. `guardrails.md` suggests one | `guardrails.md` "Raw-color check" |

For `check:rtl`: adding `apps/site/src` to the script's arguments in `package.json` covers the site's `.css`. Covering `.astro` class strings needs the extension regex in `scripts/check-logical-direction.mjs` changed, which is a CODEOWNERS path. Do it when Arabic comes to the site; until then, write `ms-`/`me-`/`ps-`/`pe-`/`text-start` anyway.

## 5. Accessibility and the landing-page sections

### Tools that fit

- The repo already runs Playwright with `@axe-core/playwright` 4.14.1 (`apps/web/package.json:41–42`). `layout.e2e.ts` checks "every route at 375, 768, 1024 and 1440 px … no sideways scroll … no serious or critical axe-core findings", light then dark (`ci.yml:105–106`, `layout.e2e.ts:76–95, 250`).
- For the site: one Playwright spec in `apps/site` against `astro preview` of the built `dist`. Test the one page at those four widths, light and dark (asserting `.dark` first), and add reduced motion and `forcedColors: 'active'` smoke runs. Use the same "serious or critical fails" rule and tag the WCAG 2.2 A/AA rule sets (`web-ui-accessibility/references/testing.md` "Layers"). Copy the `blockingAxe` helper; it is about 20 lines.
- `pnpm verify:screen` starts `dev:agent` with the server and PostgreSQL and signs in as a fake person (`scripts/verify-screen.mjs:1–3, 47–60`). It is for app screens and does not fit a static site.
- Manual pass before launch: keyboard only, 200 % zoom, 320 px, NVDA on the page, and Accessibility Insights FastPass. Check the 2.2 additions it does not cover by hand (`testing.md` "Manual pass").
- Running the new spec in CI means a new step or job in `.github/workflows/ci.yml`, a CODEOWNERS path.

### WCAG 2.2 AA points that matter most here (analysis, with the criterion)

| Section or part | Point | Criterion |
|---|---|---|
| Hero and role screenshots | Each screenshot gets alt text that says what it shows; reuse the README alts. The meaning must also be in the visible text next to it, because the image holds text a screen reader cannot read | 1.1.1 (https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) |
| Whole page, phone | Works at 320 CSS px with only vertical scrolling: "320 CSS pixels is equivalent to a starting viewport width of 1280 CSS pixels wide at 400% zoom" | 1.4.10 (https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) |
| Theme switch, header and footer links | Targets "at least 24 by 24 CSS pixels", or spaced so 24 px circles don't overlap; 44 px for the main actions is better | 2.5.8 (https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) |
| Sticky header (if any) | A focused link is "not entirely hidden" by it; set `scroll-padding-top` | 2.4.11 (https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html) |
| "See how it works" | An in-page link to `#roles`; the target section has a heading, so focus and reading order land there | 2.4.3, 2.4.4 |
| Links inside sentences (privacy, roadmap) | Underlined, not marked by colour only | 1.4.1, failure F73 |
| Text and controls | 4.5:1 text and 3:1 borders and focus ring are proven for tokens by `check:ui`; axe checks the rendered page in both themes | 1.4.3, 1.4.11 |
| Page frame | `lang="en"`, skip link to `<main id="main">`, one `h1` in the hero and an `h2` per section, landmarks | 3.1.1, 2.4.1, 1.3.1 |
| Site and help | Same navigation order, and the help and contact links in the same place on both | 3.2.3, 3.2.6 |
| Animation | Decorative petals stay still with `prefers-reduced-motion`; no autoplay | 2.2.2 (`docs/design-system.md` "MeadowLoader … stays still with reduced motion") |

Phone and Chromebook: the four CI widths already include 375 (phone) and 1024 and 1440 (Chromebook range). The Chromebook's exact common width was not checked.

## 6. Build, CI and deploy plumbing

### How `apps/help` is wired today

- Root `build` is `pnpm --filter @school-os/web --filter @school-os/help build` (`package.json:10`).
- CI's `test` job runs `pnpm check`, then `pnpm --filter @school-os/help typecheck` (`astro sync && tsc --noEmit`), then `pnpm build` (`ci.yml:49–54`; `apps/help/package.json`).
- Root `tsc` does not include `apps/help` or any future `apps/site` (`tsconfig.json:26–36`). Help's `tsc` checks `.ts` files only; plain `tsc` does not read `.astro` files.
- `oxlint` 1.97 reports problems in `.astro` frontmatter (tested: it flagged `debugger` in a scratch `.astro` file). `oxfmt` 0.82 does not format `.astro` files ("Expected at least one target file" on a scratch `.astro` file).
- CODEOWNERS holds `.oxlintrc.json`, `tsconfig*.json` (any folder), `/.github/**` and `/scripts/check-*` until the owner adds `human-approved` (`.github/CODEOWNERS:1–12`).

### What `apps/site` needs (analysis)

1. `package.json` with `"build": "astro check && astro build"`, and dev dependencies `astro` (match help's 7.4.x), `@tailwindcss/vite`, `tailwindcss`, `@astrojs/check`, `typescript@6` (because of `@astrojs/check`'s peer range; see "Not verified"), `wrangler`, and later `@playwright/test` and `@axe-core/playwright`.
2. Add `--filter @school-os/site` to the root `build` script. CI's existing `pnpm build` then type-checks and builds the site with no workflow change.
3. `astro check` covers `.astro` types; `oxlint` covers frontmatter; nothing formats `.astro` today. Accept that, or add Prettier with `prettier-plugin-astro` only for `apps/site` (a second formatter; not recommended now).
4. `apps/site/tsconfig.json` matches the CODEOWNERS pattern `tsconfig*.json`, so the first pull request needs the owner's label anyway.

### Cloudflare (Workers static assets, no script)

- A static Astro site needs no adapter: "If you want to use Astro as a static site generator, you do not need the Astro Cloudflare adapter" (https://developers.cloudflare.com/workers/framework-guides/web-apps/astro/).
- Config: set `assets.directory`, and optionally `not_found_handling` and `html_handling`. `404-page` serves "the nearest `404.html` … with a `404 Not Found` status". `html_handling` "defaults to `auto-trailing-slash`": folder index files are served with a trailing slash (https://developers.cloudflare.com/workers/static-assets/routing/static-site-generation/). "If your Worker will only contain assets and no Worker script", leave out `binding` (https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/).
- `apps/site/wrangler.jsonc`:

  ```jsonc
  {
    "$schema": "./node_modules/wrangler/config-schema.json",
    "name": "school-os-site",
    "compatibility_date": "2026-12-15",
    "assets": { "directory": "./dist", "not_found_handling": "404-page" }
  }
  ```

- `apps/help/wrangler.jsonc` is the same, plus `"base_path": "/help"` under `assets` and, once there is a domain, `"route": "<domain>/help/*"`. `base_path` needs Wrangler 4.148.0 or later; the current release is 4.173.1 (https://developers.cloudflare.com/workers/static-assets/routing/advanced/serving-a-subdirectory/; npm, 2026-12-15). On `workers.dev`, help with `base_path` is then reached at `https://<help-worker>.<account>.workers.dev/help/`. That URL matches its Astro `base`, so links work before the domain exists (analysis).
- **Wrangler or `cf`.** Cloudflare's docs now say "Use `cf` for new projects. In an existing project, use the CLI that the project already uses", and Astro's Cloudflare guide uses `cf` with `cloudflare.config.ts`. But `cf` "is in beta. Commands, configuration, and Build Output can change before the stable release" (https://developers.cloudflare.com/changelog/post/2026-09-28-cloudflare-cli-beta/, https://docs.astro.build/en/guides/deploy/cloudflare/). #441 already names Wrangler and `assets.base_path`. Stay on Wrangler; `cf migrate` converts later.
- Deploy: Workers Builds connected to the repository, one Worker per app with its root directory and watch paths (`apps/site/*`, `packages/ui/src/styles/*`, `brand/*`, `docs/images/*`). This needs no Cloudflare token in GitHub and no `.github/` change (https://developers.cloudflare.com/workers/ci-cd/builds/advanced-setups/#monorepos, cited in the previous note).

### Astro `site`, `base`, `trailingSlash`

- `site` sets the canonical URL and sitemap; `base` moves the whole project (previous note §2; https://docs.astro.build/en/reference/configuration-reference/#base).
- `build.format` defaults to `'directory'` (`/about/index.html`). Astro recommends `trailingSlash: 'always'` with it "to prevent inconsistencies with trailing slash behaviour in dev" (https://docs.astro.build/en/reference/configuration-reference/#buildformat). That matches Cloudflare's `auto-trailing-slash`.
- Site now: `site: "https://school-os-site.<account>.workers.dev"`, no `base`, `trailingSlash: "always"`. Later: change `site` to the domain; nothing else moves.
- Help now: `site` as its `workers.dev` address, `base: "/help"`. Later: `site` becomes the domain. The app's "?" link already reads `VITE_HELP_URL` (`apps/web/src/components/help-button.tsx:25`), so pointing the app at the public help is configuration, not code.
- `data/site.ts` holds `helpUrl`. It points at help's `workers.dev` URL until the domain exists, then at `/help/`.

## Recommendation for school-os

1. **Tailwind v4 in `apps/site`, with two new CSS exports from `@school-os/ui` (`tokens.css`, `fonts.css`) and no React.** The site's colours, fonts and dark mode are the app's own files, so `check:ui` proves them once for both. Trade-off: a small change to `packages/ui` (two export lines; move three imports out of `globals.css`), and the site can't use shadcn React components without adding islands later.
2. **Brand the help with one `brand.css` in `customCss`, plus a five-line `.dark` mirror script. Skip `@astrojs/starlight-tailwind`.** One token file drives the app, the site and the help. Trade-off: the mirror script is a small piece of glue, and Starlight-only colour pairs are proven only by axe, not by the token contrast script.
3. **Follow the site-structure tree in §3.** One page, seven section components, `Section` and `Screenshot` shared, `data/site.ts` and `data/roles.ts`, no content collection. Summaries on the site link to `docs/` instead of rendering it. Trade-off: the site's few summary sentences are a second place to update if a fact they state changes, so keep them to facts that change rarely.
4. **Copy the app's theme boot script, store the choice under `starlight-theme`, and use a plain Astro three-button switch.** The theme carries between site and help with no extra code. Trade-off: the site's key differs from the app's `theme` key, which only matters if the app is ever served on the same origin.
5. **Add a Playwright + axe spec for the site using the app's existing tools and widths. Build the site in CI through the root `build` script, and deploy both Workers with Wrangler and Workers Builds.** Trade-off: running the axe spec in CI and extending `check:rtl` to `.astro` both touch CODEOWNERS paths, so they wait for the owner's label. The first pull request needs it anyway for `apps/site/tsconfig.json`.

## Open for grilling

- **Warm "paper" canvas or the app's white?** `brand/palette.json` has `paper #FFF8EE`, and the brand README calls it the warm canvas, but the tokens use pure white. Matching the app means white. A paper background on the site would need a new token and contrast check.
- **One theme choice for site and help** (`starlight-theme` key), or keep each separate?
- **TypeScript 6 inside `apps/site` for `astro check`**, or skip `astro check` until it supports TypeScript 7 and rely on `astro build` alone?
- **Whether to run the site's axe spec in CI now** (a `.github` change) or only locally until launch.
- **Whether to show phone-width crops of the screenshots**, which means making new captures from the fake school.
- **Wrangler now, `cf` later**, or start on `cf` while it is in beta.
