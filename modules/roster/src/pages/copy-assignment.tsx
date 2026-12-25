import { errorKind, type Section } from "@school-os/contract";
import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@school-os/ui/components/dialog";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Field, FieldLabel } from "@school-os/ui/components/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import { toast } from "@school-os/ui/components/toast";
import { clock } from "@school-os/ui/lib/format";

import { useCopyAssignment } from "../hooks.ts";

/** Copy one assignment into another of the teacher's classes (issue 198). */
export function CopyAssignment({
  assignmentId,
  classes,
  open,
  onOpenChange,
}: {
  assignmentId: string;
  /** The other classes the teacher teaches. */
  classes: Section[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const copy = useCopyAssignment();
  const [sectionId, setSectionId] = useState(classes[0]?.id);
  const id = useId();
  // Two classes of one course tell apart by when they meet.
  const options = classes.map((s) => ({
    value: s.id,
    label: `${s.courseName} · ${clock(s.startsAt)}`,
  }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const target = classes.find((s) => s.id === sectionId);
    if (!target || copy.isPending) return;
    copy.mutate(
      { assignmentId, sectionId: target.id },
      {
        onSuccess: () => {
          toast.add({ title: t("work.copied", { course: target.courseName }), type: "success" });
          onOpenChange(false);
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t("work.copyTitle")}</DialogTitle>
            <DialogDescription>{t("work.copyNote")}</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor={id}>{t("work.copyTo")}</FieldLabel>
            <Select
              items={options}
              value={sectionId ?? null}
              onValueChange={(v) =>
                typeof v === "string" && setSectionId(classes.find((s) => s.id === v)?.id)
              }
            >
              <SelectTrigger id={id} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {options.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {copy.isError && (
            <ErrorText>
              {t(
                errorKind(copy.error) === "categoryNotInPeriod"
                  ? "work.notCopiedClosed"
                  : errorKind(copy.error) === "periodClosed"
                    ? "errors.periodClosed"
                    : "work.notCopied",
              )}
            </ErrorText>
          )}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" type="button" />}>
              {t("work.cancel")}
            </DialogClose>
            <Button type="submit" disabled={copy.isPending}>
              {t("work.copy")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
