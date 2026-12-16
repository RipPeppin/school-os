// Every keyboard shortcut registers through UI SDK (issue 472): it matches letters by physical key
// on an Arabic layout, pauses page shortcuts under a dialog, and lists them for a help sheet.
// Modules don't depend on UI SDK, so they import it from here. See docs/design-system.md.
export { shortcuts, useShortcut, useShortcutHint } from "@ui-sdk/react/shortcuts";
