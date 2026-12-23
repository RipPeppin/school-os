import { useId, useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { SlidersHorizontalIcon } from "lucide-react";
import { changedVersion, type ClassGradingRules, errorKind } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@school-os/ui/components/dialog";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { QueryError } from "@school-os/ui/components/query-error";
import { SaveProblem } from "@school-os/ui/components/save-problem";
import { toast } from "@school-os/ui/components/toast";

import {
  CategoriesField,
  categoriesProblem,
  categoriesToSave,
  draftCategories,
  percentOf,
  weightsChanged,
} from "./categories-field.tsx";
import { useGradingRules, useLoadTheirs, useMe, useSetGradingRules } from "./hooks.ts";

/** A class's categories (issue 861) and its late, missing and drop-lowest rules (issue 204). */
export function GradingRulesDialog({ sectionId }: { sectionId: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <SlidersHorizontalIcon aria-hidden />
        {t("classes.gradebook.rules.open")}
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("classes.gradebook.rules.title")}</DialogTitle>
        </DialogHeader>
        <RulesEditor sectionId={sectionId} onSaved={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

const focus = (el: HTMLElement | null) => el?.focus();

/** Loads the rules afresh each time the dialog opens. */
function RulesEditor({ sectionId, onSaved }: { sectionId: string; onSaved: () => void }) {
  const { t, i18n } = useTranslation();
  const { school, today } = useMe();
  const closed = school.gradingPeriods.filter((p) => p.endsOn < today).map((p) => p.name);
  const rules = useGradingRules(sectionId);
  const { round, theirs } = useLoadTheirs(rules.refetch);
  if (!rules.data)
    return rules.isError ? (
      <QueryError kind={errorKind(rules.error)} onRetry={rules.refetch} />
    ) : (
      <ListSkeleton rows={4} />
    );
  const { closedRules } = rules.data;
  const effect = closed.length
    ? t(
        closedRules === "keep"
          ? "classes.gradebook.rules.descriptionClosed"
          : "classes.gradebook.rules.descriptionClosedChange",
        { periods: new Intl.ListFormat(i18n.language).format(closed) },
      )
    : t("classes.gradebook.rules.description");
  return (
    <div
      key={round}
      tabIndex={-1}
      ref={round ? focus : undefined}
      className="flex flex-col gap-4 outline-none"
    >
      <DialogDescription>{effect}</DialogDescription>
      <RulesForm
        sectionId={sectionId}
        opened={rules.data}
        closedRules={closedRules}
        effect={effect}
        onSaved={onSaved}
        theirs={theirs}
      />
    </div>
  );
}

function RulesForm({
  sectionId,
  opened,
  closedRules,
  effect,
  onSaved,
  theirs,
}: {
  sectionId: string;
  opened: ClassGradingRules;
  /** The school's choice as the dialog says it now, which a save is refused without (issue 893). */
  closedRules: ClassGradingRules["closedRules"];
  /** The dialog's words for what a save changes. */
  effect: string;
  onSaved: () => void;
  theirs: { load: () => void; pending: boolean; failed: boolean };
}) {
  const { t } = useTranslation();
  const ids = useId();
  // What the form started from: a later refresh doesn't change it under the person's hands.
  const [{ mayChangeCategories, closedRules: first, version, ...start }] = useState(opened);
  const [late, setLate] = useState(String(start.latePercentPerDay));
  const [missing, setMissing] = useState(String(start.missingPercent));
  const [categories, setCategories] = useState(() => draftCategories(start.categories));
  const save = useSetGradingRules();
  const { school, today } = useMe();
  const closedMove =
    closedRules === "change" && school.gradingPeriods.some((p) => p.endsOn < today);
  // After the year's last day every average stays, unless the school lets closed quarters change.
  const averagesMove =
    weightsChanged(categories) &&
    (closedMove || school.gradingPeriods.some((p) => p.endsOn >= today));
  const changed = changedVersion(save.error);

  const send = (over: string) => {
    if (save.isPending || theirs.pending || categoriesProblem(categories)) return;
    save.mutate(
      {
        sectionId,
        // The inputs' min, max and step keep these in range; an empty box means 0.
        latePercentPerDay: Number(late) || 0,
        missingPercent: Number(missing) || 0,
        categories: categoriesToSave(categories),
        version: over,
        closedRules,
      },
      {
        onSuccess: () => {
          onSaved();
          toast.add({ title: t("classes.gradebook.rules.saved"), type: "success" });
        },
      },
    );
  };
  const kind = errorKind(save.error);
  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        send(version);
      }}
      className="flex flex-col gap-4"
    >
      <FieldGroup inert={theirs.pending}>
        {mayChangeCategories ? (
          <CategoriesField
            value={categories}
            onChange={setCategories}
            help={t("classes.gradebook.rules.categoriesHelp")}
            drops
          />
        ) : (
          <FieldSet>
            <FieldLegend variant="label">{t("classes.gradebook.rules.drop")}</FieldLegend>
            <FieldDescription>
              {t("classes.gradebook.rules.dropHelp")} {t("classes.gradebook.rules.schoolSets")}
            </FieldDescription>
            <div className="grid gap-3 sm:grid-cols-3">
              {categories.map((c) => (
                <Field key={c.key}>
                  <FieldLabel htmlFor={`${ids}-drop-${c.key}`}>
                    {t("classes.gradebook.categories.nameAndWeight", {
                      name: c.name,
                      weight: percentOf(c.saved?.weight ?? 0),
                    })}
                  </FieldLabel>
                  <Input
                    id={`${ids}-drop-${c.key}`}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={50}
                    step={1}
                    value={c.drop}
                    onChange={(e) =>
                      setCategories((all) =>
                        all.map((o) => (o.key === c.key ? { ...o, drop: e.target.value } : o)),
                      )
                    }
                  />
                </Field>
              ))}
            </div>
          </FieldSet>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor={`${ids}-late`}>{t("classes.gradebook.rules.late")}</FieldLabel>
            <Input
              id={`${ids}-late`}
              type="number"
              inputMode="decimal"
              min={0}
              max={100}
              step="any"
              value={late}
              onChange={(e) => setLate(e.target.value)}
              aria-describedby={`${ids}-late-help`}
            />
            <FieldDescription id={`${ids}-late-help`}>
              {t("classes.gradebook.rules.lateHelp")}
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor={`${ids}-missing`}>
              {t("classes.gradebook.rules.missing")}
            </FieldLabel>
            <Input
              id={`${ids}-missing`}
              type="number"
              inputMode="decimal"
              min={0}
              max={100}
              step="any"
              value={missing}
              onChange={(e) => setMissing(e.target.value)}
              aria-describedby={`${ids}-missing-help`}
            />
            <FieldDescription id={`${ids}-missing-help`}>
              {t("classes.gradebook.rules.missingHelp")}
            </FieldDescription>
          </Field>
        </div>
      </FieldGroup>
      {/* Always there, so a screen reader hears it when a weight changes. */}
      <output className="block text-sm font-medium">
        {averagesMove &&
          t(
            closedMove
              ? "classes.gradebook.rules.averagesChangeClosed"
              : "classes.gradebook.rules.averagesChange",
          )}
      </output>
      {save.isError && (
        <SaveProblem
          kind={kind}
          refused={t(
            kind === "categoryInUse"
              ? "errors.categoryInUse"
              : kind === "forbidden"
                ? "classes.gradebook.rules.notAllowed"
                : "classes.gradebook.rules.failed",
          )}
          note={closedRules !== first && effect}
          theirs={theirs}
          onSaveMine={() => changed !== undefined && send(changed)}
        />
      )}
      <DialogFooter>
        <DialogClose render={<Button variant="ghost" type="button" />}>
          {t("classes.gradebook.rules.cancel")}
        </DialogClose>
        <Button type="submit" disabled={save.isPending || changed !== undefined}>
          {save.isPending ? t("classes.gradebook.rules.saving") : t("classes.gradebook.rules.save")}
        </Button>
      </DialogFooter>
    </form>
  );
}
