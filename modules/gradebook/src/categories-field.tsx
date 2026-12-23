import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { sameCategoryName } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { ErrorText } from "@school-os/ui/components/error-text";
import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";

const MAX = 30;

const focus = (el: HTMLElement | null) => el?.focus();

/** A category as it is typed: weights as percentages, and what it was when the editor opened. */
export type CategoryDraft = {
  key: string;
  name: string;
  percent: string;
  drop: string;
  saved?: { id?: string | undefined; weight: number; work: number };
};

/** A 0–1 weight as a percentage, to two decimals. */
export const percentOf = (weight: number) => String(Math.round(weight * 10_000) / 100);

export const draftCategories = (
  list: readonly {
    id?: string;
    name: string;
    weight: number;
    dropLowest?: number;
    work?: number;
  }[],
): CategoryDraft[] =>
  list.map(({ id, name, weight, dropLowest = 0, work = 0 }) => ({
    key: id ?? name,
    name,
    percent: percentOf(weight),
    drop: String(dropLowest),
    saved: { id, weight, work },
  }));

const reweighed = (d: CategoryDraft) => !!d.saved && percentOf(d.saved.weight) !== d.percent;

/** Did the weight of a category that was already there change? That moves averages. */
export const weightsChanged = (drafts: CategoryDraft[]) => drafts.some(reweighed);

/** What to save. A weight nobody touched goes back exactly as it was, not rounded. */
export const categoriesToSave = (drafts: CategoryDraft[]) =>
  drafts.map((d) => ({
    ...(d.saved?.id && { id: d.saved.id }),
    name: d.name.trim(),
    weight: d.saved && !reweighed(d) ? d.saved.weight : Number(d.percent) / 100,
    dropLowest: Number(d.drop) || 0,
  }));

const repeated = (drafts: CategoryDraft[], d: CategoryDraft) =>
  !!d.name.trim() && drafts.some((o) => o !== d && sameCategoryName(o.name, d.name));

const totalOf = (drafts: CategoryDraft[]) =>
  Math.round(drafts.reduce((sum, d) => sum + (Number(d.percent) || 0), 0) * 100) / 100;

/** The inputs check themselves; this is what only the whole list can get wrong. */
export const categoriesProblem = (drafts: CategoryDraft[]) =>
  drafts.some((d) => repeated(drafts, d)) ? "repeated" : totalOf(drafts) > 0 ? null : "noWeight";

/** The list of grade categories with their weights: a class's own, or the school's standard one (issue 861). */
export function CategoriesField({
  value,
  onChange,
  help,
  drops = false,
}: {
  value: CategoryDraft[];
  onChange: (next: CategoryDraft[]) => void;
  help: string;
  /** Also ask how many low scores each category drops. */
  drops?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  const addButton = useRef<HTMLButtonElement>(null);
  // Counted, as crypto.randomUUID needs HTTPS.
  const [added, setAdded] = useState(0);
  /** The category somebody tried to remove while it has work. */
  const [kept, setKept] = useState<string>();
  const total = totalOf(value);
  const problem = categoriesProblem(value);
  const change = (key: string, set: Partial<CategoryDraft>) =>
    onChange(value.map((d) => (d.key === key ? { ...d, ...set } : d)));

  return (
    <FieldSet>
      <FieldLegend variant="label">{t("classes.gradebook.categories.title")}</FieldLegend>
      <FieldDescription>{help}</FieldDescription>
      <ul className="flex flex-col gap-4">
        {value.map((d) => (
          <li key={d.key} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-end gap-2">
              <Field className="min-w-40 flex-1 large-text:min-w-[min(10rem,100%)]">
                <FieldLabel htmlFor={`${id}-name-${d.key}`}>
                  {t("classes.gradebook.categories.name")}
                </FieldLabel>
                <Input
                  id={`${id}-name-${d.key}`}
                  dir="auto"
                  value={d.name}
                  required
                  pattern=".*\S.*"
                  maxLength={100}
                  // A new row starts where the person types next.
                  ref={d.key === `new-${added}` ? focus : undefined}
                  aria-invalid={repeated(value, d) || undefined}
                  onChange={(e) => change(d.key, { name: e.target.value })}
                />
              </Field>
              <Field className="w-24">
                <FieldLabel htmlFor={`${id}-weight-${d.key}`}>
                  {t("classes.gradebook.categories.weight")}
                </FieldLabel>
                <Input
                  id={`${id}-weight-${d.key}`}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={100}
                  step="any"
                  required
                  value={d.percent}
                  onChange={(e) => change(d.key, { percent: e.target.value })}
                />
              </Field>
              {drops && (
                <Field className="w-28">
                  <FieldLabel htmlFor={`${id}-drop-${d.key}`}>
                    {t("classes.gradebook.categories.drop")}
                  </FieldLabel>
                  <Input
                    id={`${id}-drop-${d.key}`}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={50}
                    step={1}
                    value={d.drop}
                    onChange={(e) => change(d.key, { drop: e.target.value })}
                  />
                </Field>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("classes.gradebook.categories.remove", {
                  name: d.name || t("classes.gradebook.categories.unnamed"),
                })}
                onClick={() => {
                  if (d.saved?.work) setKept(d.key);
                  else {
                    onChange(value.filter((o) => o.key !== d.key));
                    addButton.current?.focus();
                  }
                }}
              >
                <Trash2Icon aria-hidden />
              </Button>
            </div>
            {kept === d.key && !!d.saved?.work && (
              <ErrorText>
                {t("classes.gradebook.categories.hasWork", { count: d.saved.work, name: d.name })}
              </ErrorText>
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          ref={addButton}
          type="button"
          variant="outline"
          size="sm"
          disabled={value.length >= MAX}
          onClick={() => {
            setAdded(added + 1);
            onChange([...value, { key: `new-${added + 1}`, name: "", percent: "", drop: "0" }]);
          }}
        >
          <PlusIcon data-icon="inline-start" />
          {t("classes.gradebook.categories.add")}
        </Button>
        <p className="text-sm font-medium tabular-nums">
          {t("classes.gradebook.categories.total", { total })}
        </p>
      </div>
      {problem ? (
        <ErrorText>{t(`classes.gradebook.categories.${problem}`)}</ErrorText>
      ) : (
        total !== 100 && (
          <FieldDescription>{t("classes.gradebook.categories.notHundred")}</FieldDescription>
        )
      )}
    </FieldSet>
  );
}
