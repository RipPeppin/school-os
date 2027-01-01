# Interaction patterns from Linear

## Responsiveness

Identify the high-frequency actions that should respond immediately. Exercise them with representative data and slow connections. Use available local data when suitable, give prompt feedback, and make pending, failed, and recovered changes clear. Linear describes using local workspace data and background sync to keep frequent actions responsive. The architecture should follow the product's data and consistency needs. [Interview, 15:08](https://youtu.be/icRjQePEa_A?t=908)

## Motion

Use motion to show origin, destination, or state. A menu can open from its trigger in the direction it actually expands, including when placement flips at an edge. A drop transition can show where the item landed. Confirm the same information remains clear with reduced motion. When measuring responsiveness, include the time until the next action is available. [Menu placement, 9:15](https://youtu.be/icRjQePEa_A?t=555) · [Drop feedback, 17:24](https://youtu.be/icRjQePEa_A?t=1044)

## Automated changes

Let the user see which sessions are running, need input, or are ready for review. Show what changed and why, group related changes by purpose, and link each group to the underlying evidence. Keep the full view available for inspection. Where a count covers only a subset, label its scope and make the full count accessible. Try entering midway through a review and resuming after an interruption. Linear tested several review flows in working builds and revisited the assumed start-to-submit sequence after using them. [Agent sessions, 25:09](https://youtu.be/icRjQePEa_A?t=1509) · [Review flows and guides, 27:03](https://youtu.be/icRjQePEa_A?t=1623)
