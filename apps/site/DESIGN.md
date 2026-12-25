---
name: school-os website
description: The public website for school-os. Ink on warm paper, one apricot accent, and the app's real screens carry the page.
colors:
  primary: "oklch(0.48 0.14 47)"
  primary-foreground: "oklch(1 0 0)"
  paper: "oklch(0.982 0.015 77)"
  ink: "oklch(0.145 0 0)"
  muted-ink: "oklch(0.5 0 0)"
  hairline: "oklch(0.922 0 0)"
  surface: "oklch(1 0 0)"
  muted-surface: "oklch(0.97 0 0)"
  primary-dark: "oklch(0.7 0.13 47)"
  primary-foreground-dark: "oklch(0.145 0 0)"
  paper-dark: "oklch(0.145 0 0)"
  ink-dark: "oklch(0.985 0 0)"
  muted-ink-dark: "oklch(0.708 0 0)"
  hairline-dark: "oklch(0.269 0 0)"
  muted-surface-dark: "oklch(0.269 0 0)"
typography:
  display:
    fontFamily: "Rubik, Geist Variable, Noto Sans Arabic Variable, sans-serif"
    fontSize: "2.75rem"
    fontWeight: 700
    lineHeight: 1.02
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Rubik, Geist Variable, Noto Sans Arabic Variable, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Rubik, Geist Variable, Noto Sans Arabic Variable, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.33
    letterSpacing: "-0.02em"
  lead:
    fontFamily: "Geist Variable, Noto Sans Arabic Variable, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.56
  body:
    fontFamily: "Geist Variable, Noto Sans Arabic Variable, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Geist Variable, Noto Sans Arabic Variable, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.43
rounded:
  lg: "0.625rem"
  xl: "0.875rem"
  phone: "1.75rem"
  full: "9999px"
spacing:
  gutter-phone: "1.25rem"
  gutter: "2rem"
  section-phone: "4rem"
  section: "6rem"
  column-gap: "2.5rem"
  touch: "2.75rem"
  measure: "36rem"
  container: "72rem"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    rounded: "{rounded.lg}"
    height: "{spacing.touch}"
    padding: "0 1.25rem"
  button-outline:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    height: "{spacing.touch}"
    padding: "0 1.25rem"
  nav-link:
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    height: "{spacing.touch}"
    padding: "0 0.75rem"
  role-chip:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.full}"
    height: "{spacing.touch}"
    padding: "0 1rem"
  role-chip-active:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.full}"
  screenshot-phone:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.phone}"
  screenshot-desktop:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.xl}"
---

# Design System: school-os website

This file records how the public website (`apps/site`) looks as built. It sits on top of the app's design system. The token values, contrast checks and type roles belong to [docs/design-system.md](../../docs/design-system.md). The folders and build rules belong to [docs/site-structure.md](../../docs/site-structure.md). The logo, palette and petal rules belong to [brand/README.md](../../brand/README.md). If this file and those files disagree, those files win. The landing page's direction is in [.impeccable/surfaces/apps-site.md](.impeccable/surfaces/apps-site.md).

## Overview

**Creative North Star: "The App in Your Hand"**

The page is ink on warm paper. Real screens from the app, one per role, carry the story. There is no gradient, no glass and no grid of feature cards. Big Rubik headlines state one plain fact each. Thin ink rules and white space separate the parts of the page, not coloured bands or boxes.

The site uses the app's own tokens, buttons and theme switch. So the website and the app feel like one product. Apricot is the only accent. It marks what you can act on and one or two lines that matter. In dark mode the paper becomes the app's own dark background.

The page is built for a board member on a phone first. Every control is at least 44px tall. Text stays inside a 36rem measure. The role screens scroll sideways with a swipe, a trackpad or the keyboard, with no JavaScript.

**Key Characteristics:**

- Warm paper (light) or the app's dark (dark), never a coloured band.
- One accent, apricot `primary`, used sparingly.
- Rubik Bold headlines, tight tracking, very large on desktop.
- Ruled rows (2px ink rules) instead of cards.
- Real app screenshots in a sideways scroll-snap row, the page's main visual.
- Meadow petals bleed off one edge of the hero, as faint decoration.

## Colors

