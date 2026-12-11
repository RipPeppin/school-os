import { ShieldAlertIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type Person, type Project, type ProjectLabel } from "@school-os/contract";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Button } from "@school-os/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@school-os/ui/components/dialog";
import { Textarea } from "@school-os/ui/components/textarea";
import { useCreateProject, useUpdateProject } from "../hooks.ts";
import { personName } from "../labels.ts";
import { LabelPicker } from "./labels.tsx";

function PrivacyNote() {
  const { t } = useTranslation();
  return (
    <p className="flex gap-2 rounded-lg border bg-muted p-3 text-sm text-foreground">
      <ShieldAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{t("projects.privacy")}</span>
    </p>
  );
}

/** Main's card form: title, description, owner, due date and labels. Moves stay on the board. */
export function EditForm({
  project: p,
  staff,
  onDone,
}: {
  project: Project;
  staff: Person[];
  onDone: () => void;
}) {
  const { t, i18n } = useTranslation();
  const update = useUpdateProject();
  const [form, setForm] = useState({
    title: p.title,
    description: p.description ?? "",
    ownerId: p.ownerId,
    dueOn: p.dueOn ?? "",
    labels: p.labels,
  });
  const people = staff.map((s) => ({ value: s.id, label: personName(s, i18n.language) }));

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        if (update.isPending) return;
        update.mutate({ id: p.id, ...form, dueOn: form.dueOn || null }, { onSuccess: onDone });
      }}
    >
      <DialogHeader className="gap-0.5 p-4 pe-12">
        <DialogTitle>{t("projects.edit")}</DialogTitle>
        <DialogDescription dir="auto">{p.title}</DialogDescription>
      </DialogHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 pb-4">
        <PrivacyNote />
        <Field>
          <FieldLabel htmlFor="ep-title">{t("projects.titleLabel")}</FieldLabel>
          <Input
            id="ep-title"
            required
            maxLength={120}
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="ep-desc">
            {t("projects.descriptionLabel")}{" "}
            <span className="font-normal text-muted-foreground">{t("projects.optional")}</span>
          </FieldLabel>
          <Textarea
            id="ep-desc"
            rows={3}
            maxLength={1000}
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="ep-owner">{t("projects.ownerLabel")}</FieldLabel>
          <Select
            items={people}
            value={form.ownerId}
            onValueChange={(v) => v && setForm((f) => ({ ...f, ownerId: v }))}
          >
            <SelectTrigger id="ep-owner">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {people.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="ep-due">
            {t("projects.dueLabel")}{" "}
            <span className="font-normal text-muted-foreground">{t("projects.optional")}</span>
          </FieldLabel>
          <Input
            id="ep-due"
            type="date"
            className="w-auto self-start"
            value={form.dueOn}
            onChange={(e) => setForm((f) => ({ ...f, dueOn: e.target.value }))}
          />
        </Field>
        <LabelPicker
          value={form.labels}
          onChange={(labels) => setForm((f) => ({ ...f, labels }))}
        />
        {update.isError && <ErrorText>{t("projects.notSaved")}</ErrorText>}
      </div>
      <DialogFooter className="mx-0 mb-0">
        <Button type="button" variant="outline" onClick={onDone}>
          {t("projects.cancel")}
        </Button>
        <Button type="submit" loading={update.isPending}>
          {t("projects.save")}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function NewProjectSheet({
  open,
  ownerId,
  onClose,
  onCreated,
}: {
  open: boolean;
  ownerId: string;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { t } = useTranslation();
  const create = useCreateProject();
  const empty = { title: "", description: "", nextStep: "", dueOn: "" };
  const [form, setForm] = useState(empty);
  const [labels, setLabels] = useState<ProjectLabel[]>([]);
  const set =
    (key: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 p-0 sm:max-w-xl">
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            if (create.isPending) return;
            // shortcut: the creator owns the project; another owner is chosen with Edit details.
            create.mutate(
              { ...form, ownerId, labels },
              {
                onSuccess: (p) => {
                  setForm(empty);
                  setLabels([]);
                  onClose();
                  onCreated(p.id);
                },
              },
            );
          }}
        >
          <DialogHeader className="gap-0.5 p-4 pe-12">
            <DialogTitle>{t("projects.new")}</DialogTitle>
            <DialogDescription>{t("projects.noStudents")}</DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4">
            <PrivacyNote />
            <Field>
              <FieldLabel htmlFor="np-title">{t("projects.titleLabel")}</FieldLabel>
              <Input
                id="np-title"
                required
                maxLength={120}
                value={form.title}
                onChange={set("title")}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="np-desc">{t("projects.descriptionLabel")}</FieldLabel>
              <Textarea
                id="np-desc"
                rows={3}
                maxLength={1000}
                value={form.description}
                onChange={set("description")}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="np-next">{t("projects.nextStep")}</FieldLabel>
              <Input
                id="np-next"
                maxLength={200}
                value={form.nextStep}
                onChange={set("nextStep")}
              />
              <FieldDescription>{t("projects.nextStepHelp")}</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="np-due">{t("projects.dueLabel")}</FieldLabel>
              <Input
                id="np-due"
                type="date"
                className="w-auto self-start"
                value={form.dueOn}
                onChange={set("dueOn")}
              />
            </Field>
            <LabelPicker value={labels} onChange={setLabels} />
            {create.isError && <ErrorText>{t("projects.notSaved")}</ErrorText>}
          </div>
          <DialogFooter className="mx-0 mb-0">
            <Button type="submit" disabled={create.isPending}>
              {t("projects.add")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
