# Design evidence

Each section records one source: what it shows, the user need underneath, and how that need transfers to other products, screens and inputs. When adding a source, keep its specific examples here, and move an idea into `SKILL.md` only when it changes how to think about any interface. Merge it into the closest existing sentence there rather than adding a rule.

## Linear product interview

The sampled footage includes actual Linear menus, list and detail views, and competing review designs. The interview and footage are evidence about what the team built and why.

- Around 9:00–11:20 the team demonstrates submenu aim, animation that follows actual menu placement, and a multi-select whose rows stay put while the menu is open. The skill already covers gesture intent and immediate reversal. Apply the same principle to sorting and filtering: preserve the control and the user's reference point while the data changes. [Menu demonstration](https://youtu.be/icRjQePEa_A?t=540)
- Around 15:08–18:00 local data and background sync explain responsive frequent actions. Drag motion explains where an item goes. Check how soon the next action becomes available in a working build, including during a slow response. [Responsiveness and motion](https://youtu.be/icRjQePEa_A?t=908)
- Around 27:03–31:55 the team shows working review alternatives and explains how trying them changed the assumed review sequence. Test entering midway, resuming after an interruption and checking the underlying evidence. [Review discussion](https://youtu.be/icRjQePEa_A?t=1623)

See [Linear interaction patterns](linear-interaction-patterns.md) for the detailed interaction guidance.

## Food discovery and real-estate filters

The video shows design alternatives, including differences in food imagery and card density and four real-estate filter sheets. Its examples illustrate design trade-offs. Evaluate those trade-offs with the tasks and data in the current product.

- A restaurant photo can help someone choose what looks appealing. A compact list can help someone compare known options. Decide whether people are browsing, scanning for a specific item, or comparing criteria before picking a layout. [Food discovery](https://youtu.be/U7jTCgIWS4w?t=125)
- The real-estate walkthrough starts with a goal in the buyer's words. An early design asks for multiple taps and only reveals the impact after applying. Later designs show the result count on the apply button, put a price distribution beside the range, and make common bedroom thresholds directly selectable. [Filter comparison](https://youtu.be/U7jTCgIWS4w?t=480) · [Price and bedroom controls](https://youtu.be/U7jTCgIWS4w?t=688)
- The most detailed design adds scoped counts, budget estimation and per-option counts. Include each only if it changes a decision. For a distribution or an option count, define the population, which other filters apply, and how loading and zero matches appear. For a budget estimate, expose the assumptions and let the user edit the inputs. [Market context and budget](https://youtu.be/U7jTCgIWS4w?t=773) · [Option counts and trade-offs](https://youtu.be/U7jTCgIWS4w?t=855)

## Cards and grouping

The video redesigns booking, listing, dashboard and pricing cards. Its visual advice (corner radius, padding, alignment) belongs to visual craft. The points below are about how people read, decide and act.

- A group is one unit when it still makes sense moved to another page. A menu with a border and shadow is still a menu. A clear arrangement can show the grouping on its own; when a container is needed to hold a group together, rework the layout first. [Grouping](https://youtu.be/FAGDMbL5SHQ?t=21)
- Just before a booking button, people wonder whether they are paying now and whether fees will appear later. One line beside the button answers it: "You won't be charged yet", "Cancel any time", "No card needed". Ask what doubt stops people at each commitment in the current product, and answer it where they act. [Doubt at the button](https://youtu.be/FAGDMbL5SHQ?t=227)
- A browse card that shrinks the whole detail page asks people to read what they will not read while comparing. The test was "would people still click without this?" Generalise it to whatever the next step is: choosing, opening, approving. [Removing fields](https://youtu.be/FAGDMbL5SHQ?t=284)
- A new listing showing a 0.0 rating misleads; "New listing" tells the truth. A missing image keeps its space with a placeholder. Check each value's empty, loading and not-yet-available states for the same risk. [Missing data](https://youtu.be/FAGDMbL5SHQ?t=330)
- The booking form stays in view while the person scrolls the listing, so the action is present when the decision is made. Look for where the decision tends to happen, and keep the action reachable there. [Action in reach](https://youtu.be/FAGDMbL5SHQ?t=266)
- One pricing plan has a filled button, a coloured border and a lighter shade, so "the decision is half made". Emphasis is a recommendation: give the emphasised option a reason the person can see, and let them choose another just as easily. [Recommended option](https://youtu.be/FAGDMbL5SHQ?t=457)

## Sorting and repeated actions

In the directory example, Nearest introduced a status line that pushed the results down. Keep ordinary progress and completion within an existing control or status area, and make location failure actionable. For Pin and Directions, give featured and ordinary cards the same action positions and accessible names. Check the smallest supported viewport and a long title before committing to icon-only controls. Test a quick filter correction, a late result, and the return from a detail page. An intentional change to the result set can move rows while the controls remain predictable.

## Platform and design references

- Test predictability before a click and feedback afterward. Don Norman's chapters on discoverability, constraints and feedback give the rationale for looking at both sides of the action. [The Design of Everyday Things](https://jnd.org/the-design-of-everyday-things-revised-and-expanded-edition/)
- Start with conventions of the host platform for gestures, navigation and feedback. Keep controls that need frequent touch within reach where practical. Test the same task on the devices and inputs people use. [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines) · [Samsung One UI design story](https://design.samsung.com/global/contents/one-ui/)
- Adapt the layout while preserving the task. Android's list-detail guidance shows how compact windows can drill into a detail and wide windows can show both panes while maintaining selection. [Android canonical layouts](https://developer.android.com/develop/adaptive-apps/guides/canonical-layouts)
- Scope filters and sorting to something the user recognizes. Notion documents separate settings for database views and distinguishes personal changes from changes saved for everyone. Apply that distinction when the product has shared and personal views. [Notion database views](https://www.notion.com/help/views-filters-and-sorts)
- Provide a simple pointer alternative to web dragging and check keyboard access separately. Keep state perceivable when motion is reduced. [WCAG Dragging Movements](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html) · [WCAG Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html)
