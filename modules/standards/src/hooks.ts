// The only file in this module that talks to the API (ADR 0002).
import { useInfiniteQuery, type UseInfiniteQueryResult } from "@tanstack/react-query";
import type { SectionId } from "@school-os/contract";
import { useApi } from "@school-os/contract/react";

/** What "Show more" needs from a list that loads a page at a time. */
export type Paged = Pick<
  UseInfiniteQueryResult,
  "error" | "fetchNextPage" | "hasNextPage" | "isFetchingNextPage" | "isFetchNextPageError"
>;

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

/** The class's coverage, a page at a time. Asked again on every visit: tags and grades change on other screens. */
export function useCoverage(sectionId: SectionId) {
  const api = useApi();
  return useInfiniteQuery(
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
}

/** Is it still unknown whether to show the picker? It would push a form's Save button down mid-click. */
export const useStandardsLoading = (sectionId: SectionId) =>
  useStandardChoices(sectionId).isLoading;

/** Does the school have standards to pick? False until known. */
export const useStandardsOn = (sectionId: SectionId) =>
  (useStandardChoices(sectionId).data?.pages[0]?.total ?? 0) > 0;
