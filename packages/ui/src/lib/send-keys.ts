import { useSyncExternalStore, type KeyboardEvent } from "react";

// The primary pointer, not the screen width: a touchscreen laptop keeps its keyboard rules.
const query = () => window.matchMedia("(pointer: coarse)");
const subscribe = (onChange: () => void) => {
  const media = query();
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
};

/** Whether this device types on a touch keyboard, where Enter has to add a line. */
export function useTouchKeyboard(): boolean {
  return useSyncExternalStore(subscribe, () => query().matches);
}

/**
 * Whether this key press in a message box sends. Ctrl or Command with Enter always does; Enter
 * alone does when `enterSends`; Shift+Enter and Enter that picks an input-method choice never do.
 */
export function isSendKey(e: KeyboardEvent, enterSends: boolean): boolean {
  if (e.key !== "Enter" || e.shiftKey) return false;
  // Safari ends composition before this key press, and marks it only with keyCode 229.
  if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return false;
  return e.ctrlKey || e.metaKey || enterSends;
}
