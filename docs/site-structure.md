# Site structure (`apps/site`)

The public website: a landing page and information pages for school boards and principals ([#441](https://github.com/Today20092/school-os/issues/441), [#457](https://github.com/Today20092/school-os/issues/457)). Read this before you add, move or share a component in `apps/site`. The help site (`apps/help`) is Starlight and keeps Starlight's own structure.

Every page reads the same way: a **page** picks a **layout** and lists **sections**; sections are built from **components**.

## Folders

| Folder | Holds |
| --- | --- |
| `src/pages/` | Routes only. A page sets its title and lists its sections in order. Aim for under 80 lines. |
| `src/layouts/` | `BaseLayout.astro`: `<html>`, `<head>`, global CSS, skip link, header, `<main id="main">` and footer. Other layouts wrap it. |
| `src/components/layout/` | Parts of the page frame: `Header`, `Footer`, `SeoHead`, `ThemeBoot`. |
| `src/components/sections/` | One page band each, named by content (`Hero`). A band you would move or delete as one unit, even if used once. |
| `src/components/ui/` | Small pieces used in more than one section: `Section` (anchor, heading, width and rhythm) and `Screenshot` (phone, desktop and dark shots with sizes that keep the page still). Add one at the third real use, or sooner when accessibility must stay identical. |
| `src/data/` | `site.ts`: every outside address (help, demo, GitHub, Discussions, licence) and the navigation, so a rename or new domain is a one-line change. `roles.ts`: the four role screens, their alt text and the person each "Try as a" link opens the demo as. `changes.ts`: reads merged pull requests from `git log` at build time for the What's new page: `feat` titles show as New, `fix` and `perf` as Updated, and only those that change the app. A shallow clone shows fewer weeks, so build a deploy from full history. |
| `src/styles/global.css` | Tailwind, the app's fonts and tokens from `@school-os/ui`, and base styles. |
| `public/` | Files copied as they are: favicons (copies of `brand/` files, as in `apps/web/public`). |

Create a folder only when it has something to hold.

## Imports

| From | May import |
| --- | --- |
| `pages` | anything below |
| `layouts` | `components/layout`, `components/ui`, `data`, `styles` |
| `components/layout`, `components/sections` | own folder, `components/ui`, `data`, `@school-os/ui` |
| `components/ui` | own folder, `@school-os/ui` |
| `data` | nothing with markup |

Nothing imports from `pages/`. Use the alias `@/*` for `src/*` across folders and `./` for siblings.

## Rules

- **Components come from the app.** Import `@school-os/ui` components (shadcn on UI SDK) and render them with no `client:` directive, so they become plain HTML. Only the theme switch (`ThemeToggle`, `client:idle`) and a phone menu, if one is ever needed, load in the browser. For a link styled as a button, put `buttonVariants(...)` on an `<a>`.
- **List every `@school-os/ui` component the site renders** in the `@source` line in `src/styles/global.css`, or its classes are missing from the CSS. Listing the whole components folder makes the CSS about four times bigger.
- **Colours are tokens only.** Use semantic utilities (`bg-paper`, `text-muted-foreground`, `bg-primary`); never `dark:` colour variants or raw colours (`pnpm check:ui`). The page background is `paper`: warm paper in light, the app's background in dark.
- **The logo keeps its colours.** `brand/svg/horizontal-sunlit.svg` in light and `horizontal-reverse.svg` in dark; never recolour it.
- **Theme.** `ThemeBoot` runs before first paint and stores the choice under Starlight's key, `starlight-theme`, so it carries between the site and the help. It also provides `window.__theme`, which `ThemeToggle` uses.
- **Screenshots** come from `docs/images/screenshots/` (`pnpm screenshots`, the fake school), always through `components/ui/Screenshot.astro`, with the README's alt text.
- **Sections are separated by space and 2px ink rules, not colour bands or cards.** The landing page's structure and its direction are in `apps/site/.impeccable/surfaces/apps-site.md`.
- **Show it, don't write it.** Prefer a diagram, an icon or a table to a paragraph. Build diagrams in the page from HTML, `lucide-react` icons and inline SVG with token classes (`stroke-primary`, `fill-none`), so they follow the theme and stay text a screen reader can read; give each one a short `sr-only` summary of what it shows. Don't add image files for diagrams.
- **Copy** follows the plain-writing rules. Make no claims beyond `PRODUCT.md` "Evidence on Hand".
- **Logical directions** (`ms-`, `pe-`, `start-`, `end-`), not left and right, so Arabic can come later.

## Commands

- `pnpm --filter @school-os/site dev`: the site on port 4321, on all interfaces.
- `pnpm --filter @school-os/site build`: type check (`astro sync && tsc`, like `apps/help`; `astro check` doesn't support TypeScript 7) and build. The root `pnpm build` runs it, so CI does too.
- `pnpm --filter @school-os/site test`: builds, then checks every page in `dist/` with Playwright and axe-core (`e2e/accessibility.e2e.ts`) in light and dark at 375, 768, 1024 and 1440 px: WCAG 2.2 A/AA findings, sideways scroll, and the `dark` class on `<html>` in a dark run. New pages are picked up from `dist/`. CI runs it on pull requests that touch `apps/site` or `packages/ui`. `playwright test` alone reuses the last build.
- `pnpm --filter @school-os/site run deploy`: builds and uploads `dist/` to the `school-os-site` Worker (static assets only, no Worker script) at <https://school-os-site.ayoub-abedrabbo.workers.dev>. Needs `wrangler login`, and `CLOUDFLARE_ACCOUNT_ID` when the login can see more than one account. You rarely need it: `.github/workflows/deploy-site.yml` runs it after every push to `main`, with the repository secrets `CLOUDFLARE_API_TOKEN` (a token with the Workers Scripts: Edit permission) and `CLOUDFLARE_ACCOUNT_ID`.

## Deviations from the usual Astro layout

- No ESLint import-boundary rule: the repo lints with oxlint, which doesn't check import direction in `.astro` files. Review imports against the table above.
- `oxfmt` doesn't format `.astro` files; keep the style of the files around you.
