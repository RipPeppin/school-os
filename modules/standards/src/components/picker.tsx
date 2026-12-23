import { errorKind, type SectionId } from "@school-os/contract";
import { useEffect, useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@school-os/ui/components/badge";
import { Button } from "@school-os/ui/components/button";
import { Checkbox } from "@school-os/ui/components/checkbox";
import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { QueryError } from "@school-os/ui/components/query-error";

import { useStandardChoiceList, useStandardChoices } from "../hooks.ts";
import type { TickedStandards, TickRow } from "../ticked.ts";
import { ShowMore, StandardGroups } from "./groups.tsx";
import { SetNotices, StandardText } from "./list.tsx";

/**
 * Tags a unit or an assignment with curriculum standards, inside its editor. Shows nothing in a school
 * with no standards to pick, unless the work already has some.
 */
export function StandardsPicker({
  sectionId,
  standards,
  unavailable,
}: {
  sectionId: SectionId;
  standards: TickedStandards;
  /** The ones the last save was refused for. The editor says so by its Save button. */
  unavailable: readonly string[];
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const panel = useId();
  const mine = useStandardChoices(sectionId);
  const { rows, ticked, tick } = standards;
  const none = mine.data?.pages[0]?.total === 0;
  if (rows.length === 0 && (none || mine.isPending)) return null;
  const refused = unavailable.filter((id) => ticked.has(id));
  const chosen = rows.length > 0 && (
    <div className="flex flex-col gap-3">
      <p id={`${panel}-chosen`} className="text-sm font-medium">
        {t("standards.tag.chosen")}
      </p>
      <ul aria-labelledby={`${panel}-chosen`} className="flex flex-col gap-3">
        {rows.map((row) => (
          <TickRowItem
            key={row.id}
            standard={row}
            checked={ticked.has(row.id)}
            refused={refused.includes(row.id)}
            onTick={(on) => tick(row, on)}
          />
        ))}
      </ul>
    </div>
  );
  return (
    <FieldSet className="min-w-0 gap-3">
      <FieldLegend variant="label">{t("standards.title")}</FieldLegend>
      <FieldDescription>{t("standards.tag.help")}</FieldDescription>
      {none ? (
        <p className="text-sm text-muted-foreground">{t("standards.tag.allOff")}</p>
      ) : mine.isError && !mine.data ? (
        <QueryError kind={errorKind(mine.error)} onRetry={mine.refetch} />
      ) : (
        <Button
          type="button"
          variant="outline"
          className="self-start"
          aria-expanded={open}
          aria-controls={open ? panel : undefined}
          onClick={() => setOpen(!open)}
        >
          {open ? t("standards.tag.close") : t("standards.tag.open")}
        </Button>
      )}
      {/* The chosen ones go under the list, so a tick doesn't move the standards someone is ticking. */}
      {open && !none ? (
        <Choices id={panel} sectionId={sectionId} standards={standards}>
          {chosen}
        </Choices>
      ) : (
        <>
          {chosen}
          <SetNotices standards={rows} />
        </>
      )}
    </FieldSet>
  );
}

function TickRowItem({
  standard,
  checked,
  refused = false,
  id: given,
  onTick,
}: {
  standard: TickRow;
  checked: boolean;
  refused?: boolean;
  id?: string;
  onTick: (on: boolean) => void;
}) {
  const { t } = useTranslation();
  const own = useId();
  const id = given ?? own;
  return (
    <li className="flex items-start gap-2">
      <Checkbox id={id} className="mt-0.5" checked={checked} onCheckedChange={onTick} />
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        <StandardText {...standard} />
        {refused && <Badge variant="destructive">{t("standards.tag.refused")}</Badge>}
      </label>
    </li>
  );
}

const TYPING_MS = 250;

/** The list to tick from, then `children`, then the notices of every set either shows. */
function Choices({
  id,
  sectionId,
  standards,
  children,
}: {
  id: string;
  sectionId: SectionId;
  standards: TickedStandards;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const later = setTimeout(() => setQuery(text.trim()), TYPING_MS);
    return () => clearTimeout(later);
  }, [text]);
  const found = useStandardChoiceList(sectionId, query);
  const pages = found.data?.pages;
  const choices = pages?.flatMap((page) => page.choices) ?? [];
  const first = pages?.[0];
  return (
    <>
      <div id={id} className="flex flex-col gap-3">
        <Field>
          <FieldLabel htmlFor={`${id}-search`}>{t("standards.tag.search")}</FieldLabel>
          <Input
            id={`${id}-search`}
            type="search"
            dir="auto"
            autoComplete="off"
            maxLength={200}
            value={text}
            onChange={(e) => setText(e.target.value)}
            // Enter would save the unit or assignment around it.
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
          />
        </Field>
        <output className="block text-sm text-muted-foreground">
          {!first
            ? null
            : query
              ? first.total === 0
                ? t("standards.tag.nothing")
                : t("standards.tag.found", { count: first.total })
              : first.forClass
                ? t("standards.tag.forClass", { count: first.total })
                : t("standards.tag.noMatch", { count: first.total })}
        </output>
        {found.isError && !found.data ? (
          <QueryError kind={errorKind(found.error)} onRetry={found.refetch} />
        ) : !found.data ? (
          <ListSkeleton rows={3} announce />
        ) : (
          choices.length > 0 && (
            <div className="flex max-h-96 flex-col gap-4 overflow-y-auto rounded-lg border p-3">
              <StandardGroups
                id={id}
                standards={choices}
                renderItem={(choice) => (
                  <TickRowItem
                    key={choice.id}
                    id={`${id}-${choice.id}`}
                    standard={{ ...choice, retired: false }}
                    checked={standards.ticked.has(choice.id)}
                    onTick={(on) => standards.tick({ ...choice, retired: false }, on)}
                  />
                )}
              />
              <ShowMore id={id} found={found} standards={choices} />
            </div>
          )
        )}
      </div>
      {children}
      <SetNotices standards={[...choices, ...standards.rows]} />
    </>
  );
}
