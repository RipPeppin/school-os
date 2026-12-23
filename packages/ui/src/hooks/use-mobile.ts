import { useSyncExternalStore } from "react";

// Tailwind's `md`, in rem like the CSS: the phone's text size moves both together.
const query = "(width < 48rem)";

function subscribe(onChange: () => void) {
  const mql = window.matchMedia(query);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

/** True below the md breakpoint, where the sidebar becomes a sheet. */
export function useIsMobile() {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}
