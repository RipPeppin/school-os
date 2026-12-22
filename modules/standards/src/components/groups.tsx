import { errorKind, type StandardChoice } from "@school-os/contract";
import type { UseInfiniteQueryResult } from "@tanstack/react-query";
import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { ErrorText } from "@school-os/ui/components/error-text";

/** Standards in a row that sit under the same heading. */
function grouped<T extends StandardChoice>(standards: readonly T[]) {
  const groups: { key: string; first: T; standards: T[] }[] = [];
  for (const standard of standards) {
    const under = `${standard.setTitle}\n${standard.headings.at(-1)?.id ?? ""}`;
    const last = groups.at(-1);
    if (last?.key === under) last.standards.push(standard);
    else groups.push({ key: under, first: standard, standards: [standard] });
  }
  return groups;
}

/** Standards under their set and headings; `item` draws one, as an `li`. */
export function StandardGroups<T extends StandardChoice>({
  id,
  standards,
  item,
}: {
  id: string;
  standards: readonly T[];
  item: (standard: T) => ReactNode;
}) {
  return grouped(standards).map((group, i) => (
    <div key={`${i}-${group.key}`} className="flex flex-col gap-3">
      <div
        id={`${id}-group-${i}`}
        className="flex flex-col gap-0.5 rounded-md bg-muted px-2 py-1.5 text-sm"
      >
        <span dir="auto" className="text-xs text-muted-foreground">
          {group.first.setTitle}
        </span>
        {group.first.headings.map((heading) => (
          <span key={heading.id} dir="auto" className="font-medium break-words">
            {heading.code && <bdi>{heading.code}</bdi>} {heading.text}
          </span>
        ))}
      </div>
      <ul aria-labelledby={`${id}-group-${i}`} className="flex flex-col gap-3 ps-2">
        {group.standards.map((standard) => item(standard))}
      </ul>
    </div>
  ));
}

/** Loads the next page of `standards`. Each is on the page as the element `<id>-<standard's ID>`. */
export function ShowMore({
  id,
  found,
  standards,
}: {
  id: string;
  found: Pick<
    UseInfiniteQueryResult,
    "error" | "fetchNextPage" | "hasNextPage" | "isFetchingNextPage" | "isFetchNextPageError"
  >;
  standards: readonly { id: string }[];
}) {
  const { t } = useTranslation();
  // The button goes away on the last page, so the first new standard takes the focus.
  const asked = useRef<number>(undefined);
  useEffect(() => {
    const first = asked.current === undefined ? undefined : standards[asked.current];
    if (!first) return;
    asked.current = undefined;
    document.getElementById(`${id}-${first.id}`)?.focus();
  }, [id, standards]);
  return (
    <>
      {found.isFetchNextPageError && <ErrorText>{t(`errors.${errorKind(found.error)}`)}</ErrorText>}
      {found.hasNextPage && (
        <Button
          type="button"
          variant="outline"
          className="self-start"
          aria-busy={found.isFetchingNextPage}
          onClick={() => {
            if (found.isFetchingNextPage) return;
            asked.current = standards.length;
            void found.fetchNextPage();
          }}
        >
          {found.isFetchingNextPage ? t("common.loading") : t("standards.tag.more")}
        </Button>
      )}
    </>
  );
}
