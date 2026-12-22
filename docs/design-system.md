# Design system

Read this before any styling, colour, theme, layout or shared-component change. Decided in [ADR 0001](adr/0001-frontend-stack.md) (shadcn in `packages/ui`, now on UI SDK per [ADR 0012](adr/0012-ui-sdk-instead-of-base-ui.md)) and [ADR 0006](adr/0006-school-theming-with-semantic-oklch-tokens.md) (semantic OKLCH tokens).

Tokens live in [`packages/ui/src/styles/tokens.css`](../packages/ui/src/styles/tokens.css). Components use semantic tokens only. A theme is a complete set of values for these names, so theme changes are token swaps, never component edits.

Check: `pnpm check:ui` (raw-colour ban + contrast for every token pair, both themes; `primary` must reach 4.5:1 because it is link text) and `pnpm check:rtl` (no physical left/right in Tailwind classes or CSS files).

## Tokens

Tier 1 primitives (`--neutral-*`, `--brand-*`, `--red-*`, `--green-*`, `--amber-*`, `--blue-*`, `--paper-*`) appear only in `tokens.css`. Tier 2 semantic tokens below are what components use, as Tailwind utilities (`bg-primary`, `text-muted-foreground`).

| Token | Role | Light | Dark |
| --- | --- | --- | --- |
| `background` / `foreground` | Page surface, body text | `neutral-0` / `neutral-950` | `neutral-950` / `neutral-50` |
| `card`, `popover` (+ `-foreground`) | Raised surfaces, menus | `neutral-0` / `neutral-950` | `neutral-900` / `neutral-50` |
| `primary` / `primary-foreground` | Main action, links, active nav | `brand-600` / `neutral-0` | `brand-400` / `neutral-950` |
| `secondary`, `muted`, `accent` (+ `-foreground`) | Quiet buttons, subdued surfaces, hover | `neutral-100` / `neutral-900` (muted text `neutral-600`) | `neutral-800` / `neutral-50` (muted text `neutral-400`) |
| `destructive` / `-foreground` | Errors, absent, delete | `red-600` / `neutral-0` | `red-400` / `neutral-950` |
| `success` / `-foreground` | Present, done, passing | `green-700` / `neutral-0` | `green-300` / `neutral-950` |
| `warning` / `-foreground` | Late, due soon | `amber-300` / `amber-800` | `amber-300` / `neutral-950` |
| `info` / `-foreground` | Excused, notices | `blue-700` / `neutral-0` | `blue-300` / `neutral-950` |
| `border`, `input`, `ring` | Dividers, field edges (3:1), focus | `neutral-200`, `neutral-500`, `brand-600` | `neutral-800`, `neutral-500`, `brand-400` |
| `overlay` | Scrim behind sheets and dialogs | black 30% | black 30% |
| `chart-1`…`chart-5` | Chart series | brand, green, amber, blue, red | lighter steps of the same |
| `sidebar-*` | Sidebar surface, mirrors the set above | `neutral-50` surface | `neutral-900` surface |
| `paper` / `paper-foreground` | The public website's page (`apps/site`); the app keeps `background`. `muted-foreground` and `primary` are checked on it too | `paper-50` (Meadow's `#FFF8EE`) / `neutral-950` | `neutral-950` / `neutral-50` |

### School accent

A school sets one value: `--brand-hue` (OKLCH hue 0–360, from `school.accentHue`). Lightness and chroma stay fixed, so contrast holds; `pnpm check:ui` proves it for every hue from 0 to 359. Print every pair for one hue: `BRAND_HUE=165 node scripts/check-contrast.mjs packages/ui/src/styles/tokens.css`.

The default is hue 47, Meadow's Sunlit Apricot: burnt apricot `brand-600` in light theme, bright apricot `brand-400` in dark. It shows before sign-in and for a new school (`school-os add-school`) until the school's own hue replaces it.

### Theme seeds

The accent hue is a theme seed ([ADR 0013](adr/0013-theme-seeds-for-schools-classes-and-people.md)): a bounded value that `tokens.css` turns into tokens. Only `applyTheme()` from `@school-os/ui/lib/theme` writes seeds. To add one (a font, a radius, a class colour): add it to `ThemeSeeds` and `applyTheme`, read it in `tokens.css`, make `scripts/check-contrast.mjs` sweep its allowed values, and offer only those values in the picker.

