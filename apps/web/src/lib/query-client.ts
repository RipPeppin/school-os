// The app's cache of server answers, and what it does when the server refuses the person (issue 732).
import { errorKind } from "@school-os/contract";
import {
  type DefaultOptions,
  type Mutation,
  MutationCache,
  type Query,
  QueryCache,
  QueryClient,
} from "@tanstack/react-query";

/** The class an answer is about: undefined for a question that names none. */
const classOf = ({ queryKey }: Pick<Query, "queryKey">): unknown => {
  const details = queryKey[1];
  const input = details && typeof details === "object" ? Reflect.get(details, "input") : undefined;
  return input && typeof input === "object" ? Reflect.get(input, "sectionId") : undefined;
};

/** The class list and class rosters: they say which classes are the person's to open. */
const saysWhichClasses = ({ queryKey: [path] }: Pick<Query, "queryKey">) =>
  Array.isArray(path) && path[0] === "core" && (path[1] === "sections" || path[1] === "roster");

/**
 * A refusal (403) can mean the person just lost access, such as cover taken back or a role removed.
 * A refused refetch drops the answer it had, so the page shows the refusal, not the old names. That,
 * a refused change and a refused class page then ask again what the person may see (`recheckAccess`).
 */
export function createQueryClient(options: {
  defaultOptions: DefaultOptions;
  onChangeError?: (error: Error, change: Mutation<unknown, unknown>) => void;
}) {
  // The queries the running recheck asks again: their refusals are its result, not a reason for another.
  let asking: ReadonlySet<unknown> = new Set();
  // Queries refused from the start that set off a recheck since the app last learned of a class.
  const checked = new Set<string>();

  /**
   * A first answer that is a refusal: lost access, or a page this role never could open? It is worth
   * a recheck only while the app holds a class list or roster, on screen or for the same class, and
   * once until the next one arrives (a recheck's own don't count). So opening a page that is never
   * allowed again and again rechecks once, not on each visit.
   */
  const mayHaveLostClass = (refused: Pick<Query, "queryKey" | "queryHash">) =>
    !checked.has(refused.queryHash) &&
    queryClient.getQueryCache().findAll({
      predicate: (held) =>
        saysWhichClasses(held) &&
        held.state.data !== undefined &&
        (held.getObserversCount() > 0 ||
          (classOf(held) !== undefined && classOf(held) === classOf(refused))),
    }).length > 0;

  const queryClient: QueryClient = new QueryClient({
    defaultOptions: options.defaultOptions,
    queryCache: new QueryCache({
      onSuccess: (_answer, query) => {
        if (saysWhichClasses(query) && !asking.has(query)) checked.clear();
      },
      onError: (error, query) => {
        if (errorKind(error) !== "forbidden") return;
        const hadAnswer = query.state.data !== undefined;
        if (hadAnswer) query.setState({ data: undefined });
        if (asking.has(query)) return;
        if (hadAnswer) void recheckAccess();
        else if (mayHaveLostClass(query)) {
          checked.add(query.queryHash);
          void recheckAccess();
        }
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _input, _context, change) => options.onChangeError?.(error, change),
      // Settled, not onError: it runs after the change's own onError has put old data back.
      onSettled: (_result, error) => {
        if (error && errorKind(error) === "forbidden") void recheckAccess();
      },
    }),
  });

  /**
   * Forgets every answer no screen is using and asks again for those on screen, as an invalidation
   * would. Nothing on screen is cleared first, so a refusal that has nothing to do with lost access
   * changes nothing people see. One try each, and a class list or roster that can't be confirmed is
   * dropped: an outage must not leave a class open after its refusal, even over unsaved text.
   */
  const recheck = async () => {
    queryClient.removeQueries({ predicate: (query) => query.getObserversCount() === 0 });
    const onScreen = queryClient.getQueryCache().findAll({
      type: "active",
      // Without an answer there is nothing to lose, and a first load's retries would hold this up.
      predicate: (query) => query.state.data !== undefined && !query.isStatic(),
    });
    asking = new Set(onScreen);
    await Promise.all(
      onScreen.map(async (query) => {
        const answer = query
          .fetch({ ...query.options, retry: false }, { cancelRefetch: true })
          .catch(() => {
            if (saysWhichClasses(query) && query.state.status === "error")
              query.setState({ data: undefined });
          });
        // Offline, it waits for the connection; the recheck doesn't.
        if (query.state.fetchStatus !== "paused") await answer;
      }),
    );
    asking = new Set();
  };

  let running: Promise<void> | undefined;
  let again: Promise<void> | undefined;
  /** One at a time. Asked for during another, it runs once more after it: that one may have asked too early. */
  const recheckAccess = (): Promise<void> => {
    if (running)
      return (again ??= running.then(() => {
        again = undefined;
        return recheckAccess();
      }));
    return (running = recheck().finally(() => {
      running = undefined;
    }));
  };
  return { queryClient, recheckAccess };
}
