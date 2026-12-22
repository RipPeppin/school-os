# One interface vocabulary: each cue means one thing on every screen

Every control and visual cue has one meaning across the app, written as a rule with its reason in [the design system](../design-system.md#when-to-use-what). We chose this on 2026-12-22, after screen-by-screen designs for Classes, Home and Messages began to answer the same question in different ways. The owner settled the rules in a clickable prototype of the Classes and Grades screens.

Two choices change earlier decisions:

- **Finished is a gray tick, not green.** A school picks its own accent hue, and it can be green, so green would mean both "press here" and "done". Blue for notices goes too: something that needs no attention shouldn't have a colour. This replaces the four status hues in [ADR 0006](0006-school-theming-with-semantic-oklch-tokens.md) and [ADR 0013](0013-theme-seeds-for-schools-classes-and-people.md) with two: red for wrong and amber for soon.
- **Near-black means now.** The time line, the "Now" tag and the current step share it, so upcoming tests lose their near-black tile.

The rest of both ADRs stands, including semantic tokens, contrast checks and an icon with every status.

## Consequences

- A screen that needs a cue the rules don't cover adds a rule there first, with its reason.
- Existing screens change under [#793](https://github.com/Today20092/school-os/issues/793); the Home, Messages and Classes issues follow the rules as they are built.
