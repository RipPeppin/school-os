// The only file in this module that talks to the API (ADR 0002).
import { useInfiniteQuery, type UseInfiniteQueryResult } from "@tanstack/react-query";
import { COVERAGE_STATES, type SectionId } from "@school-os/contract";
import { useApi } from "@school-os/contract/react";
import { useState } from "react";

/** What "Show more" needs from a list that loads a page at a time. */
export type Paged = Pick<
  UseInfiniteQueryResult,
  "error" | "hasNextPage" | "isFetchingNextPage" | "isFetchNextPageError"
> & { fetchNextPage: () => Promise<unknown> };

/** Standards a class's work can be tagged with, a page at a time: its own, or a search of every set that is on. */
export function useStandardChoices(sectionId: SectionId, query = "") {
  const api = useApi();
  return useInfiniteQuery(
    api.standards.choices.infiniteOptions({
      input: (offset: number) => ({ sectionId, offset, ...(query && { query }) }),
      initialPageParam: 0,
      getNextPageParam: (last, pages) => {
        const loaded = pages.reduce((sum, page) => sum + page.choices.length, 0);
        return last.choices.length > 0 && loaded < last.total ? loaded : undefined;
      },
    }),
  );
}

/**
 * The class's coverage, a page at a time. Asked again on every visit: tags and grades change on other screens.
 * When they changed since the first page, "Show more" loads every page again, once, and the last whole
 * answer stays until that is done: counts from one moment never sit above rows from another.
 */
export function useCoverage(sectionId: SectionId) {
  const api = useApi();
  const query = useInfiniteQuery(
    api.standards.coverage.infiniteOptions({
      input: (offset: number) => ({ sectionId, offset }),
      initialPageParam: 0,
      getNextPageParam: (last, pages) => {
        const loaded = pages.reduce((sum, page) => sum + page.standards.length, 0);
        const total = Object.values(last.counts).reduce((sum, count) => sum + count, 0);
        return last.standards.length > 0 && loaded < total ? loaded : undefined;
      },
      refetchOnMount: "always",
    }),
  );
  type Data = typeof query.data;
  const changed = (d: Data) =>
    COVERAGE_STATES.some((state) => d?.pages[0]?.counts[state] !== d?.pages.at(-1)?.counts[state]);
  // `last` shows while "Show more" loads, and in place of `mixed` when loading every page again failed.
  // A visit that ended before that can leave a mixed answer in the cache: nothing shows until it is replaced.
  const [held, setHeld] = useState<{ last: Data; mixed?: Data } | undefined>(() =>
    changed(query.data) ? { last: undefined, mixed: query.data } : undefined,
  );
  const loading = !!held && !held.mixed;
  const failed = !!held?.mixed && held.mixed === query.data;
  const data = loading || failed ? held.last : query.data;
  const fetchNextPage = async () => {
    setHeld({ last: data });
    if (!failed) {
      const next = await query.fetchNextPage();
      if (next.isError || !changed(next.data)) {
        setHeld(undefined);
        return;
      }
    }
    const again = await query.refetch();
    setHeld(again.isError ? { last: data, mixed: again.data } : undefined);
  };
  return {
    ...query,
    data,
    fetchNextPage,
    hasNextPage: loading || failed || query.hasNextPage,
    isFetchingNextPage: loading,
    isFetchNextPageError: failed || query.isFetchNextPageError,
  };
}

/** Is it still unknown whether to show the picker? It would push a form's Save button down mid-click. */
export const useStandardsLoading = (sectionId: SectionId) =>
  useStandardChoices(sectionId).isLoading;

/** Does the school have standards to pick? False until known. */
export const useStandardsOn = (sectionId: SectionId) =>
  (useStandardChoices(sectionId).data?.pages[0]?.total ?? 0) > 0;
