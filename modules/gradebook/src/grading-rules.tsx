import { useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { SlidersHorizontalIcon } from "lucide-react";
import type { Category, GradingRules } from "@school-os/contract";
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
import { ErrorText } from "@school-os/ui/components/error-text";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { toast } from "@school-os/ui/components/toast";

import { useSetGradingRules } from "./hooks.ts";

/** A class's late and missing rules and how many low scores each category drops (issue 204). */
export function GradingRulesDialog({
  sectionId,
  rules,
  categories,
}: {
  sectionId: string;
  rules: GradingRules;
  categories: Category[];
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const save = useSetGradingRules();

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (save.isPending) return;
    const form = new FormData(e.currentTarget);
    // The inputs' min, max and step keep these in range; an empty box means 0.
    const num = (key: string) => Number(form.get(key) ?? 0) || 0;
    save.mutate(
      {
        sectionId,
        latePercentPerDay: num("late"),
        missingPercent: num("missing"),
        dropLowest: Object.fromEntries(categories.map((c) => [c.id, num(`drop-${c.id}`)])),
      },
      {
        onSuccess: () => {
          setOpen(false);
          toast.add({ title: t("classes.gradebook.rules.saved"), type: "success" });
        },
      },
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        save.reset();
      }}
    >
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <SlidersHorizontalIcon aria-hidden />
        {t("classes.gradebook.rules.open")}
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>{t("classes.gradebook.rules.title")}</DialogTitle>
            <DialogDescription>{t("classes.gradebook.rules.description")}</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="rules-late">{t("classes.gradebook.rules.late")}</FieldLabel>
                <Input
                  id="rules-late"
                  name="late"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={100}
                  step="any"
                  defaultValue={String(rules.latePercentPerDay)}
                  aria-describedby="rules-late-help"
                />
                <FieldDescription id="rules-late-help">
                  {t("classes.gradebook.rules.lateHelp")}
                </FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="rules-missing">
                  {t("classes.gradebook.rules.missing")}
                </FieldLabel>
                <Input
                  id="rules-missing"
                  name="missing"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={100}
                  step="any"
                  defaultValue={String(rules.missingPercent)}
                  aria-describedby="rules-missing-help"
                />
                <FieldDescription id="rules-missing-help">
                  {t("classes.gradebook.rules.missingHelp")}
                </FieldDescription>
              </Field>
            </div>
            <FieldSet>
              <FieldLegend variant="label">{t("classes.gradebook.rules.drop")}</FieldLegend>
              <FieldDescription>{t("classes.gradebook.rules.dropHelp")}</FieldDescription>
              <div className="grid gap-3 sm:grid-cols-3">
                {categories.map((c) => (
                  <Field key={c.id}>
                    <FieldLabel htmlFor={`rules-drop-${c.id}`}>{c.name}</FieldLabel>
                    <Input
                      id={`rules-drop-${c.id}`}
                      name={`drop-${c.id}`}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={50}
                      step={1}
                      defaultValue={String(c.dropLowest)}
                    />
                  </Field>
                ))}
              </div>
            </FieldSet>
            {save.isError && <ErrorText>{t("classes.gradebook.rules.failed")}</ErrorText>}
          </FieldGroup>
          <DialogFooter>
            <DialogClose render={<Button variant="ghost" type="button" />}>
              {t("classes.gradebook.rules.cancel")}
            </DialogClose>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending
                ? t("classes.gradebook.rules.saving")
                : t("classes.gradebook.rules.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
