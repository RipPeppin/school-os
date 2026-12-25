# Interface rules from well-designed products

**Question:** Which rules for buttons, tags, colour, tabs and spacing should every school-os screen share, and why?

Read on 2026-12-22 to find the reasons behind other products' choices, not to copy their look.

**Not verified:** Notion was seen only through its public pages and design post, not inside the app. Apple's guidelines were read as text, without their pictures. No teacher, student or parent has tried our rules yet.

| Source | What it says | What we took |
| --- | --- | --- |
| Linear, [design refresh](https://linear.app/now/behind-the-latest-design-refresh) and [redesign](https://linear.app/now/how-we-redesigned-the-linear-ui) | Don't compete for attention you haven't earned. Structure should be felt, not seen. They dimmed the sidebar and removed icons and separators. | Quiet menus and lines; no icon when every row has the same one |
| Apple, [Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines): [buttons](https://developer.apple.com/design/human-interface-guidelines/buttons), [colour](https://developer.apple.com/design/human-interface-guidelines/color), [tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars), [alerts](https://developer.apple.com/design/human-interface-guidelines/alerts) | One or two prominent buttons in a view. Don't use one colour for two meanings. Keep tabs few and always present. Prefer undo to an alert. Targets of 44pt. | One main button, gray for finished, six tabs at most, undo first, 44px targets |
| Samsung One UI, [layout](https://developer.samsung.com/one-ui/layout/basic.html) and [buttons](https://developer.samsung.com/one-ui/comp/button.html) | A viewing area on top and an interaction area below. One emphasised button style. | The main button stays at the bottom on a phone |
| Notion, [page design](https://www.notion.com/blog/updating-the-design-of-notion-pages) | Space between blocks shows what belongs together. | Space before lines and boxes |
| *Refactoring UI*, Adam Wathan and Steve Schoger | To make one thing stand out, quiet the things around it. | Bold to scan, gray to support |

## Result

The rules are in [the design system](../design-system.md#when-to-use-what), and the decision is [ADR 0015](../adr/0015-one-interface-vocabulary.md).
