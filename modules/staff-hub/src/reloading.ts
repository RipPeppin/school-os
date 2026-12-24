import type { Query } from "@tanstack/react-query";
import { errorKind } from "@school-os/contract";

export const refused = (error: unknown) => ["forbidden", "notFound"].includes(errorKind(error));

const again = new WeakSet<Query>();
/** Loads once more when the running load arrives: its answer may be from before the change. */
function reloadAfter(query: Query) {
  if (again.has(query)) return;
  again.add(query);
  query.promise
    ?.then(() => setTimeout(() => query.isActive() && query.fetch().catch(() => undefined)))
    .catch(() => undefined)
    .finally(() => again.delete(query));
}

/**
 * What a live change may load again: not a load that failed with nothing to show. Starting it again
 * clears its error, so in a busy school "Try again" would keep turning back into "loading". Nor one
 * that is already trying again after a failure: each change would start its tries over, and "Try
 * again" would never show (issue 998). A refusal is asked again, so what comes back when access does
 * still appears. Reconnecting the live stream reloads failed ones too, all but the staff directory;
 * the polling fallback doesn't.
 */
export function worthReloading(query: Query) {
  const { status, data, error, fetchStatus, fetchFailureCount } = query.state;
  if (fetchStatus === "fetching" && fetchFailureCount > 0) {
    reloadAfter(query);
    return false;
  }
  return status !== "error" || data !== undefined || refused(error);
}