A warm, almost monochrome page: ink and paper, with one apricot accent. All values come from `packages/ui/src/styles/tokens.css`; see the [token table](../../docs/design-system.md#tokens) for the full set.

### Primary

- **Burnt Apricot** (`primary`): the main button, links, the strike line through the five tools, the "Now" stage and the line "school-os puts all of it in one place." In dark mode it becomes **Bright Apricot** (`primary-dark`). It is Meadow's Sunlit Apricot at hue 47. The site has no school, so the hue never changes here.

### Neutral

- **Warm Paper** (`paper`): the page background in light mode. Meadow's `#FFF8EE`.
- **Ink** (`ink`): body text, headings, the 2px rules, the phone bezel on screenshots and the active role chip.
- **Muted Ink** (`muted-ink`): lead paragraphs, descriptions, captions, the footer and the crossed-out tool names.
- **Hairline** (`hairline`): 1px borders, row separators in lists, the footer's top rule and chip outlines.
- **White Surface** (`surface`): only behind screenshots and the phone menu, so the app's own white shows true.
- **Hover Wash** (`muted-surface`): the hover fill on nav links, chips and outline buttons.
- **Night Paper** (`paper-dark`), **Night Ink** (`ink-dark`) and the other `-dark` keys: the same roles in dark mode. They are the app's dark values, not a separate site palette.

### Named Rules

**The One Accent Rule.** Apricot is the only colour on the page. Use it for actions, links and at most one line per section. Status colours (red, amber, green, blue) mean status in the app; the site has no status, so it does not use them. The one exception is an error in a form, which uses `destructive` with a message in words.

**The Paper Rule.** The page is `bg-paper text-paper-foreground` on `body`. Sections never get their own background colour.

## Typography

**Display Font:** Rubik Bold (with Geist, then Noto Sans Arabic)
**Body Font:** Geist (with Noto Sans Arabic)

**Character:** A round, confident Rubik for short statements, over a quiet, neutral Geist for everything you read. The same pairing as the app and the logo.

### Hierarchy

- **Display** (700, fluid from 2.125rem to 6rem, line-height 1.02) sets the hero headline. The second phrase uses apricot.
- **Headline** (700, 1.875rem, 3rem from 40rem, line-height 1.25): each section's `h2`. Also the closing line of the problem section (1.875rem, 3rem from 40rem, in `primary`).
- **Title** (700, 1.5rem): the role name under each screenshot. Rubik at 1.25–1.5rem, without tracking, also sets the crossed-out tool names and the stage names.
- **Lead** (400, 1.125rem; 1.25rem in the hero from 40rem): the sentence under a heading, in muted ink, at most 36rem wide.
- **Body** (400, 1rem): descriptions and the footer.
- **Label** (500, 0.875rem): nav links. Role chips use the same size at 600. Fact and problem titles use 1.125rem at 600.

### Named Rules

**The Bold-Only Rule.** Rubik loads only its bold Latin files. Every `font-heading` is bold. Arabic headings fall back to Noto Sans Arabic.

**The Latin Tracking Rule.** Display, headline and title use negative tracking (−0.035em, −0.03em, −0.02em), close to the logo's −0.03em. This is safe only for Latin text. The app's rule is no letter spacing, because it breaks joined Arabic letters. When the site gets Arabic, reset tracking to normal for Arabic text.

## Layout

One centred column, 72rem wide at most, with 1.25rem gutters on phones and 2rem from 40rem. Each section has 4rem of space above and below on phones and 6rem from 40rem. Text blocks stop at 36rem (38rem for the status paragraph). Lists of facts use three columns from 48rem, with a 2.5rem gap, and stack on phones.

The role screens break out of the column. They sit in a full-width row that scrolls sideways, with its first screen lined up with the column's edge. Each screen snaps into place. Under 48rem each screen is a phone shot about 17rem wide; from 48rem it is a desktop shot up to 60rem wide, so the next screen peeks in from the edge.

The main nav needs 44rem inside the header. Below that a native disclosure menu replaces it. The homepage uses the width of `@container/page` in rem for diagrams, steps and the feature table so that enlarged text gets the narrow layout too. Below 22rem the diagrams show their text summaries. All directions are logical (`ms-`, `pe-`, `start-`, `end-`), so the page can flip for Arabic later.

## Elevation & Depth

The page is flat. Depth comes from the screenshots, which sit on the paper like objects. Two soft shadows exist, both drawn from the `overlay` token and both only on things that float.

### Shadow Vocabulary

- **Screen lift** (`box-shadow: 0 24px 48px -28px var(--overlay)`): under every screenshot frame.
- **Menu lift** (`box-shadow: 0 16px 32px -16px var(--overlay)`): under the phone menu panel.

### Named Rules

**The Flat Paper Rule.** Text, rules, buttons and chips have no shadow. Only a screenshot or a floating menu may cast one.

## Shapes

Corners follow the app's `--radius` of 0.625rem. Buttons, nav links and the menu trigger use `lg` (0.625rem). The phone menu and desktop screenshots use `xl` (0.875rem). Role chips are full pills. The phone screenshot has a 1.75rem corner and a 6px ink bezel, so it reads as a phone in the hand. From 48rem it drops the bezel for a 1px hairline frame.

Rules are the main form element. A 2px ink rule opens each fact list and the stage list. Rows inside a list use 1px hairlines.

## Components

All buttons and the theme switch are the app's own components from `@school-os/ui`, rendered as plain HTML. See the [component rules](../../docs/site-structure.md#rules).

### Buttons

- **Shape:** gently rounded (0.625rem).
- **Primary:** `buttonVariants({ size: "lg" })` on an `<a>`, enlarged to 44px tall with 1.25rem side padding and 1rem text. Apricot fill, white text.
- **Outline:** the outline variant with `bg-transparent`, so the paper shows through. Hairline border, ink text.
- **Hover / Focus:** primary fades to 80%; outline fills with the hover wash. Focus shows a 3px ring in `ring` at 50%. Pressing moves the button down 1px.
- **Layout:** full width and stacked on phones, side by side from 40rem. The main action comes first.

### Chips

- **Style:** role chips are pills with a hairline border, ink text at 600, 44px tall.
- **State:** where the browser supports `scroll-target-group`, the chip of the screen in view turns solid ink with paper text. Elsewhere chips stay outlined and act as jump links.

### Navigation

- **Header:** the Meadow logo (light and dark files, never recoloured), the nav links and the theme switch. Nav links are 44px tall, 0.875rem at 500, with a hover wash.
- **Phone:** a native `<details>` menu opens a scrollable panel below the header. It works without JavaScript. A small script closes it on Escape or when focus moves to another control.
- **Footer:** a hairline top rule, the licence sentence in muted ink, and 44px links grouped for schools, project information and open source. Both menus underline the current page.

### Form fields

The app's `Input`, `Label` and `Textarea`, 44px tall, with the label above and a `muted-foreground` border, so the edge shows on paper. An error sits under its field. Plan prices use the ruled list, not cards.

### Ruled list

The site's card replacement. A list of facts, problems or stages opens with a 2px ink rule. Each item has a 1.125rem title at 600 and a muted description under it. There is no box, no fill and no shadow.

### Screenshot frame

The page's signature. Every app screen goes through `components/ui/Screenshot.astro`. It shows the phone shot under 48rem, the desktop shot from 48rem and the dark shot in dark mode. Only the current theme's picture downloads. Phone: 1.75rem corners and a 6px ink bezel. Desktop: 0.875rem corners and a hairline frame. Both use the screen lift shadow.

### Role row

A focusable, labelled region that scrolls sideways with scroll snap. Each item is a screenshot with a Rubik title and a one-line muted caption. It is the page's main interaction and needs no JavaScript.

### Strike list

The five tools a school uses today, in muted Rubik, each crossed out with a 2px apricot line. Screen readers hear "Replaces:" before each one.

## Do's and Don'ts

### Do:

- **Do** keep the page on `paper` and separate sections with space and 2px ink rules.
- **Do** use apricot `primary` only for actions, links and at most one line per section.
- **Do** show the product with real screenshots from the fake school, through `Screenshot.astro`.
- **Do** use the app's `buttonVariants` on links, enlarged to 44px (`h-11 px-5 text-base`).
- **Do** keep every control at least 44px tall and every text block within 36rem.
- **Do** keep the logo in its own colours: the sunlit file in light, the reverse file in dark.

### Don't:

- **Don't** use cards, coloured section bands, gradients or glass. The direction contract rejects the SaaS hero.
- **Don't** use status colours (red, amber, green, blue) for decoration.
- **Don't** add shadows to text, buttons, chips or rules.
- **Don't** use a raw colour or a `dark:` colour variant. Tokens only (`pnpm check:ui`).
- **Don't** put negative tracking on Arabic text.
- **Don't** show customers, numbers or testimonials. None exist yet (`PRODUCT.md` "Evidence on Hand").
