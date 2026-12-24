import {
  type Assignment,
  type AssignmentDraft,
  type Category,
  changedVersion,
  errorKind,
  isScheduled,
  MAX_UNIT_ITEMS,
  periodOn,
  type SectionId,
  type ShownUnit,
  SubmissionMode,
  type TaggedStandard,
  unavailableStandards,
  WorkKind,
} from "@school-os/contract";
import { Link } from "@tanstack/react-router";
import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@school-os/ui/components/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { QueryError } from "@school-os/ui/components/query-error";
import { SaveProblem } from "@school-os/ui/components/save-problem";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import { Textarea } from "@school-os/ui/components/textarea";
import { toast } from "@school-os/ui/components/toast";
import { AttachmentsField } from "@school-os/ui/components/work-attachments";
import { deviceStorage, readDraft, useDraft } from "@school-os/ui/lib/drafts";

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
  const theirs = useLoadAssignment();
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
  const [fields, setFields] = useState<AssignmentDraft>(() => ({
    ...(li && { id: li.id }),
    sectionId,
    categoryId: li?.categoryId ?? categories[0]?.id ?? "",
    title: li?.title ?? "",
    kind: li?.kind ?? "homework",
    description: li?.description ?? "",
    dueAt: li?.dueAt ?? "",
    pointsPossible: li?.pointsPossible ?? 10,
    submission: editing?.submission ?? "online",
    attachments: editing?.attachments ?? [],
    // Only a later day is a schedule; work students already see shows "now".
    assignedAt: li && li.assignedAt.slice(0, 10) > today ? li.assignedAt : null,
  }));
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
  const [tried, setTried] = useState(false);
  const [uploading, setUploading] = useState(false);
  const draft = {
    ...fields,
    title,
    description,
    standardIds: [...standards.ticked],
    ...(unit && { unitId: unit.id }),
  };
  const set = <K extends keyof AssignmentDraft>(key: K, value: AssignmentDraft[K]) =>
    setFields((d) => ({ ...d, [key]: value }));
  const ids = {
    title: useId(),
    due: useId(),
    dueClosed: useId(),
    points: useId(),
    text: useId(),
    showOn: useId(),
    showOnHint: useId(),
  };
  const invalid =
    !draft.categoryId || !draft.title.trim() || !draft.dueAt || !(draft.pointsPossible > 0);

  // Where the due date puts the work: a closed grading period may not take it from this person.
  const due = useClosedGrades(
    sectionId,
    draft.dueAt ? periodOn(school.gradingPeriods, draft.dueAt.slice(0, 10))?.id : undefined,
  );
  const dueClosed = !locked && !!due?.names && !due.mayChange;
  const changed = changedVersion(save.error);
  const deleted = !!editing && [save.error, theirs.error].some((e) => errorKind(e) === "notFound");
  const showsNow = !draft.assignedAt || !isScheduled({ assignedAt: draft.assignedAt }, today);

  const forget = () => {
    forgetTitle();
    forgetDescription();
    forgetVersion();
  };
  /** Always the whole form: a field left out could show students work the teacher scheduled. */
  const send = (over: string) => {
    if (save.isPending || uploading || theirs.isPending || deleted) return;
    setTried(true);
    if (invalid || unitGone || dueClosed) return;
    theirs.reset();
    save.mutate(editing ? { ...draft, version: over } : draft, {
      onSuccess: () => {
        if (editing) {
          forget();
        } else {
          setTitle("");
          setDescription("");
        }
        toast.add({ title: t("work.saved"), type: "success" });
        onOpenChange(false);
      },
    });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send(version);
  };
  const loadTheirs = () => {
    if (!li || theirs.isPending) return;
    theirs.mutate(li.id, {
      onSuccess: (now) => {
        forget();
        onReload?.(now);
      },
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{editing ? t("work.editTitle") : t("work.new")}</DialogTitle>
          </DialogHeader>
          {/* Still while the other version loads: what is typed now would be lost. */}
          <FieldGroup inert={theirs.isPending}>
            <Field data-invalid={(tried && !draft.title.trim()) || undefined}>
              <FieldLabel htmlFor={ids.title}>{t("work.title")}</FieldLabel>
              <Input
                id={ids.title}
                dir="auto"
                value={draft.title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  keepVersion(version);
                }}
                required
                aria-invalid={(tried && !draft.title.trim()) || undefined}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Choice
                label={t("work.kindLabel")}
                value={draft.kind}
                options={kinds.map((k) => ({ value: k, label: t(`work.kind.${k}`) }))}
                onChange={(v) => set("kind", WorkKind.parse(v))}
              />
              {categories.length > 0 ? (
                <Choice
                  label={t("work.category")}
                  disabled={locked}
                  value={draft.categoryId}
                  options={categories.map((c) => ({ value: c.id, label: c.name }))}
                  onChange={(v) => set("categoryId", v)}
                />
              ) : (
                <Field data-invalid>
                  <span className="text-sm font-medium">{t("work.category")}</span>
                  <FieldError>
                    {t("work.noCategories")}{" "}
                    <Link
                      to="/classes/$sectionId/grades"
                      params={{ sectionId }}
                      className="underline underline-offset-4"
                    >
                      {t("work.addCategories")}
                    </Link>
                  </FieldError>
                </Field>
              )}
              <Field data-invalid={(tried && !draft.dueAt) || dueClosed || undefined}>
                <FieldLabel htmlFor={ids.due}>{t("work.due")}</FieldLabel>
                <Input
                  id={ids.due}
                  type="datetime-local"
                  disabled={locked}
                  value={draft.dueAt.slice(0, 16)}
                  onChange={(e) => set("dueAt", e.target.value ? `${e.target.value}:00` : "")}
                  required
                  aria-invalid={(tried && !draft.dueAt) || dueClosed || undefined}
                  aria-describedby={dueClosed ? ids.dueClosed : undefined}
                />
                {dueClosed && (
                  <FieldError id={ids.dueClosed}>
                    {t("work.dueClosed", { period: due.period })}
                  </FieldError>
                )}
              </Field>
              <Field data-invalid={(tried && !(draft.pointsPossible > 0)) || undefined}>
                <FieldLabel htmlFor={ids.points}>{t("work.points")}</FieldLabel>
                <Input
                  id={ids.points}
                  type="number"
                  disabled={locked}
                  inputMode="decimal"
                  min={1}
                  value={Number.isNaN(draft.pointsPossible) ? "" : String(draft.pointsPossible)}
                  onChange={(e) => set("pointsPossible", e.target.valueAsNumber)}
                  required
                  aria-invalid={(tried && !(draft.pointsPossible > 0)) || undefined}
                />
              </Field>
              <Field className="sm:col-span-2">
                <FieldLabel htmlFor={ids.showOn}>{t("work.showOn")}</FieldLabel>
                <Input
                  id={ids.showOn}
                  type="date"
                  disabled={locked}
                  className="sm:max-w-1/2"
                  min={today}
                  value={draft.assignedAt?.slice(0, 10) ?? ""}
                  onChange={(e) =>
                    set("assignedAt", e.target.value ? `${e.target.value}T00:00:00` : null)
                  }
                  aria-describedby={ids.showOnHint}
                />
                <FieldDescription id={ids.showOnHint}>{t("work.showOnHint")}</FieldDescription>
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor={ids.text}>{t("work.instructions")}</FieldLabel>
              <Textarea
                id={ids.text}
                dir="auto"
                rows={4}
                value={draft.description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  keepVersion(version);
                }}
              />
            </Field>
            <Field>
              <span className="text-sm font-medium">{t("work.attachments")}</span>
              <AttachmentsField
                value={draft.attachments}
                onChange={(v) => set("attachments", v)}
                upload={files.upload}
                hrefFor={files.url}
                onUploadingChange={setUploading}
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
            </Field>
            <Choice
              label={t("work.handIn")}
              value={draft.submission}
              options={modes
                .filter((m) => m === draft.submission || m !== "discussion")
                .map((m) => ({ value: m, label: t(`work.mode.${m}`) }))}
              onChange={(v) => set("submission", SubmissionMode.parse(v))}
            />
            {!editing && standardsOn && units.isError && !units.data && (
              <QueryError kind={errorKind(units.error)} onRetry={units.refetch} />
            )}
            {!editing && ((standardsOn && openUnits.length > 0) || unit) && (
              <Choice
                label={t("work.unit")}
                hint={
                  unitNow?.hidden
                    ? `${t("work.unitHint")} ${t("work.unitHiddenHint")}`
                    : t("work.unitHint")
                }
                error={unitGone ? t("work.unitGone", { title: unit.title }) : undefined}
                value={unit?.id ?? NO_UNIT}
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
          {save.error && !unitGone && (
            <SaveProblem
              kind={deleted ? "notFound" : errorKind(save.error)}
              isNew={!editing}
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
              theirs={{ load: loadTheirs, pending: theirs.isPending, failed: theirs.isError }}
              onSaveMine={() => {
                if (changed === undefined) return;
                keepVersion(changed);
                send(changed);
              }}
            />
          )}
          <DialogFooter>
            <Button
              type="submit"
              disabled={save.isPending || uploading || growing || !!changed || deleted}
            >
              {t("work.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Choice(props: {
  label: string;
  hint?: string;
  disabled?: boolean | undefined;
  error?: string | undefined;
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <Field data-invalid={props.error ? true : undefined}>
      <FieldLabel htmlFor={id}>{props.label}</FieldLabel>
      <Select
        items={props.options}
        value={props.value || null}
        disabled={props.disabled ?? false}
        onValueChange={(v) => typeof v === "string" && props.onChange(v)}
      >
        <SelectTrigger
          id={id}
          className="w-full"
          aria-invalid={props.error ? true : undefined}
          aria-describedby={
            [props.error && `${id}-error`, props.hint && `${id}-hint`].filter(Boolean).join(" ") ||
            undefined
          }
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {props.options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {props.error && <FieldError id={`${id}-error`}>{props.error}</FieldError>}
      {props.hint && <FieldDescription id={`${id}-hint`}>{props.hint}</FieldDescription>}
    </Field>
  );
}
