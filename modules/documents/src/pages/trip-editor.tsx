import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  errorKind,
  newRequestId,
  TripDetails,
  type SectionId,
  type SentSlip,
} from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Field, FieldGroup, FieldLabel } from "@school-os/ui/components/field";
import { Form, Mistake, useSchoolForm } from "@school-os/ui/components/form";
import { Input } from "@school-os/ui/components/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@school-os/ui/components/sheet";
import { toast } from "@school-os/ui/components/toast";
import { useCreateSlip, useReviseSlip } from "../hooks.ts";

export function TripEditor({
  sections,
  slip,
  close,
  today,
}: {
  sections: { id: SectionId; name: string }[];
  slip: SentSlip | undefined;
  close: () => void;
  today: string;
}) {
  const { t } = useTranslation();
  const create = useCreateSlip();
  const revise = useReviseSlip();
  const save = slip ? revise : create;
  // Kept while the form is open, so pressing Send again sends the same slip.
  const [newId] = useState(newRequestId);
  const form = useSchoolForm({
    values: {
      sectionId: slip?.sectionId ?? "",
      title: slip?.title ?? "",
      place: slip?.place ?? "",
      date: slip?.date ?? "",
      leavesAt: slip?.leavesAt ?? "",
      returnsAt: slip?.returnsAt ?? "",
      answerBy: slip?.answerBy ?? "",
      note: slip?.note ?? "",
    },
    schema: TripDetails,
    toInput: (v) => ({ ...v, date: v.date.slice(0, 10), answerBy: v.answerBy.slice(0, 10) }),
    check: (v) => ({
      sectionId: !v.sectionId ? t("form.required") : undefined,
      returnsAt: v.returnsAt && v.returnsAt <= v.leavesAt ? t("documents.afterLeave") : undefined,
      answerBy:
        v.answerBy &&
        (v.answerBy.slice(0, 10) < today || v.answerBy.slice(0, 10) > v.date.slice(0, 10))
          ? t("documents.invalidDate")
          : undefined,
    }),
    onSubmit: (details): Promise<{ id: string }> | undefined => {
      const onSuccess = () => {
        toast.add({ title: t("documents.sentSuccess") });
        close();
      };
      if (slip)
        return revise.mutateAsync(
          { ...details, id: slip.id, revision: slip.revision },
          { onSuccess },
        );
      const section = sections.find((s) => s.id === form.values.sectionId);
      if (section)
        return create.mutateAsync({ ...details, sectionId: section.id, newId }, { onSuccess });
      return undefined;
    },
  });
  return (
    <Sheet open onOpenChange={(o) => !o && close()}>
      <SheetContent className="sm:max-w-xl">
        <Form of={form} className="flex h-full flex-col">
          <SheetHeader>
            <SheetTitle>{t(slip ? "documents.edit" : "documents.new")}</SheetTitle>
            <SheetDescription>
              {t(slip ? "documents.reviseHelp" : "documents.newHelp")}
            </SheetDescription>
          </SheetHeader>
          <FieldGroup className="flex-1 overflow-y-auto px-4">
            <form.Choice
              name="sectionId"
              label={t("documents.class")}
              disabled={!!slip}
              options={sections.map((s) => ({ value: s.id, label: s.name }))}
            />
            <form.Text name="title" label={t("documents.trip")} inputProps={{ dir: "auto" }} />
            <form.Text name="place" label={t("documents.place")} inputProps={{ dir: "auto" }} />
            <form.DateTime
              name="date"
              type="date"
              label={t("documents.date")}
              inputProps={{ min: today }}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              {(["leavesAt", "returnsAt"] as const).map((name) => (
                <form.Control key={name} name={name}>
                  {({ error }) => (
                    <Field data-invalid={!!error}>
                      <FieldLabel htmlFor={name}>{t(`documents.${name}`)}</FieldLabel>
                      <Input
                        type="time"
                        id={name}
                        value={form.values[name]}
                        onChange={(e) => form.set(name, e.target.value)}
                        aria-invalid={!!error}
                        aria-describedby={error ? name + "-error" : undefined}
                      />
                      {error && <Mistake id={name + "-error"}>{error}</Mistake>}
                    </Field>
                  )}
                </form.Control>
              ))}
            </div>
            <form.DateTime
              name="answerBy"
              type="date"
              label={t("documents.answerBy")}
              inputProps={{ min: today }}
            />
            <form.LongText
              name="note"
              dir="auto"
              label={t("documents.note")}
              help={t("documents.health")}
            />
          </FieldGroup>
          <SheetFooter>
            {save.isError && (
              <ErrorText>
                {t(errorKind(save.error) === "conflict" ? "documents.changed" : "documents.failed")}
              </ErrorText>
            )}
            <Button type="submit" loading={save.isPending}>
              {t(slip ? "documents.update" : "documents.send")}
            </Button>
          </SheetFooter>
        </Form>
      </SheetContent>
    </Sheet>
  );
}
