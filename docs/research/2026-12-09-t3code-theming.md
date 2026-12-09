# How T3 Code and t3themes.com do themes

Question: how does T3 Code define, apply, share and version themes, and what should school-os copy for school, class and personal theming?

Not verified: T3 Code's in-app theme editor and export code (`ThemeEditorPanel.tsx`, `ThemeSettings.tsx`), the gallery's Astro source beyond its README, docs and scripts, and T3 Code's mobile app (its themes are separate). Read from the `main` branches of [pingdotgg/t3code](https://github.com/pingdotgg/t3code) and [SunkenInTime/t3-themes](https://github.com/SunkenInTime/t3-themes) on 2026-12-09.

## Theme file

- `ThemeFile` in `apps/web/src/themePalette.ts`: `version` (must be `1`), `id`, `name` (48 characters at most), `appearance` (`light` or `dark`), `colors`, and optional `variants`, `collection`, `managed`, `css`, `syntax`.
- `colors` maps about 60 role names (`THEME_COLOR_ROLES` in `packages/shared/src/themePalettes.ts`) to colour values: canvas, chrome, surfaces, text, accent, status, sidebar, terminal and more.
- A theme has one base appearance. `variants.light` or `variants.dark` overrides roles for the other mode.
- No font, radius or spacing tokens. Anything else goes in `css`: free CSS up to 100,000 characters, written against a list of stable selectors (`THEME_CSS_HOOKS` in `packages/shared/src/themeCss.ts`).
- A second, smaller format for server-published themes (`EnvironmentThemeFile` in `packages/contracts/src/server.ts`): a hex `canvas` and `accent` generate the whole palette, and `colors` overrides single roles. An optional background image sits beside the file and shows through `var(--theme-background-image)`.

## Applying a theme

- `applyThemePalette` sets one CSS custom property per role on `<html>` (`canvas` becomes `--app-theme-canvas`) and sets `data-theme-id`. `index.css` maps these to the app's tokens, for example `--background: var(--app-theme-canvas)`.
- `useTheme.ts` toggles `.dark`, follows the system setting, syncs the browser chrome colour and stores choices in `localStorage` under versioned keys (`t3code:themes:v1`).
- Theme CSS goes into one adopted stylesheet after anything that could load a remote file is removed (`@import`, `image-set()`, `url()` other than `data:` and `#id`).
- `parseThemeFile` validates by hand, rejects reserved ids and normalises colours to OKLCH.
- Contrast: T3 Code adjusts some colours it generates (status colours to 4.6:1). It does not check contrast for colours a theme sets.

## Sharing

- Import accepts pasted JSON or a dropped `.json` file, in T3 Code or VS Code format, and can search Open VSX.
- [t3themes.com](https://t3themes.com/) is a gallery, not an editor: screenshots in the real app, a live demo and a "Copy theme JSON" button. People paste the JSON into Settings → Themes → Import.
- Submitting validates the JSON with a vendored copy of T3 Code's own parser (synced daily), previews it and opens a pull request. CI re-runs the parser and the CSS guard in headless Chromium. No contrast or accessibility check was found.

## Versioning

- `THEME_FILE_VERSION = 1`; any other value is rejected as "unsupported version". Storage keys carry `:v1`. No migration code exists yet, because only version 1 exists.

## What this means for school-os

Recommendation; the decision is made on the map.

- **Copy:** one versioned JSON file as the unit of a theme; a small seed (canvas and accent) that generates the full palette; one function that writes the variables; the gallery validating with the app's own parser, so the two cannot drift; reserved ids; sanitising anything a theme can inject.
- **Don't copy:** raw colour roles and free CSS. They contradict [ADR 0006](../adr/0006-school-theming-with-semantic-oklch-tokens.md): a theme could break contrast, give a status hue a second meaning, or rely on selectors that an upgrade renames. A school product must stay readable for every student. Expose bounded seeds whose whole range is proven to pass contrast instead.
- **Add what T3 Code lacks:** migrations between schema versions, with frozen fixture files for every past version, and a contrast check in the parser.
