import {
  type Assignment,
  type AssignmentDraft,
  type Category,
  changedVersion,
  errorKind,
  isScheduled,
  type SectionId,
  SubmissionMode,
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
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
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

import { useFiles, useLoadAssignment, useMe, useSaveAssignment } from "../hooks.ts";

const kinds = ["homework", "classwork", "quiz", "test"] as const;
const modes = ["online", "paper", "none", "quiz", "discussion"] as const satisfies SubmissionMode[];

/** An assignment as it was when its form opened. */
export type OpenedWork = { assignment: Assignment; version: string };

/** Create or edit an assignment. Saving also creates or updates its gradebook column. */
export function AssignmentForm({
  sectionId,
  categories,
  editing: opened,
  onReload,
  open,
  onOpenChange,
}: {
  sectionId: SectionId;
  categories: Category[];
  editing?: OpenedWork | undefined;
  /** Starts the form again from the assignment as it is now; give it a new `key`. */
  onReload?: (now: OpenedWork) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const save = useSaveAssignment();
  const theirs = useLoadAssignment();
  const { today } = useMe();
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
  const [tried, setTried] = useState(false);
  const [uploading, setUploading] = useState(false);
  const draft = { ...fields, title, description };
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
    if (invalid) return;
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
          </FieldGroup>
          {save.error && (
            <SaveProblem
              kind={deleted ? "notFound" : errorKind(save.error)}
              isNew={!editing}
              refused={t("work.notSaved")}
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
            <Button type="submit" disabled={save.isPending || uploading || !!changed || deleted}>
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
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{props.label}</FieldLabel>
      <Select
        items={props.options}
        value={props.value || null}
        onValueChange={(v) => typeof v === "string" && props.onChange(v)}
      >
        <SelectTrigger id={id} className="w-full">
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
    </Field>
  );
}
