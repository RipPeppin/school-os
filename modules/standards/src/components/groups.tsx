import { errorKind, type StandardChoice } from "@school-os/contract";
import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { ErrorText } from "@school-os/ui/components/error-text";

import type { Paged } from "../hooks.ts";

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

/** Standards under their set and headings; `renderItem` draws one, as an `li`. */
export function StandardGroups<T extends StandardChoice>({
  id,
  standards,
  renderItem,
}: {
  id: string;
  standards: readonly T[];
  renderItem: (standard: T) => ReactNode;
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
        {group.standards.map((standard) => renderItem(standard))}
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
  found: Paged;
  standards: readonly { id: string }[];
}) {
  const { t } = useTranslation();
  // The button goes away on the last page, so the standard after the last one shown takes the focus.
  // Tags changed meanwhile can move or drop that one, or leave nothing after it.
  const asked = useRef<{ id: string | undefined; count: number }>(undefined);
  useEffect(() => {
    if (!asked.current) return;
    const { id: last, count } = asked.current;
    const at = standards.findIndex((standard) => standard.id === last);
    const first =
      standards[at < 0 ? count - 1 : at + 1] ?? (found.hasNextPage ? undefined : standards.at(-1));
    if (!first) return;
    asked.current = undefined;
    // Someone who went on to type, such as a search, keeps their place.
    if (document.activeElement instanceof HTMLInputElement) return;
    document.getElementById(`${id}-${first.id}`)?.focus();
  }, [id, standards, found.hasNextPage]);
  return (
    <>
      {found.isFetchNextPageError && <ErrorText>{t(`errors.${errorKind(found.error)}`)}</ErrorText>}
      {found.hasNextPage && (
        <Button
          type="button"
          variant="outline"
          className="self-start max-sm:min-h-11"
          aria-busy={found.isFetchingNextPage}
          onClick={() => {
            if (found.isFetchingNextPage) return;
            asked.current = { id: standards.at(-1)?.id, count: standards.length };
            void found.fetchNextPage();
          }}
        >
          {found.isFetchingNextPage ? t("common.loading") : t("standards.tag.more")}
        </Button>
      )}
    </>
  );
}