## Which token for…

| Need | Use |
| --- | --- |
| Page background | `bg-background text-foreground` (set on `body`) |
| Card or panel | `<Card>` (uses `bg-card text-card-foreground`) |
| Hover or selected row | `bg-accent text-accent-foreground` |
| Secondary text | `text-muted-foreground` |
| Status label | `<Badge variant="success \| warning \| info \| destructive">` (adds the status icon). Neutral labels and counts: `secondary` or `outline`. See "What colour, shape and size mean". |
| Kind of thing in a row | `<IconTile icon={…} tone="quiet">` with an icon from `@school-os/ui/lib/icons`; `<WorkKindIcon kind>` for work |
| Callout | `<Alert>` |
| Final step of a serious action (send an alert, delete) | `<Button variant="danger">` (solid red). The way into it uses `variant="destructive"` (tinted), so it doesn't alarm people every day. |
| Selected option | `ToggleGroup` / `Toggle`: selected shows a 2px `primary` ring and a light tint. Don't override it with `className`. |
| Link | `text-primary` |
| Focus | `ring-ring` (outline kept for forced colours) |

## What colour, shape and size mean

Every visual property carries one meaning, the same on every screen, so people learn it once. If a property has no meaning in a place, leave it neutral.

**Hue says status, nothing else.** A status colour always appears with its status icon (`statusIcon` in `@school-os/ui/lib/icons`), so colour is never the only cue. `<Badge>` adds the icon for you.

| Hue | Means | Examples |
| --- | --- | --- |
| `destructive` (red) | Wrong now, or needs action now | Missing work, absent, failed delivery, urgent alert, error |
| `warning` (amber) | Becomes a problem soon if ignored | Due today, late, tardy, stale project |
| `success` (green) | Done, or fine | Turned in, present, attendance taken, delivered |
| `info` (blue) | Worth knowing, no action needed | Excused, notices |
| `primary` (school colour) | You can act here | Main button, links, active nav, selected option |
| `tint-*` | Which class | Class name, class colour bar. Never a status. |
| neutral (`foreground`, `muted-*`) | Everything else, including categories | Event kinds, stages, counts, "Coming up" |

Don't use a status hue for a category. A holiday is not "success", a test is not "warning", and a count of work to grade is not "info". Categories get a shape instead.

**Contrast and size say how much it matters.** Rank on one scale wherever it applies:

| Level | Text | Icon tile (`IconTile` tone) |
| --- | --- | --- |
| Act now | The attention list on home screens, and only there | status tone (`destructive`, `warning`, `info`) |
| Prepare for | `font-medium` title | `strong` (solid foreground): tests |
| Notice | `font-medium` title | `medium`: quizzes |
| Routine | `font-medium` title, `text-sm text-muted-foreground` meta line | `quiet`: homework, classwork, events |

Type sizes: `h1` page title (`PageHeader`), `h2` section (`PageSection`), row title `font-medium`, meta `text-sm text-muted-foreground`, fine print `text-xs text-muted-foreground`. Icon tiles are `md` (32px) in lists, `sm` in dense tables, and `lg` only on the K–5 home.

**Shape says what kind of thing it is.** Each noun has one icon, taken from `@school-os/ui/lib/icons`. Never use one shape for two meanings (homework is a backpack because the house is Home):

| Map | Shapes |
| --- | --- |
| `workKindIcon` | test clipboard-check, quiz list-checks, homework backpack, classwork pencil |
| `eventKindIcon` | event, holiday sun, exam (the test shape), due clock, trip bus, meeting, project kanban, personal |
| `attendanceIcon` | present check, absent x, tardy clock, excused file |
| `messageIcon` | announcement megaphone, urgent siren, message speech bubble (also the Messages nav icon) |
| `coverageIcon` | curriculum standards in a class: assessed circle-check, taught circle-dot, planned dashed circle, not covered circle. Neutral badges, no status colour |
| `statusIcon` | destructive circle-alert, warning triangle-alert, success circle-check, info |

A row that lists things of mixed kinds starts with an `IconTile` (or `WorkKindIcon`) and names the kind in its meta line, so the tile stays decorative (`aria-hidden`). Rows that are all the same kind don't need a tile.

## Product identity and school identity

