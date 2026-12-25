import {
  type Assignment,
  AssignmentDraft,
  type Category,
  errorKind,
  isScheduled,
  MAX_UNIT_ITEMS,
  periodOn,
  type SectionId,
  type ShownUnit,
  SubmissionMode,
  type TaggedStandard,
  unavailableStandards,
} from "@school-os/contract";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@school-os/ui/components/dialog";
import { Field, FieldError, FieldGroup } from "@school-os/ui/components/field";
import { Form, typedNumber, useSchoolForm } from "@school-os/ui/components/form";
import { QueryError } from "@school-os/ui/components/query-error";
import { SaveProblem, useVersionedSave } from "@school-os/ui/components/save-problem";
import { toast } from "@school-os/ui/components/toast";
import { AttachmentsField } from "@school-os/ui/components/work-attachments";
import {
  deviceStorage,
  readDraft,
  saveWithDraft,
  useDraft,
  useDraftReceipt,
} from "@school-os/ui/lib/drafts";

import {
  StandardsPicker,
  useStandardsLoading,
  useStandardsOn,
  useTickedStandards,
} from "@school-os/module-standards";

import {
  useClosedGrades,
  useFiles,
  useLoadAssignment,
  useMe,
  useSaveAssignment,
  useUnits,
} from "../hooks.ts";

const kinds = ["homework", "classwork", "quiz", "test"] as const;
const NO_UNIT = "none";
const modes = ["online", "paper", "none", "quiz", "discussion"] as const satisfies SubmissionMode[];

/** An assignment as it was when its form opened. */
export type OpenedWork = {
  assignment: Assignment;
  version: string;
  standards: TaggedStandard[];
};

