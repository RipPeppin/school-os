# How should school-os do keyboard shortcuts and a command palette?

Checked 2026-12-15. Question: school-os wants a command palette (Ctrl+K, or Command+K on a Mac) that can reach every screen and run every action the person may take, plus keyboard shortcuts that are quick for experts and safe for everyone else. The app must work in English and Arabic, on Windows, Mac, Chromebooks and phones, and with screen readers. Which libraries should it use, how should the palette learn what exists and what each person may do, and which accessibility rules apply?

Builds on [TanStack libraries](2026-12-08-tanstack-libraries.md), which said "Hotkeys: later, for the gradebook". Local constraints read for this note: `AGENTS.md`, [ADR 0005](../adr/0005-small-core-everything-else-a-module.md), [ADR 0011](../adr/0011-translations-with-i18next.md), [ADR 0012](../adr/0012-ui-sdk-instead-of-base-ui.md), [principles](../principles.md), [design system](../design-system.md), [privacy rules](../privacy.md), `packages/contract/src/module.ts`, `apps/web/src/menu.ts`, `packages/ui/components.json` and `packages/ui/package.json`.

## Answer

1. **Add no new library.** UI SDK, which `packages/ui` already uses (`@ui-sdk/react` 0.1.0-beta.24), ships both pieces:
   - **`@ui-sdk/react/command`** for the palette. shadcn's `ui-sdk-nova` style, the one this repo uses, builds its `command` component on it, so `pnpm ui:add command` brings it in with no cmdk and no Radix.
   - **`@ui-sdk/react/shortcuts`** (`useShortcut`, `useShortcutHint`, `shortcuts.list()`) for shortcuts. It matches letters by the physical key when the layout types another alphabet, so shortcuts keep working on an Arabic keyboard.
2. **Build the palette from the module manifests**, as the menu is built today. Each manifest gains a `commands` list: translation key, keywords, where it goes or what it runs, which roles or permission, an optional shortcut. The palette shows `commandsFor(manifests, person)`, the same filter as `navFor`. The server still checks every action; the filter only hides what would be refused.
3. **Keep shortcuts few and predictable:**
   - **Ctrl/Command+K** opens the palette.
   - **`?`** opens a sheet listing the shortcuts that work on this screen, read from `shortcuts.list()`.
   - **Go-to sequences** such as `g` then `h` for Home. UI SDK has no sequences, so this needs one small helper on top of it.
   - Screen keys stay inside their screen, such as Alt+Up and Alt+Down on the grade screen.
4. **Give people a switch to turn single-character shortcuts off** (`?` and the `g` sequences), as GitHub does. WCAG 2.2 SC 2.1.4 requires this, and those keys clash with screen-reader browse mode and speech input. Shortcuts with Ctrl or Command stay on.
5. **Search for people and classes in the palette comes last**, as its own slice. It must ask the server, return only records the person may already see under [privacy rules](../privacy.md), and never cache names in the browser.

Fallback: if UI SDK's shortcuts fall short (user rebinding, or sequences become hard), use **TanStack Hotkeys**. It does the same physical-key fallback and also has sequences, rebinding and a registry. It is beta and adds about 22 KB gzipped.

## Not verified

- **No browser test.** No library was tried in a browser with an Arabic layout or a screen reader (NVDA, VoiceOver, TalkBack). The Arabic results come from reading each library's source.
- **UI SDK version.** UI SDK's `Command` and shortcuts were read on `main` (commit `21c2516`, 2026-12-14), not on the beta.24 tag the repo pins. Beta.24 does export `./command` and `./shortcuts` (`npm view @ui-sdk/react@0.1.0-beta.24 exports`), but details may differ. Upgrade to the latest beta when adding them.
- **shadcn CLI.** `shadcn view command` was not run: this worktree had no `node_modules`, and the command hung. The registry file https://ui.shadcn.com/r/styles/ui-sdk-nova/command.json was read directly instead.
- **Arabic search.** How well fuzzy matching handles Arabic (diacritics, letter forms, alef variants) was not checked.
- **Firefox Ctrl+K.** Mozilla's support page refused automated fetches.
- **Linear.** Linear's docs have no public page for a full shortcut list or a `?` sheet; only the sequences quoted below.
- **JAWS.** Its quick-navigation key list was not fetched. NVDA's was.
- **Chromebooks.** No library documents ChromeOS. Whether `mod` means Ctrl there was not tested, though it is "Control elsewhere" than Apple platforms in every library read.