[Meadow](../brand/README.md) is the product's default identity. A school's name and accent always come first on its own screens.

| Where | What shows |
| --- | --- |
| Browser tab, home-screen shortcut, installed app | Meadow icons and `manifest.webmanifest` in `apps/web/public`, copied from `brand/`. Copy them again when the brand files change. The tab title is the school's short name once someone signs in. |
| Sign-in and first access without a role | `WelcomeFrame`: Meadow logo and petals |
| Top of the sidebar | The school's initial on its accent, and its name. Schools can't upload a logo yet; when they can, it goes here. |
| Bottom of the sidebar | `MeadowLogo`, small, hidden when the sidebar is collapsed to icons |
| Loading a whole screen, empty states | `MeadowLoader` and the petals inside `Empty`, in `primary`, so they take the school's accent |

`MeadowLogo`, `MeadowLoader` and `MeadowPetals` come from `@school-os/ui/components/meadow`. Never recolour or mirror the logo. Petals are decoration: `aria-hidden`, 8% opacity, behind the text. Leave them off errors (`<Empty petals={false}>`). The loader stays still with reduced motion.

## Type

| Role | Utility | Face |
| --- | --- | --- |
| Page title (27px, 24px on phones), section heading (18px), card, dialog and sheet titles | `font-heading font-bold` | Rubik Bold |
| Buttons, names, scores and key values | `font-semibold` | Geist |
| Navigation, labels, body | `font-medium` or normal | Geist |
| Arabic text in every role | the same classes | Noto Sans Arabic |

Only Rubik's bold Latin files load, so `font-heading` always goes with `font-bold`. Use `tabular-nums` for scores, and don't add letter spacing: it breaks joined Arabic letters.

## Components and layout

All shared UI lives in `packages/ui` and is imported as `@school-os/ui/components/<name>`. Apps and modules never build their own header, sidebar, page wrapper or styled `div` that a component already covers.

