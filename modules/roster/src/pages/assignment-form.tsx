import {
  errorKind,
  type Assignment,
  type AssignmentDraft,
  type Category,
  type SectionId,
  MAX_UNIT_ITEMS,
  type ShownUnit,
  SubmissionMode,
  type TaggedStandard,
  WorkKind,
} from "@school-os/contract";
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
import { ErrorText } from "@school-os/ui/components/error-text";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { QueryError } from "@school-os/ui/components/query-error";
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
import { useDraft } from "@school-os/ui/lib/drafts";

import {
  StandardsPicker,
  unavailableStandards,
  useStandardsOn,
  useTickedStandards,
} from "@school-os/module-standards";

import { useFiles, useMe, useSaveAssignment, useUnits } from "../hooks.ts";

const kinds = ["homework", "classwork", "quiz", "test"] as const;
const NO_UNIT = "none";
const modes = ["online", "paper", "none", "quiz", "discussion"] as const satisfies SubmissionMode[];

/** Create or edit an assignment. Saving also creates or updates its gradebook column. */
export function AssignmentForm({
  sectionId,
  categories,
  editing,
  standards: saved = [],
  open,
  onOpenChange,
}: {
  sectionId: SectionId;
  categories: Category[];
  editing?: Assignment | undefined;
  /** The standards on the assignment being edited. */
  standards?: TaggedStandard[] | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const save = useSaveAssignment();
  const { today } = useMe();
  const files = useFiles();
  const li = editing?.lineItem;
  // The text is kept on the device until saved; the other choices are quick to pick again.
  const draftKey = `assignment:${li?.id ?? `new:${sectionId}`}`;
  const [title, setTitle, forgetTitle] = useDraft(`${draftKey}:title`, li?.title);
  const [description, setDescription, forgetDescription] = useDraft(
    `${draftKey}:description`,
    li?.description,
  );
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
  const standards = useTickedStandards(saved);
  const unavailable = unavailableStandards(save.error);
  // Only new work starts in a unit, and only a school with standards needs the choice here.
  const units = useUnits(sectionId);
  const standardsOn = useStandardsOn(sectionId);
  // A failed load says so in place of the choice.
  const classUnits = units.data;
  const openUnits = classUnits?.filter((u) => u.items.length < MAX_UNIT_ITEMS) ?? [];
  const [unit, setUnit] = useState<ShownUnit>();
  // Someone deleted or filled it while this was open. The teacher decides again: saving without it
  // would put the work outside the unit unsaid.
  const unitGone = !!unit && !!classUnits && !openUnits.some((u) => u.id === unit.id);
  /** What the chosen unit ticked, which goes again when the teacher chooses another. */
  const [fromUnit, setFromUnit] = useState<TaggedStandard[]>([]);
  const chooseUnit = (id: string) => {
    if (id === unit?.id) return;
    const chosen = openUnits.find((u) => u.id === id);
    const next = chosen?.standards.filter((s) => s.pickable) ?? [];
    standards.swap(fromUnit, next);
    setFromUnit(next);
    setUnit(chosen);
  };
  const [tried, setTried] = useState(false);
  const [uploading, setUploading] = useState(false);
  const draft: AssignmentDraft = {
    ...fields,
    title,
    description,
    standards: standards.change,
    ...(unit && { unitId: unit.id }),
  };
  const set = <K extends keyof AssignmentDraft>(key: K, value: AssignmentDraft[K]) =>
    setFields((d) => ({ ...d, [key]: value }));
  const ids = {
    title: useId(),
    due: useId(),
    points: useId(),
    text: useId(),
    showOn: useId(),
    showOnHint: useId(),
  };
  const invalid = !draft.title.trim() || !draft.dueAt || !(draft.pointsPossible > 0);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (save.isPending || uploading) return;
    setTried(true);
    if (invalid || unitGone) return;
    save.mutate(draft, {
      onSuccess: () => {
        if (editing) {
          forgetTitle();
          forgetDescription();
        } else {
          setTitle("");
          setDescription("");
        }
        toast.add({ title: t("work.saved"), type: "success" });
        onOpenChange(false);
      },
      // The unit may be gone or full: show the class's units as they are now.
      onError: () => void units.refetch(),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{editing ? t("work.editTitle") : t("work.new")}</DialogTitle>
          </DialogHeader>
          <FieldGroup>
            <Field data-invalid={(tried && !draft.title.trim()) || undefined}>
              <FieldLabel htmlFor={ids.title}>{t("work.title")}</FieldLabel>
              <Input
                id={ids.title}
                dir="auto"
                value={draft.title}
                onChange={(e) => setTitle(e.target.value)}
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
              <Choice
                label={t("work.category")}
                value={draft.categoryId}
                options={categories.map((c) => ({ value: c.id, label: c.name }))}
                onChange={(v) => set("categoryId", v)}
              />
              <Field data-invalid={(tried && !draft.dueAt) || undefined}>
                <FieldLabel htmlFor={ids.due}>{t("work.due")}</FieldLabel>
                <Input
                  id={ids.due}
                  type="datetime-local"
                  value={draft.dueAt.slice(0, 16)}
                  onChange={(e) => set("dueAt", e.target.value ? `${e.target.value}:00` : "")}
                  required
                  aria-invalid={(tried && !draft.dueAt) || undefined}
                />
              </Field>
              <Field data-invalid={(tried && !(draft.pointsPossible > 0)) || undefined}>
                <FieldLabel htmlFor={ids.points}>{t("work.points")}</FieldLabel>
                <Input
                  id={ids.points}
                  type="number"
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
                onChange={(e) => setDescription(e.target.value)}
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
            {!editing && standardsOn && (openUnits.length > 0 || unit) && (
              <Choice
                label={t("work.unit")}
                hint={
                  unit?.hidden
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
          {save.isError && !unavailable.length && !unitGone && (
            <ErrorText>{t("work.notSaved")}</ErrorText>
          )}
          <DialogFooter>
            <Button type="submit" disabled={save.isPending || uploading}>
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