## 1. Accessibility rules that shape the design

- **SC 2.1.4 Character Key Shortcuts (Level A).** If a shortcut uses "only letter …, punctuation, number, or symbol characters", one of these must be true: there is "a mechanism … to turn the shortcut off", a way to remap it "to include one or more non-printable keyboard keys (e.g., Ctrl, Alt)", or it is "only active when that component has focus". The reason: such shortcuts are "easy to accidentally trigger, especially for keyboard and some speech input users", and "in browse mode, screen readers intercept all key presses". https://www.w3.org/WAI/WCAG22/Understanding/character-key-shortcuts.html
- **NVDA browse mode uses single letters** for navigation: h for headings, k links, f form fields, b buttons, e edit fields, g graphics, 1-9 heading levels. https://www.nvaccess.org/files/nvda/documentation/userGuide.html#SingleLetterNavigation
- **The palette may not be the only way in.** SC 2.1.1 Keyboard: "Make all functionality available from a keyboard" (https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html). The palette is a shortcut to the menu and to buttons on each screen, never a replacement for them.
- **Focus and announcements.**
  - Focus must be visible on the input and on the highlighted option (SC 2.4.7, https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html).
  - Focus moves into the palette on open and back to where it was on close (SC 2.4.3, https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html).
  - The result count and "no results" are announced without moving focus (SC 4.1.3, https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html).
