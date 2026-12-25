import { createContext, useContext } from "react";

/** A deep link can arrive before a lazy page or its data. Focus only after the
 * authorised row actually mounts. A hash by itself can never fetch a record. */
export const SourceHash = createContext("");
function reveal(node: HTMLElement | null) {
  if (!node) return undefined;
  const frame = requestAnimationFrame(() => {
    if (!node.isConnected) return;
    const details = node.querySelector("details");
    if (details) details.open = true;
    node.focus({ preventScroll: true });
    node.scrollIntoView?.({ block: "center" });
  });
  return () => cancelAnimationFrame(frame);
}
export function useSourceTarget() {
  const hash = useContext(SourceHash);
  return (id: string) => (hash === id ? { id, ref: reveal, tabIndex: -1 } : { id });
}
