# School theming with semantic OKLCH tokens

Every colour a component uses is a semantic token (background, foreground, primary, secondary, muted, accent, border, ring, and status pairs for success, warning, info and destructive), defined in OKLCH with a light and a dark value. A school changes only its logo, its name, one accent colour and its own words for terms and grades; layout and fonts stay the same everywhere. A school's accent is accepted only if every token pair it touches passes WCAG 2.2 AA contrast in both themes. We chose this over letting schools set any colours because every copy stays readable and accessible, and families who move between schools see familiar screens.

[ADR 0013](0013-theme-seeds-for-schools-classes-and-people.md) replaces "layout and fonts stay the same everywhere": classes get their own colour and cover, and a school may choose a font and radius from a list.

## Consequences

- Components never use raw colours; a lint check bans them, with commented exceptions only in token files.
- Building the tokens follows the `web-design-system` and `web-ui-accessibility` agent skills: tiered tokens, OKLCH, a no-flash System/Light/Dark switch, and a contrast check for every token pair.
- "school-os" stays the working name; the public name is chosen before the beta (#13).