/** Create or edit an assignment. Saving also creates or updates its gradebook column. */
export function AssignmentForm({
  sectionId,
  categories,
  editing: opened,
  locked = false,
  onReload,
  open,
  onOpenChange,
}: {
  sectionId: SectionId;
  categories: Category[];
  editing?: OpenedWork | undefined;
  /** Its grading period is closed to this person: its category, points and dates stay (issue 893). */
  locked?: boolean;
  /** Starts the form again from the assignment as it is now; give it a new `key`. */
  onReload?: (now: OpenedWork) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const save = useSaveAssignment();
  const loadAssignment = useLoadAssignment();
  const { today, school } = useMe();
  const files = useFiles();
  const editing = opened?.assignment;
  const li = editing?.lineItem;
  // The text is kept on the device until saved; the other choices are quick to pick again.
  const draftKey = `assignment:${li?.id ?? `new:${sectionId}`}`;
  const [title, setTitle, forgetTitle] = useDraft(`${draftKey}:title`, li?.title);
  const [description, setDescription, forgetDescription] = useDraft(
    `${draftKey}:description`,
    li?.description,
  );
  // Kept with the text: a draft from last week is no newer than what it was typed over.
  const [version, setVersion, forgetVersion] = useDraft(`${draftKey}:version`, opened?.version);
  const keepVersion = (seen: string) => {
    setVersion(seen);
    // Without text it would outlive what it belongs to, and refuse the next edit for nothing.
    const kept = ["title", "description"].some((f) =>
      readDraft(deviceStorage(), `${draftKey}:${f}`),
    );
    if (!kept) forgetVersion();
  };
  const standards = useTickedStandards(opened?.standards ?? []);
  const unavailable = unavailableStandards(save.error);
  // Only new work starts in a unit, and only a school with standards needs the choice here.
  const units = useUnits(sectionId);
  const standardsOn = useStandardsOn(sectionId);
  const growing = useStandardsLoading(sectionId) || (!editing && units.isLoading);
  // A failed load says so in place of the choice.
  const classUnits = units.data;
  const openUnits = classUnits?.filter((u) => u.items.length < MAX_UNIT_ITEMS) ?? [];
  const [unit, setUnit] = useState<ShownUnit>();
  const unitNow = openUnits.find((u) => u.id === unit?.id);
  // Someone deleted or filled it while this was open. The teacher decides again: saving without it
  // would put the work outside the unit unsaid.
  const unitGone = !!unit && !!classUnits && !unitNow;
  const chooseUnit = (id: string) => {
    if (id === unit?.id) return;
    const chosen = openUnits.find((u) => u.id === id);
    standards.startFrom(chosen?.standards.filter((s) => s.pickable) ?? []);
    setUnit(chosen);
  };
  const [uploading, setUploading] = useState(false);
  const noCategoriesId = useId();
  const attachmentsError = useId();

  const form = useSchoolForm({
    values: {
      title,
      description,
      categoryId: li?.categoryId ?? categories[0]?.id ?? "",
      kind: li?.kind ?? "homework",
      dueAt: li?.dueAt ?? "",
      pointsPossible: String(li?.pointsPossible ?? 10),
      submission: editing?.submission ?? "online",
      attachments: editing?.attachments ?? [],
      // Only a later day is a schedule; work students already see shows "now".
      assignedAt: li && li.assignedAt.slice(0, 10) > today ? li.assignedAt : "",
      unitId: NO_UNIT,
    },
    schema: AssignmentDraft,
    // Always the whole form: a field left out could show students work the teacher scheduled.
    toInput: (typed) => ({
      ...typed,
      ...(li && { id: li.id }),
      ...(editing && { version }),
      sectionId,
      pointsPossible: typedNumber(typed.pointsPossible),
      assignedAt: typed.assignedAt || null,
      standardIds: [...standards.ticked],
      // Not the choice's own "none".
      unitId: unit?.id,
    }),
    check: () => ({
      dueAt: dueClosed,
      unitId: unitGone ? t("work.unitGone", { title: unit.title }) : undefined,
    }),
    onSubmit: async (checked, over: string | undefined, unchanged) => {
      let mounted = false;
      const { result, draftUnchanged } = await saveWithDraft(
        {
          [`${draftKey}:title`]: title,
          [`${draftKey}:description`]: description,
          ...(editing && { [`${draftKey}:version`]: version }),
        },
        () =>
          save.mutateAsync(editing ? { ...checked, version: over } : checked, {
            onSuccess: () => {
              mounted = true;
            },
          }),
      );
      if (!mounted) return;
      toast.add({ title: t("work.saved"), type: "success" });
      // New work left open would be added again by the next save. An edit changed since stays open.
      if (!editing || (draftUnchanged && unchanged())) onOpenChange(false);
      else versioned.saved(result.version);
    },
  });
  useDraftReceipt(`${draftKey}:title`, () => {
    if (editing) {
      const original = opened?.standards ?? [];
      const sameStandards =
        standards.ticked.size === original.length &&
        original.every((s) => standards.ticked.has(s.id));
      if (!form.isDirty() && sameStandards && !uploading) onOpenChange(false);
      return;
    }
    setTitle("");
    setDescription("");
    form.set("title", "");
    form.set("description", "");
  });
  const { dueAt, assignedAt, submission } = form.values;

  // Where the due date puts the work: a closed grading period may not take it from this person.
  const due = useClosedGrades(
    sectionId,
    dueAt ? periodOn(school.gradingPeriods, dueAt.slice(0, 10))?.id : undefined,
  );
  const dueClosed =
    !locked && !!due?.names && !due.mayChange
      ? t("work.dueClosed", { period: due.period })
      : undefined;
  const showsNow = !assignedAt || !isScheduled({ assignedAt }, today);

  const forget = () => {
    forgetTitle();
    forgetDescription();
    forgetVersion();
  };
  const versioned = useVersionedSave({
    opened: opened?.version,
    kept: [version, keepVersion],
    isNew: !editing,
    error: save.error,
    saving: save.isPending,
    load: async () => (li ? loadAssignment(li.id) : null),
    reopen: (now) => {
      forget();
      onReload?.(now);
    },
    send: (over) => {
      if (!uploading) form.submit(over);
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <Form of={form} onSubmit={versioned.save} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{editing ? t("work.editTitle") : t("work.new")}</DialogTitle>
          </DialogHeader>
          {/* Still while the other version loads: what is typed now would be lost. */}
          <FieldGroup inert={versioned.loading}>
            <form.Text
              name="title"
              label={t("work.title")}
              inputProps={{ dir: "auto", required: true }}
              onChange={(value) => {
                setTitle(value);
                keepVersion(version);
              }}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <form.Choice
                name="kind"
                label={t("work.kindLabel")}
                options={kinds.map((k) => ({ value: k, label: t(`work.kind.${k}`) }))}
              />
              {categories.length > 0 ? (
                <form.Choice
                  name="categoryId"
                  label={t("work.category")}
                  disabled={locked}
                  options={categories.map((c) => ({ value: c.id, label: c.name }))}
                />
              ) : (
                <form.Control name="categoryId">
                  {() => (
                    <Field data-invalid>
                      <span className="text-sm font-medium">{t("work.category")}</span>
                      <FieldError>
                        <span id={noCategoriesId}>{t("work.noCategories")}</span>{" "}
                        <Link
                          aria-describedby={noCategoriesId}
                          to="/classes/$sectionId/grades"
                          params={{ sectionId }}
                          className="underline underline-offset-4"
                        >
                          {t("work.addCategories")}
                        </Link>
                      </FieldError>
                    </Field>
                  )}
                </form.Control>
              )}
              <form.DateTime
                name="dueAt"
                label={t("work.due")}
                disabled={locked}
                error={dueClosed}
                inputProps={{ required: true }}
              />
              <form.Number
                name="pointsPossible"
                label={t("work.points")}
                disabled={locked}
                inputProps={{ inputMode: "decimal", required: true }}
              />
              <form.DateTime
                name="assignedAt"
                type="date"
                label={t("work.showOn")}
                help={t("work.showOnHint")}
                disabled={locked}
                className="sm:col-span-2 sm:*:data-[slot=input]:max-w-1/2"
                inputProps={{ min: today }}
              />
            </div>
            <form.LongText
              name="description"
              label={t("work.instructions")}
              dir="auto"
              rows={4}
              onChange={(value) => {
                setDescription(value);
                keepVersion(version);
              }}
            />
            <form.Control name="attachments">
              {({ error }) => (
                <Field data-invalid={error ? true : undefined}>
                  <span className="text-sm font-medium">{t("work.attachments")}</span>
                  <AttachmentsField
                    value={form.values.attachments}
                    onChange={(v) => form.set("attachments", v)}
                    upload={files.upload}
                    hrefFor={files.url}
                    onUploadingChange={setUploading}
                    {...(error && { describedBy: attachmentsError })}
                    labels={{
                      addFile: t("work.addFile"),
                      uploading: t("work.uploading"),
                      uploadFailed: t("work.uploadFailed"),
                      link: t("work.link"),
                      addLink: t("work.addLink"),
                      badLink: t("work.badLink"),
                      remove: (name) => t("work.remove", { name }),
                    }}
                  />
                  {error && <FieldError id={attachmentsError}>{error}</FieldError>}
                </Field>
              )}
            </form.Control>
            <form.Choice
              name="submission"
              label={t("work.handIn")}
              options={modes
                .filter((m) => m === submission || m !== "discussion")
                .map((m) => ({ value: m, label: t(`work.mode.${m}`) }))}
            />
            {!editing && standardsOn && units.isError && !units.data && (
              <QueryError kind={errorKind(units.error)} onRetry={units.refetch} />
            )}
            {!editing && ((standardsOn && openUnits.length > 0) || unit) && (
              <form.Choice
                name="unitId"
                label={t("work.unit")}
                help={
                  unitNow?.hidden
                    ? `${t("work.unitHint")} ${t("work.unitHiddenHint")}`
                    : t("work.unitHint")
                }
                error={unitGone ? t("work.unitGone", { title: unit.title }) : undefined}
                options={[
                  { value: NO_UNIT, label: t("work.noUnit") },
                  ...(unitGone ? [unit] : []).concat(openUnits).map((u) => ({
                    value: u.id,
                    label: u.hidden ? t("work.unitHidden", { title: u.title }) : u.title,
                  })),
                ]}
                onChange={chooseUnit}
              />
            )}
            <StandardsPicker
              sectionId={sectionId}
              standards={standards}
              unavailable={unavailable}
            />
          </FieldGroup>
          {!unitGone && (
            <SaveProblem
              of={versioned}
              refused={t(
                unavailable.length
                  ? "errors.standardUnavailable"
                  : errorKind(save.error) === "categoryNotInPeriod"
                    ? "errors.categoryNotInPeriod"
                    : errorKind(save.error) === "periodClosed"
                      ? "errors.periodClosed"
                      : "work.notSaved",
              )}
              note={showsNow && t("work.mineShows")}
            />
          )}
          <DialogFooter>
            <Button
              type="submit"
              disabled={save.isPending || uploading || growing || versioned.blocked}
            >
              {t("work.save")}
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
