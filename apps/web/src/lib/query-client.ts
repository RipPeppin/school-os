// The app's cache of server answers, and what it does when the server refuses the person (issue 732).
import { errorKind } from "@school-os/contract";
import {
  type DefaultOptions,
  type Mutation,
  MutationCache,
  QueryCache,
  QueryClient,
} from "@tanstack/react-query";

/**
 * A refusal (403) can mean the person just lost access, such as cover taken back or a role removed:
 * - A refused refetch drops the answer it had, so the page shows the refusal, not the old names.
 * - A refused change asks again what they may still see (`recheckAccess`).
 * A page refused from the start had no answer to drop, and an outage or a lost connection keeps it.
 */
export function createQueryClient(options: {
  defaultOptions: DefaultOptions;
  onChangeError?: (error: Error, change: Mutation<unknown, unknown>) => void;
}): QueryClient {
  const queryClient = new QueryClient({
    defaultOptions: options.defaultOptions,
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (errorKind(error) === "forbidden" && query.state.data !== undefined)
          query.setState({ data: undefined });
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _input, _context, change) => options.onChangeError?.(error, change),
      // Settled, not onError: it runs after the change's own onError has put old data back.
      onSettled: (_result, error) => {
        if (error && errorKind(error) === "forbidden") void recheckAccess(queryClient);
      },
    }),
  });
  return queryClient;
}

/**
 * Forgets every answer no screen is using and asks again for those on screen. Nothing on screen is
 * cleared first, so a refusal that has nothing to do with lost access changes nothing people see.
 * One try each: with retries, an outage would leave a class open for seconds after its refusal.
 */
export async function recheckAccess(queryClient: QueryClient): Promise<void> {
  queryClient.removeQueries({ predicate: (query) => query.getObserversCount() === 0 });
  const onScreen = queryClient
    .getQueryCache()
    .findAll({ type: "active", predicate: (query) => !query.isDisabled() });
  await Promise.allSettled(
    onScreen.map((query) =>
      query.fetch({ ...query.options, retry: false }, { cancelRefetch: true }),
    ),
  );
}
