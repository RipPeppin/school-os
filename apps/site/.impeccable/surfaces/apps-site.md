---
version: 1
slug: "apps-site"
primary_target: "apps/site"
related_targets: []
---

## Scope

`apps/site`, the public website. The landing page is a **Persuade** surface; Features, Privacy and About are Read-mode pages in the same world. The world is established (the app's tokens, Meadow brand, decided in issue 457); this round chose the landing page's structure. Code-led; no comps.

## Audience and job

A school board member on a phone, who scanned the QR code on the printed proposal before or during a board meeting, with a few minutes to decide whether to take school-os seriously. Second: a principal on a laptop or Chromebook. The primary action is "Try the demo". Visitors who want a guided tour can choose "Walk through a school day". Proof comes from real screenshots of the fake school.

## Direction contract

THESIS: The app in your hand: real screens you swipe through, one per role, carry the page. Refuses the SaaS hero (gradient, glass, feature-card grid, "Supercharge your school").
OWN-WORLD: Ink on warm paper (`paper`) in light, the app's dark in dark; apricot `primary` the one accent; Rubik 700 display, Geist body; Meadow petals bleed off one edge; ruled rows (2px ink rules) instead of cards; the app's own buttons and toggle.
STORY: The visitor reads "One place for the whole school day.", sees each person's screen, learns who makes it and why, and can check costs, performance goals, integrations and data ownership. The comparison with five separate tools, pilot scope, alpha status and privacy facts lead into ways to take part.
FIRST VIEWPORT: On phones the logo, menu and theme switch sit above the Rubik headline and two full-width actions. The role chips lead into a swipeable row of phone screens. On desktop the headline grows to 96px, the actions sit side by side and the first desktop screenshot starts in the first viewport.
FORM: The app in your hand (dealt lead, position 6 on the ordered list). seed:574ea10bafb2f479
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Signature interaction

The role row: a horizontal scroll-snap strip (touch swipe, trackpad, or keyboard on the focusable region); the role chips jump to each screen, and where the browser supports `scroll-target-group` the chip of the screen in view turns solid ink. No JavaScript. Screens switch to the phone shot under 48rem and to the dark shot in dark mode.

## Unresolved