| Component | Use for |
| --- | --- |
| `AppShell` (`app-shell`) | The frame of every signed-in screen: skip link, sidebar nav (sheet on phones), top bar, `<main id="main">`, footer, tooltip provider. Pass `renderLink` for the router. |
| `Page` (`page`) | Width and gutters. `width="narrow"` for forms, `"wide"` for tables like the gradebook. |
| `PageHeader` (`page`) | The page's single `h1`, description, actions (primary action last). |
| `PageSection` (`page`) | A labelled region with an `h2`. |
| `MeadowLogo`, `MeadowLoader`, `MeadowPetals` (`meadow`) | The product's logo, whole-screen loading and petal decoration. See "Product identity and school identity". |
| `ThemeToggle` (`theme-toggle`) | System/Light/Dark switch. Pass translated `labels`. |
| shadcn components | alert, avatar, badge, breadcrumb, button, card, dialog, dropdown-menu, empty, field, input, input-group, item, label, progress, scroll-area, select, separator, sheet, sidebar, skeleton, spinner, table, tabs, textarea, toast, toggle, toggle-group, tooltip |
| Older components | `calendar`, `checkbox`, `data-table`, `menu`, `sortable` (drag and drop), restyled to these tokens. Prefer `dropdown-menu` over `menu` in new code. |
| Formatted text people write | `RichTextEditor` / `RichTextView` (`rich-text-editor`, Tiptap). [shadcn Typeset](https://ui.shadcn.com/docs/typeset), vendored in `styles/typeset.css`, styles the content with the `typeset-post` preset (links in `primary`). Use `typeset typeset-post` only for text people write (posts, replies, messages, announcements), never for app screens. Inside it, don't add size or spacing classes; tune the preset's `--typeset-*` values instead. |
| Class colours | `tint` from `@school-os/ui/lib/tint`: one of six `--tint-*` tokens per class, checked at 4.5:1 on card and page. |

Add a shadcn component from the repo root: `pnpm ui:add <name>`. It lands in `packages/ui`. Then run `pnpm check:ui` and swap any raw colour it reports for a token (as done for `bg-overlay` in sheet and dialog).

Follow the shadcn rules: `gap-*` not `space-*`, full Card composition, `FieldGroup` + `Field` for forms, `Empty` for empty states, `Skeleton` for loading, icons in buttons with `data-icon`, `render` (UI SDK) for custom triggers.

## Keyboard shortcuts

Register every shortcut with `useShortcut` from `@school-os/ui/lib/shortcuts` (UI SDK's shortcuts, [research](research/2026-12-15-keyboard-shortcuts-and-command-palette.md)). It matches letters by physical key, so Ctrl+B works on an Arabic layout. It pauses page shortcuts while a dialog is open, and `shortcuts.list()` lists them for a help sheet. A test refuses a `keydown` listener on `window` or `document`. Keys inside one focused widget, such as grid cells or the editor, use that widget's own `onKeyDown`.

```tsx
useShortcut("alt+arrowdown", () => move(1), { description: t("work.next") });
useShortcut(readOnly ? null : "mod+enter ctrl+enter", save, { description: t("work.saveNext") });
```

- Give each shortcut a `description` through `t()`, in English and Arabic. Pass `null` as the keys to turn it off.
- Write `mod` for Command on a Mac and Ctrl elsewhere. Keys separated by a space are alternatives: if text on screen says Ctrl+, register `ctrl+…` too, or a Mac only takes Command.
- Don't use Ctrl+Shift or Alt+Shift: Windows switches the keyboard layout with them, and Arabic-English typists press them all the time.
- No new plain-letter shortcuts. The only ones are `?` (the shortcut sheet) and `g` then a letter (a nav entry's `sequence` in its manifest), in `apps/web/src/components/keyboard-shortcuts.tsx`. Each person can turn them off (`core.setSingleKeyShortcuts`, WCAG 2.2 SC 2.1.4), so a new one must check `useMe().singleKeyShortcuts` too.
- The `?` sheet lists every shortcut with a `description` that works on the screen; ones the shell registers go under "Everywhere".
- Every shortcut needs a visible button or menu route that does the same thing. The shortcut is only a faster way.

### Commands in the palette

A module lists what the palette offers in its manifest's `commands` (issue 474); `commandsFor` filters them by role and ability, like the menu. A `navigate` command goes to a path, a `navigate-in-class` command first asks which of the person's classes, and an `action` command is offered under "On this screen" only while its screen calls `useScreenCommand`:

```tsx
useScreenCommand(gradeCommands.next, () => move(1), { repeat: true });
```

That hook registers the command's `shortcut` too, so use it instead of `useShortcut` for anything the palette should list. Each command has a `labelKey` and a `keywordsKey`, comma-separated words in English and Arabic that the search also matches.

## Theme

System/Light/Dark. An inline script in [`apps/web/index.html`](../apps/web/index.html) resolves it before first paint (no flash), sets `.dark` and `color-scheme` on `<html>`, and exposes `window.__theme`. The choice is stored in `localStorage.theme`; no stored value means System. React reads it with `useTheme()` from `@school-os/ui/hooks/use-theme`. Do not add another theme provider, per-page theme scripts, or a pinned `class="light"`.

## Forbidden (enforced by `pnpm check:ui`)

- `Tailwind palette class "bg-white". Use a semantic token utility: bg-background, bg-card, bg-muted, text-foreground, …`
- `Hex color #3b82f6 outside the token file. Reference a semantic token: var(--background), var(--primary), …`
- `dark: variant in feature code. Dark mode comes from token values; use semantic utilities so the .dark token set applies automatically.`
- `.dark selector outside the token file. Move the value into a semantic token defined under :root and .dark.`
- `CSS variable written from script (.setProperty("--brand-hue…). Theme values go through applyTheme() in @school-os/ui/lib/theme; …`

`dark:` is allowed only in `packages/ui/src/components` (vendored shadcn code). Exempt a justified line with `design-system-allow: <reason>`. Current exemptions: the `@custom-variant dark` line in `globals.css`, and the `COLORS` line of the theme boot scripts in `apps/web/index.html` and `apps/site/src/components/layout/ThemeBoot.astro` (the `theme-color` meta cannot read CSS variables), and the `setProperty` line in `packages/ui/src/lib/theme.ts` (the one writer of theme seeds). Exemptions match on the same line, so keep the comment on that line when reformatting.

## Adding a token

1. Define it under `:root` and `.dark` in `tokens.css`, referencing primitives.
2. Expose it in `@theme inline`.
3. Run `pnpm check:ui`; both themes must pass. Add the pair to `scripts/check-contrast.mjs` if it is a new text pair.
4. Add its row above.
