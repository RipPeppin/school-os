// The only file in this module that talks to the API (ADR 0002).
import { useInfiniteQuery } from "@tanstack/react-query";
import type { SectionId } from "@school-os/contract";
import { useApi } from "@school-os/contract/react";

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

/** Is it still unknown whether to show the picker? It would push a form's Save button down mid-click. */
export const useStandardsLoading = (sectionId: SectionId) =>
  useStandardChoices(sectionId).isLoading;

/** Does the school have standards to pick? False until known. */
export const useStandardsOn = (sectionId: SectionId) =>
  (useStandardChoices(sectionId).data?.pages[0]?.total ?? 0) > 0;
