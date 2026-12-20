// Every keyboard shortcut registers through UI SDK (issue 472): it matches letters by physical key
// on an Arabic layout, pauses page shortcuts under a dialog, and lists them for a help sheet.
// Modules don't depend on UI SDK, so they import it from here. See docs/design-system.md.
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { ParseKeys } from "i18next";
import { useTranslation } from "react-i18next";
import { useShortcut } from "@ui-sdk/react/shortcuts";

export { shortcuts, useShortcut, useShortcutHint } from "@ui-sdk/react/shortcuts";

/** A module's `action` command (issue 474), as its manifest declares it. */
type ScreenCommand = { id: string; labelKey: ParseKeys; shortcut?: string };
type OpenScreenCommand = { id: string; run: () => void };

let open: readonly OpenScreenCommand[] = [];
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const set = (next: readonly OpenScreenCommand[]) => {
  open = next;
  for (const listener of listeners) listener();
};

/**
 * Offers a command in the palette's "On this screen" while this component is mounted, and
 * registers its shortcut, if it has one. Nothing is offered while `enabled` is false.
 */
export function useScreenCommand(
  command: ScreenCommand,
  run: () => void,
  { enabled = true, repeat = false }: { enabled?: boolean; repeat?: boolean } = {},
) {
  const { t } = useTranslation();
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useShortcut(enabled ? command.shortcut : null, run, { description: t(command.labelKey), repeat });
  useEffect(() => {
    const entry = { id: command.id, run: () => latest.current() };
    if (enabled) set([...open, entry]);
    return () => set(open.filter((e) => e !== entry));
  }, [command.id, enabled]);
}

/** The commands the open screens offer, newest last. */
export const useScreenCommands = () =>
  useSyncExternalStore(
    subscribe,
    () => open,
    () => open,
  );
