# Theme seeds for schools, classes and people

A theme is a small set of bounded **seeds**, never raw colours or CSS. Each seed is a variable that `tokens.css` turns into full token values, and every allowed value of every seed is proven to pass WCAG 2.2 AA contrast in light and dark before it ships. Seeds apply at three scopes:

| Scope | Set by | Seeds |
| --- | --- | --- |
| School | admin | accent hue (0–360); later a font and a corner radius, each from a short list; whether students may override class choices |
| Class | teacher sets the default; each student may override it for their own screens, unless the school turns that off | class colour (one of ten class tints, so a student's 6 to 8 classes need not repeat) and a cover (the teacher's own upload: pattern, illustration, photo or plain colour) |
| Person | everyone, saved to their account | System/Light/Dark, text size, cover layout (below), an avatar (generated; a photo only where the school allows it) |

**Covers.** A cover is the teacher's upload or one of the built-in covers: a pattern or an illustration drawn in the class colour, with an icon. A class with no choice gets a built-in cover. Each person picks how covers show, and the school may lock it:

- **On the cover** (default): the class name sits on the cover, over a dark scrim strong enough that white text passes 4.5:1 on any image, even plain white.
- **Below the cover**: the cover is decoration above the card, and the text never touches it.

The prototype that settled this is on the `prototype/class-covers` branch (`/classes?variant=A` to `D`; B became "on the cover", A "below the cover", D the built-in covers).

This replaces "layout and fonts stay the same everywhere" in [ADR 0006](0006-school-theming-with-semantic-oklch-tokens.md): classes should not all look the same, and a school may pick its font and radius from a list. The rest of ADR 0006 stands: semantic OKLCH tokens, and status hues (red, amber, green, blue) that mean the same thing on every screen and in every theme.

We chose bounded seeds over T3 Code's approach (about 60 colour roles plus free CSS, see [the research note](../research/2026-12-09-t3code-theming.md)) because free colours can break contrast or give a status hue a second meaning, and free CSS breaks when an upgrade renames a selector. A teacher does not change the accent on class pages, so "primary means you can act here" looks the same in every class.

## Consequences

- One writer: `applyTheme()` in `@school-os/ui/lib/theme` is the only code that writes a seed. `pnpm check:ui` fails on any other `style.setProperty("--…")`.
- `pnpm check:ui` sweeps every accent hue from 0 to 359. A new seed joins the sweep before a picker offers it, and pickers offer only allowed values (swatches, not free input).
- A student's class override changes only that student's screens. Teachers, parents and the office see the teacher's choice.
- Once a theme can be exported or imported, its file carries `version`, and frozen fixture files for every past version must keep parsing.
- Profile photos are off unless the school turns them on, and then follow [photo consent](../privacy.md#photo-consent).
- Not decided: which ten hues the class colours use; the font and radius lists (to be chosen with the `impeccable` skill); a theme gallery (not needed for now).
