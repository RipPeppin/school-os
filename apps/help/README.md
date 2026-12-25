# Help pages

The help site (#29), built with Starlight. One task per page, titled as the question people ask, in plain Markdown that the app's Help panel and later the in-app helper (#30) also read. Before you write or change a page, read [AGENTS.md](AGENTS.md): who reads these pages and how to write for them.

Run it with `pnpm --filter @school-os/help dev` (port 4321, on all interfaces). `pnpm build` builds it with the app. Search and Arabic right to left come from Starlight.

It is live at https://school-os-help.ayoub-abedrabbo.workers.dev, a static-assets Worker (`wrangler.jsonc`); deploy with `pnpm --filter @school-os/help run deploy`. The colours, fonts and logo come from the app's tokens through `src/styles/brand.css` (no Tailwind), and the theme choice shares Starlight's `starlight-theme` key with the website.

- English pages live in `src/content/docs/`, Arabic in `src/content/docs/ar/`. Every page has both; the file name is the page's slug and the title is in frontmatter. The app shows the Arabic page to Arabic readers.
- Each menu entry in a module's `manifest.ts` names its page in `helpSlug`; a screen off the menu names it on its `pages` entry. `helpSlugFor()` in `apps/web/src/menu.ts` picks the page for the current screen. A test fails if a page is missing in either language.
- The app's **Help** button opens the page for the current screen in a side panel, using only headings, lists, **bold** and links, which it shows as plain text (see `apps/web/src/lib/help-markdown.ts`). Keep pages to that subset; a test fails if marks are left over.
- Screenshots come later, made from the fake school, so they never show real people.

The home page, [`src/content/docs/index.md`](src/content/docs/index.md), lists every page by role.