- **The combobox pattern** (https://www.w3.org/WAI/ARIA/apg/patterns/combobox/):
  - The input is `role="combobox"` with a name, `aria-controls` pointing at a `role="listbox"`, `aria-expanded` and `aria-autocomplete="list"`.
  - Focus stays in the input; `aria-activedescendant` names the highlighted option.
  - Down, Up, Enter and Escape are required; Home and End are optional.
  - Groups in the listbox need a name (https://www.w3.org/WAI/ARIA/apg/patterns/listbox/).
- **The modal dialog pattern** (https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/): `role="dialog"`, `aria-modal="true"`, a name; Tab stays inside; Escape closes; focus returns to the opener.
- **`aria-keyshortcuts`** exposes a shortcut to assistive technology but does nothing by itself: "User agents MUST NOT change keyboard behavior in response to the aria-keyshortcuts attribute." Authors "SHOULD avoid implementing shortcut keys that inhibit operating system, user agent, or assistive technology functionality" and "SHOULD provide a way to expose keyboard shortcuts so that all users may discover them, such as through the use of a tooltip." https://www.w3.org/TR/wai-aria-1.2/#aria-keyshortcuts

## 2. Arabic keyboards: `key` versus `code`

- `KeyboardEvent.key` is the character typed, "taking into account the user's current locale setting, modifier state, and any system-level keyboard mapping overrides" (https://www.w3.org/TR/uievents-key/).
- `KeyboardEvent.code` is "based only on the key's physical location on the keyboard" and does "not vary based on the user's current locale" (https://www.w3.org/TR/uievents-code/).
- The UI Events spec uses Arabic as its own example: "the `v` key on a US layout and the `ر` key on an Arabic layout will generate different events even though they are the same physical key … you will need to make use of the `code` attribute" (https://www.w3.org/TR/uievents/).
- So a shortcut written as `g` and matched on `key` never fires while an Arabic layout is active. Matching only on `code` breaks the other way: on AZERTY or Dvorak the shortcut follows the key's US position, not its label.
- The right rule, which both UI SDK and TanStack Hotkeys use: match the typed character when it is a Latin letter or digit, and fall back to `code` when the layout types another alphabet.
- Ignore key presses while an input method is composing text (`isComposing`, https://www.w3.org/TR/uievents/). UI SDK does (`create-shortcuts.ts` `shortcutFor`, below).
- **Avoid Ctrl+Shift and Alt+Shift.** Windows uses them to switch keyboard layout, and bilingual Arabic-English users press them all the time (https://support.microsoft.com/en-us/accessibility/windows/keyboard-shortcuts-in-windows, https://support.microsoft.com/en-us/office/languages/switch-between-languages-using-the-language-bar).
- **Keyboard labels.** The Keyboard Map API (`navigator.keyboard.getLayoutMap()`) can't show Arabic key labels. It reports "the highest priority ASCII-capable keyboard layout" (https://wicg.github.io/keyboard-map/), and only Chromium supports it (https://developer.mozilla.org/en-US/docs/Web/API/Keyboard/getLayoutMap). Show the Latin letter in hints. The Arabic help page explains that `g` means the key marked G, whatever it types.

## 3. Shortcut libraries

Sources: each repository's source at the commit named, `npm view <pkg> version time license`, https://api.npmjs.org/downloads/point/last-week/<pkg> and https://bundlephobia.com/api/size?package=<pkg>.

| | UI SDK shortcuts | TanStack Hotkeys | react-hotkeys-hook | tinykeys | @github/hotkey |
|---|---|---|---|---|---|
| Version, date | in `@ui-sdk/react` 0.1.0-beta.25, 2026-12-10 | core 0.50.0, react 0.38.0, 2026-12-13 | 5.4.0, 2026-11-09 | 4.0.1, 2026-09-25 | 5.0.0, 2026-12-15 |
| Status | beta (whole library) | beta | stable | stable | stable |
| Licence | Apache-2.0 | MIT | MIT | MIT | MIT |
| Added size (min+gzip) | 0, already installed | 22.2 KB | 3.0 KB | 1.1 KB | 2.5 KB |
| React hook | `useShortcut` | `useHotkey` | `useHotkeys` | none | none (DOM attribute) |
| `mod` = Command on Mac, Ctrl elsewhere | yes | yes | yes | yes | yes |
| Arabic layout, shortcut `g` | works (key, then code) | works (key, then code) | works (always code) | only if written `KeyG` | fails (key only) |
| Ignores typing in fields | yes; Ctrl/Command shortcuts still run | yes; Ctrl/Command, Escape and F-keys still run | yes | yes | yes |
| Scopes / dialogs | named `scope`; page shortcuts pause under a modal; `layer` for a popup | nested `HotkeysProvider` scopes | `scopes` | target element | `data-hotkey-scope` |
| Duplicates | top layer wins, then newest; dev warning | dev warning; `conflictBehavior` | none | first wins | none |
| Sequences (`g` then `h`) | **no** | yes | yes (`g>h`; no modifiers) | yes | yes |
| Hint text and `aria-keyshortcuts` | `useShortcutHint` | `formatForDisplay`, `useFormatForAria` | no | no | no |
| List for a help sheet | `shortcuts.list()` | `useHotkeyRegistrations` | `useHotkeysContext().hotkeys` | no | no |
| User rebinding | no | `useHotkeyRecorder` | `useRecordHotkeys` | no | no |

Details and sources:

- **UI SDK shortcuts** (https://github.com/vercel-labs/ui, commit `21c25165af8272747d029c06a98a1269ea0db729`):
  - **Matching.** `packages/core/src/foundation/platform/platform.ts`, `matchesKey`, says: "Letters and digits match by physical key, through `event.code`, when the typed character isn't the key itself. Option+N on a Mac types "˜", and other alphabets type their own letters." A Latin letter that isn't the key is treated as another key on this layout, so AZERTY users press the key with their own label.
  - **Hint text.** `formatShortcut` wraps the hint in Unicode isolates (U+2066/U+2069), so "Ctrl+K" stays in order inside Arabic text (same file).
  - **Composing and conflicts.** `packages/core/src/foundation/shortcuts/create-shortcuts.ts` skips events where `isComposing`. When two shortcuts share keys, "the topmost layer's shortcut wins, then the newest registration".
  - **Docs** (`apps/docs/content/docs/react/hooks/shortcuts.mdx`):
    - Text fields: `allowInInput: "modifier"` is the default, so "Shortcuts with Command, Control, or Option can run in a text field. Plain letters and other keys stay available for typing."
    - Dialogs: "Page shortcuts pause while a modal is open."
    - Hints: `useShortcutHint` "formats keys for the current platform and supplies `aria-keyshortcuts`".
    - Help sheet: `shortcuts.list()` "returns the shortcuts that can run now, with their `keys`, formatted `hint`, and `description`".
    - Two sets of keys separated by a space are alternatives (`"mod+shift+z mod+y"`), not a sequence. The docs describe no sequences.
- **TanStack Hotkeys** (https://github.com/TanStack/hotkeys, commit `5df3a71`):
  - **Status.** "currently in **beta** and its API may still change" (`docs/overview.md`). It has had breaking renames: `useHotkeySequence` was merged into `useHotkey` (`packages/react-hotkeys/CHANGELOG.md`).
  - **Matching.** `packages/hotkeys/src/match.ts` falls back to `event.code` for non-Latin output, through the non-Latin check in `packages/hotkeys/src/_match.ts`. Its layouts guide names Russian, Greek and Hebrew, not Arabic (`docs/guides/key-matching-and-layouts.md`).
  - **Text fields.** `ignoreInputs: 'auto'` ignores typing keys in fields but still runs Ctrl/Command shortcuts, Escape and F-keys (`docs/guides/inputs-and-browser-defaults.md`).
  - **Hints.** `formatForDisplay` has an `isolate` option for RTL pages (`docs/framework/react/guides/formatting-display.md`).
  - **Help sheet.** `defineAppHotkeys` lists shortcuts for routes not yet loaded, but with `options`, `meta` or `scope` it needs TypeScript 6+ (`docs/framework/react/guides/app-hotkeys.md`).
  - Relevant closed issues: non-Latin matching [#101](https://github.com/TanStack/hotkeys/issues/101), AltGr [#169](https://github.com/TanStack/hotkeys/issues/169), ARIA composite widgets [#138](https://github.com/TanStack/hotkeys/issues/138).
- **react-hotkeys-hook** (https://github.com/JohannesKlauss/react-hotkeys-hook, commit `1495296`):
  - "By default … listens to the physical key code" (`packages/documentation/docs/documentation/useHotkeys/ignore-layouts.mdx`), through `mapCode(e.code)` in `packages/react-hotkeys-hook/src/lib/validators.ts`.
  - Sequences carry "TODO: Make modifiers work with sequences" (`src/lib/useHotkeys.ts`).
- **tinykeys** (https://github.com/jamiebuilds/tinykeys, commit `64c0731`): a binding matches `event.key` or exactly `event.code` (`src/tinykeys.ts`). So `"g"` fails on Arabic and `"KeyG"` works. It has no React hook.
- **@github/hotkey** (https://github.com/github/hotkey, commit `fa75840`): matches `event.key` only (`src/hotkey.ts`). Not usable for Arabic.

Analysis:

- **UI SDK already does what TanStack Hotkeys would add**: the same Arabic-safe matching, hints, `aria-keyshortcuts`, a list for a help sheet, and dialog layering, at no extra size and from the library ADR 0012 already chose.
- **Sequences are the only gap.** A go-to helper can register `g` with UI SDK, then take the next key press (matched the same way) within about 1.5 seconds. That is one small file with a test. If rebinding is ever wanted, adopt TanStack Hotkeys then rather than grow the helper.
- **Two existing listeners match on `event.key`.** The grade screen's raw `window` listeners (`modules/roster/src/pages/grade.tsx`) only check Enter and the arrow keys, so they work on any layout. They should still move to `useShortcut` so they appear on the `?` sheet and pause under dialogs. The sidebar's Ctrl/Command+B (`packages/ui/src/components/sidebar.tsx`) checks `event.key === "b"`, so it probably doesn't fire on an Arabic layout (by the rule above; not tried in a browser). `useShortcut("mod+b", …)` would fix that.

## 4. Palette libraries

| | UI SDK Command | cmdk | kbar | Base UI Autocomplete |
|---|---|---|---|---|
| Version, date | in `@ui-sdk/react` 0.1.0-beta.25, 2026-12-10 | 1.1.1, 2025-03-14 | 1.1.0, 2026-12-08 | `@base-ui/react` 1.9.0, 2026-10-09 |
| Licence | Apache-2.0 | MIT | MIT | MIT |
| New dependencies | none | 4 Radix packages, including Dialog | fuse.js, Radix portal, react-virtual and more | a second primitive library |
| Input and list roles | combobox + listbox, `aria-activedescendant` | same | same | combobox |
| Real modal dialog | our `Dialog` | Radix Dialog | no (`role="dialog"` missing, no focus trap) | Base UI Dialog |
| Nested pages | built in | an example only | `parent` on actions | no |
| Async results | `status`, `onLoadMore`, `filter={false}` | `Loading` part | no | yes |
| Shortcut on an item | `shortcut` prop | no | `shortcut[]` | no |

Sources: npm registry; https://github.com/vercel-labs/ui (`packages/core/src/components/command/command.ts`, `command-parts.ts`, `packages/core/src/foundation/lists/autocomplete-core.ts`, `apps/docs/content/docs/react/components/command.mdx`); https://github.com/dip/cmdk (`cmdk/src/index.tsx`); https://github.com/timc1/kbar (`src/types.ts`, `src/useRegisterActions.tsx`, `src/InternalEvents.tsx`); https://base-ui.com/react/components/autocomplete.

- **UI SDK Command:**
  - **Behaviour.** Arrow keys move a highlight while focus stays in the search field, Enter runs the command, and a command can open a page of more commands (`command.ts`).
  - **Roles.** The input carries `role="combobox"`, `aria-expanded`, `aria-activedescendant`, `aria-autocomplete="list"` and `aria-controls`. The list sets `aria-busy` while loading, and items carry `aria-keyshortcuts` (`autocomplete-core.ts`, `command-parts.ts`).
  - **Touch screen readers.** There it moves real focus into the list instead of using `aria-activedescendant` (`autocomplete-core.ts`).
  - **Filtering.** Fuzzy by default; `filter={false}` takes results the server already filtered (`command.ts`).
  - **Tests.** Its docs say it follows the APG combobox pattern and that each listed behaviour is an automated test, including with a virtual screen reader (`command.mdx`).
  - **Gaps.** Home and End are left to the text field (`listbox-keys.ts`), which the APG allows. shadcn's `CommandDialog` has English default text ("Command Palette", "Search for a command to run..."), so we pass `t()` strings (https://ui.shadcn.com/r/styles/ui-sdk-nova/command.json).
- **cmdk:**
  - The repository moved to `dip/cmdk`; there has been no release since March 2025.
  - `Command.Dialog` wraps Radix Dialog (`cmdk/src/index.tsx`), and shadcn's `base-nova` `command` still depends on it (https://ui.shadcn.com/r/styles/base-nova/command.json).
  - Open accessibility bugs: `aria-activedescendant` missing on mount and stale after filtering ([#413](https://github.com/dip/cmdk/issues/413)), no dialog title ([#393](https://github.com/dip/cmdk/issues/393)).
- **kbar** has a good action-registry API (`id`, `name`, `shortcut`, `keywords`, `section`, `perform`, `parent`, via `useRegisterActions`), but it is not a real modal dialog. It refocuses the input on key press instead of trapping focus (`src/InternalEvents.tsx`).

Analysis: use UI SDK `Command` inside our UI SDK `Dialog`, added with `pnpm ui:add command`. Borrow kbar's idea of actions as plain data, which is what the manifest `commands` list below is.

## 5. How Linear, GitHub and VS Code do it (their own docs)

- **Linear:**
  - The command menu is Ctrl/Command+K and acts on what is selected: "With one or more issues selected, press Cmd/Ctrl K to open the command bar and choose an action, or right-click the selection" (https://linear.app/docs/creating-issues).
  - Every action has three routes: "keyboard shortcuts, the command menu, or the right-click contextual menu" (same page).
  - Go-to sequences: "G then I, which takes you to the Inbox from any page" (https://linear.app/docs/inbox); "G then M to go to My Issues" (https://linear.app/docs/my-issues).
  - Other keys: "O then U" opens users, and `/` opens search (https://linear.app/docs/search).
- **GitHub:**
  - "Typing ? on GitHub brings up a dialog box that lists the keyboard shortcuts available for that page" (https://docs.github.com/en/get-started/accessibility/keyboard-shortcuts).
  - It has go-to sequences (G N, G C, G I, G P).
  - "You can disable character key shortcuts, while still allowing shortcuts that use modifier keys, in your accessibility settings" (same page).
  - **Its command palette** (https://docs.github.com/en/get-started/accessibility/github-command-palette):
    - It opens with "Ctrl+K or Ctrl+Alt+K", using the Alt form inside Markdown fields where Ctrl+K inserts a link. Its shortcuts "may conflict with your default OS and browser keyboard shortcuts", so users can change them.
    - It "shows your location at the top left and uses it as the scope".
    - Prefixes change mode: `>` commands, `#` issues, `@` users and repositories, `?` help. Ctrl+Enter opens a result in a new tab.
- **VS Code:**
  - The Command Palette gives "access to all functionality … including keyboard shortcuts for the most common operations" (https://code.visualstudio.com/docs/getstarted/userinterface#_command-palette).
  - Commands are limited by `when` clauses; without one, a shortcut "is globally available at all times" (https://code.visualstudio.com/docs/getstarted/keybindings).
  - Shortcuts "are rendered in the UI using the current system's keyboard layout", and bindings can use physical keys such as `[KeyA]` (same page).
- **Gmail** turns single-key shortcuts off by default ("Select Keyboard shortcuts on") and says "Keyboard shortcuts aren't supported by all languages or keyboards" (https://support.google.com/mail/answer/6594).

What this shows (analysis):

- **Three routes to every action.** Each has a visible button, a palette entry, and for frequent ones a shortcut.
- **The palette shows each command's shortcut**, which is how people learn them.
- **`?` lists only what works on this screen.**
- **Single-character shortcuts can be switched off.**
- **The palette knows where you are** and puts this screen's actions first.
- Prefix modes (`>`, `@`, `#`) are expert features; school-os can start with one list in groups and add `@` for people later if it helps.

## 6. Fit with school-os

**Who needs it** (analysis, checked against [principles](../principles.md), "Easy for anyone, deep enough for experts", and "Simple users should never be slowed down by the features advanced users need"):

- **Office staff and principals** jump between many screens all day: Ctrl+K, type "attendance", Enter.
- **Teachers grading or taking attendance** want to keep their hands on the keyboard. That is screen shortcuts, already partly built.
- **Keyboard-only and screen-reader users** get a single searchable list of every place they can go.
- **Parents and students** mostly use phones, where there is no keyboard. The palette must stay out of their way: no floating button, only an item in the menu or header search (an open question for the design slice).
- **Nobody should need the palette.** Every command is also reachable from the menu or a button on its screen (SC 2.1.1).

**Where commands come from.** Today `ModuleManifest` has `pages` (paths, some with `$sectionId`) and `nav` (menu entries, with `labelKey`, `icon`, `helpSlug` and `visible(person)`), and `navFor` filters them by role (`packages/contract/src/module.ts`). Proposal:

- **Every `nav` entry is a "go to" command automatically.** No module work is needed for the first slice.
- **Add an optional `commands` list to `ModuleManifest`.** Each command is a discriminated union on `kind`:
  - `navigate`, with a `to` path;
  - `navigate-in-class`, for screens under `/classes/$sectionId/…`, which first asks which class (a palette page listing the person's own sections, from the data the class list already loads);
  - `action`, run through a callback the module's own code supplies when its screen is open.

  Each has `labelKey`, `keywordsKey` (translated keywords, so Arabic searches find English-named things and the reverse), an optional `shortcut` and `visible(person)`. `commandsFor(manifests, person)` sits beside `navFor` and filters the same way. Lazy-loaded modules (#444) still list their commands, because manifests load up front.
- **Screen actions register while their screen is open.** For example "Save and next" on the grade screen. They use `useShortcut` with a `description` for the `?` sheet, plus a palette entry from the same hook. The palette groups them first as "On this screen", as GitHub uses location as scope.
- **Permissions.**
  - A command is listed only if the person's roles and abilities allow it, using the same functions the menu and screens use (`packages/contract/src/abilities.ts`, `access.ts`).
  - Hiding is a convenience; the server stays the authority. A test like `apps/web/src/menu.test.ts` must check that each role's command list matches what that role may do.
  - "View as" (the shell feature) must rebuild the list for the person viewed as.
- **Translations.** Every label, keyword, group heading, placeholder, "no results" and hint goes through `t()` in English and Arabic (ADR 0011). Command names and keywords live in the module's locale area.
- **RTL.**
  - Use logical classes only (`check:rtl`).
  - Shortcut hints are isolated so "Ctrl+K" doesn't reorder in Arabic; UI SDK does this.
  - Arrow keys in the list are up and down, so they don't flip. Any left/right key in a palette page (for example back) must follow reading direction.
- **Design.** Use the existing `Dialog`, `input-group` and tokens ([design system](../design-system.md)). Show each command's shortcut on the right (logical end) of its row, as `CommandShortcut` does.

**Privacy: searching for people.** Searching students, parents or staff by name puts personal data in a new place:

- Results must come from a server procedure that applies the per-role table in [privacy rules](../privacy.md). A teacher finds only students in their classes; a parent only their own children; Billing names and grades only.
- Results must not be preloaded or cached for offline use, because unlike attendance marks there is no reason to keep them.
- Search terms must not be logged with the person who searched.
- The palette's "recent" list stores command IDs only, never names.
- Use `filter={false}` with server results so the browser never holds the whole school list to filter locally.

This slice should come after the others and needs a cold verifier, because it adds a read path for personal data.

**Settings.** Add one switch to the person's own settings: "Single-key shortcuts" (on by default, as GitHub has them; Gmail defaults off). It controls `?` and the `g` sequences, not Ctrl/Command shortcuts. Store it with the person's other preferences, such as language. That meets SC 2.1.4 and lets NVDA and speech users avoid clashes.

**Proposed starting shortcuts** (analysis; final list in the foundation slice):

| Keys | Does | Where |
|---|---|---|
| Ctrl/Command+K | Open the palette | everywhere, also inside text fields |
| Ctrl/Command+B | Collapse or expand the menu (exists; switch to `useShortcut`) | everywhere |
| `?` | Shortcut sheet for this screen | outside text fields; can be switched off |
| `g` then `h`, `c`, `m`, `l`… | Go to Home, Classes, Messages, Calendar… (taken from each nav entry's optional `sequence`) | outside text fields; can be switched off |
| Alt+Up / Alt+Down, Ctrl/Command+Enter | Previous or next student, save (exist on the grade screen) | that screen |

The rich-text editor's own keys (bold, link) stay inside the editor. Inside the editor, Ctrl+K keeps opening the palette unless the editor binds it. Check the editor's bindings when building the foundation slice, and follow GitHub's Ctrl+Alt+K alternative if it clashes.

## Sources

- WCAG 2.2 Understanding: https://www.w3.org/WAI/WCAG22/Understanding/character-key-shortcuts.html, https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html, https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html, https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html, https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html
- WAI-ARIA: https://www.w3.org/TR/wai-aria-1.2/#aria-keyshortcuts; APG: https://www.w3.org/WAI/ARIA/apg/patterns/combobox/, https://www.w3.org/WAI/ARIA/apg/patterns/listbox/, https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/
- UI Events: https://www.w3.org/TR/uievents/, https://www.w3.org/TR/uievents-key/, https://www.w3.org/TR/uievents-code/; Keyboard Map: https://wicg.github.io/keyboard-map/, https://developer.mozilla.org/en-US/docs/Web/API/Keyboard/getLayoutMap
- NVDA: https://www.nvaccess.org/files/nvda/documentation/userGuide.html#SingleLetterNavigation; Windows: https://support.microsoft.com/en-us/accessibility/windows/keyboard-shortcuts-in-windows, https://support.microsoft.com/en-us/office/languages/switch-between-languages-using-the-language-bar; Chrome: https://support.google.com/chrome/answer/157179
- UI SDK: https://github.com/vercel-labs/ui, https://ui-sdk.dev; shadcn registry: https://ui.shadcn.com/r/styles/ui-sdk-nova/command.json, https://ui.shadcn.com/r/styles/base-nova/command.json
- TanStack Hotkeys: https://github.com/TanStack/hotkeys; react-hotkeys-hook: https://github.com/JohannesKlauss/react-hotkeys-hook; tinykeys: https://github.com/jamiebuilds/tinykeys; @github/hotkey: https://github.com/github/hotkey
- cmdk: https://github.com/dip/cmdk; kbar: https://github.com/timc1/kbar; Base UI Autocomplete: https://base-ui.com/react/components/autocomplete
- Linear: https://linear.app/docs/creating-issues, https://linear.app/docs/inbox, https://linear.app/docs/my-issues, https://linear.app/docs/search; GitHub: https://docs.github.com/en/get-started/accessibility/keyboard-shortcuts, https://docs.github.com/en/get-started/accessibility/github-command-palette; VS Code: https://code.visualstudio.com/docs/getstarted/userinterface#_command-palette, https://code.visualstudio.com/docs/getstarted/keybindings; Gmail: https://support.google.com/mail/answer/6594
- npm registry data: `npm view <package> version time license dependencies exports`; GitHub data: `gh api repos/<owner>/<repo>`
