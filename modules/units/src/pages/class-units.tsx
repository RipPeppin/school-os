import {
  errorData,
  errorKind,
  mayHaveSaved,
  type RichText,
  type SectionId,
  type ShownUnit,
  type ShownUnitItem,
  type UnitItem,
} from "@school-os/contract";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  BookOpenIcon,
  ClipboardListIcon,
  FileTextIcon,
  ListChecksIcon,
  MessagesSquareIcon,
  PlusIcon,
  XIcon,
} from "lucide-react";
import { QuestionList } from "@school-os/module-quizzes";
import {
  StandardsPicker,
  unavailableStandards,
  useTickedStandards,
} from "@school-os/module-standards";
import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button, buttonVariants } from "@school-os/ui/components/button";
import { Card, CardContent } from "@school-os/ui/components/card";
import { Checkbox } from "@school-os/ui/components/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@school-os/ui/components/dropdown-menu";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@school-os/ui/components/empty";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";
import { RichTextEditor, type RichTextLabels } from "@school-os/ui/components/rich-text-editor";
import { AttachmentList, AttachmentsField } from "@school-os/ui/components/work-attachments";
import { shortDate } from "@school-os/ui/lib/format";

import {
  useDeleteUnit,
  useFiles,
  useLinkableWork,
  useMoveUnit,
  useSaveUnit,
  useUnits,
  useMayInClass,
} from "../hooks.ts";
import { UnitView } from "./unit-view.tsx";

const EMPTY: RichText = { type: "doc" };

export function useEditorLabels(): RichTextLabels {
  const { t } = useTranslation();
  return {
    toolbar: t("editor.toolbar"),
    heading: t("editor.heading"),
    subheading: t("editor.subheading"),
    bold: t("editor.bold"),
    italic: t("editor.italic"),
    underline: t("editor.underline"),
    bulletList: t("editor.bulletList"),
    orderedList: t("editor.orderedList"),
    quote: t("editor.quote"),
    link: t("editor.link"),
    linkPrompt: t("editor.linkPrompt"),
    image: t("editor.image"),
    attach: t("editor.attach"),
  };
}

/** The class's Units tab (Canvas Modules): the teacher orders, hides and fills units. */
export function ClassUnitsPage({ sectionId }: { sectionId: SectionId }) {
  const { t } = useTranslation();
  const units = useUnits(sectionId);
  const move = useMoveUnit();
  const edits = useMayInClass(sectionId, "changeGrades");
  const opensWork = useMayInClass(sectionId, "viewWork");
  // "new", or a unit as it was when its editor opened, or nothing.
  const [editing, setEditing] = useState<"new" | Opened | null>(null);
  const close = () => setEditing(null);
  const opened = editing === "new" ? null : editing;
  const loaded = units.data ?? [];
  // An open editor keeps its place and its draft when a refresh fails or the unit is deleted.
  const list = !opened
    ? units.isError
      ? []
      : loaded
    : loaded.some((u) => u.id === opened.unit.id)
      ? loaded
      : loaded.toSpliced(opened.at, 0, opened.unit);

  return (
    <PageSection
      title={t("classes.tabs.units")}
      description={edits && t("units.howTo")}
      className="max-w-3xl"
      actions={
        edits &&
        editing === null && (
          <Button onClick={() => setEditing("new")}>
            <PlusIcon aria-hidden />
            {t("units.new")}
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {editing === "new" && <UnitEditor sectionId={sectionId} onClose={close} />}
        {units.isError && !opened ? (
          <p role="alert">{t("units.loadFailed")}</p>
        ) : list.length > 0 ? null : !units.data ? (
          <ListSkeleton rows={3} />
        ) : (
          editing === null && (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <BookOpenIcon />
                </EmptyMedia>
                <EmptyTitle>{t("units.none")}</EmptyTitle>
                <EmptyDescription>
                  {t(edits ? "units.noneTeacher" : "units.noneFamily")}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )
        )}
        {list.map((unit, i) =>
          opened?.unit.id === unit.id ? (
            <UnitEditor
              key={opened.key}
              sectionId={sectionId}
              unit={opened.unit}
              onClose={close}
              onReload={(now) =>
                // Unless the teacher closed it while this loaded.
                setEditing((is) => (is === opened ? open(now, opened.at) : is))
              }
            />
          ) : (
            <UnitView
              key={unit.id}
              unit={unit}
              reader={{ kind: "staff", opensWork }}
              actions={
                edits && (
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("units.moveUp", { title: unit.title })}
                      disabled={i === 0 || move.isPending}
                      onClick={() => move.mutate({ id: unit.id, direction: "up" })}
                    >
                      <ArrowUpIcon aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("units.moveDown", { title: unit.title })}
                      disabled={i === list.length - 1 || move.isPending}
                      onClick={() => move.mutate({ id: unit.id, direction: "down" })}
                    >
                      <ArrowDownIcon aria-hidden />
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setEditing(open(unit, i))}>
                      {t("units.edit")}
                    </Button>
                  </div>
                )
              }
            />
          ),
        )}
      </div>
    </PageSection>
  );
}

type Opened = { key: string; unit: ShownUnit; at: number };
const open = (unit: ShownUnit, at: number): Opened => ({ key: crypto.randomUUID(), unit, at });

/** An item in the editor, with a key that survives reordering. */
type Row = { key: string; item: UnitItem; unfinished: boolean };
/** A practice quiz with no questions yet is unfinished; its editor reports the rest. */
const toRow = (item: UnitItem): Row => ({
  key: crypto.randomUUID(),
  item,
  unfinished: item.kind === "practice" && item.questions.length === 0,
});
/** What the editor saves: linked work without the title and date the list added. */
const saved = (item: ShownUnitItem): UnitItem =>
  item.kind === "assignment"
    ? { kind: "assignment", assignmentId: item.assignmentId }
    : item.kind === "discussion"
      ? { kind: "discussion", discussionId: item.discussionId }
      : item.kind === "practice"
        ? { kind: "practice", id: item.id, title: item.title, questions: item.questions ?? [] }
        : item;

function UnitEditor({
  sectionId,
  unit,
  onClose,
  onReload,
}: {
  sectionId: SectionId;
  /** The unit as it was when this editor opened. */
  unit?: ShownUnit;
  onClose: () => void;
  /** Starts again from the unit as it is now. */
  onReload?: (now: ShownUnit) => void;
}) {
  const { t } = useTranslation();
  const save = useSaveUnit();
  const remove = useDeleteUnit();
  const units = useUnits(sectionId);
  const work = useLinkableWork(sectionId);
  const files = useFiles();
  const titleId = useId();
  const [title, setTitle] = useState(unit?.title ?? "");
  const [hidden, setHidden] = useState(unit?.hidden ?? false);
  const [before] = useState(() => (unit?.items ?? []).map(saved));
  const [rows, setRows] = useState<Row[]>(() => before.map(toRow));
  /** A save that may have landed. What it sent goes again, even if the teacher has since put it back. */
  const unsure = mayHaveSaved(save.error) ? save.variables : undefined;
  const standards = useTickedStandards(unit?.standards ?? [], unsure?.standards);
  const [adding, setAdding] = useState<"attachment" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tried, setTried] = useState(false);
  const [uploading, setUploading] = useState(false);
  const titleMissing = title.trim() === "";
  const unavailable = unavailableStandards(save.error);
  const refusal = errorData(save.error);
  const conflict = refusal?.reason === "unitChanged" ? refusal : undefined;
  const deleted =
    !!unit &&
    !remove.isPending &&
    ([save.error, remove.error].some((e) => errorKind(e) === "notFound") ||
      (!!units.data && !units.data.some((u) => u.id === unit.id)));
  const itemInvalid = rows.some(
    (r) =>
      r.unfinished ||
      ((r.item.kind === "page" || r.item.kind === "practice") && r.item.title.trim() === ""),
  );

  const add = (...items: UnitItem[]) => setRows((rs) => [...rs, ...items.map(toRow)]);
  const update = (key: string, item: UnitItem, unfinished = false) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { key, item, unfinished } : r)));
  const shift = (index: number, by: -1 | 1) =>
    setRows((rs) => {
      const next = [...rs];
      const [moved] = next.splice(index, 1);
      if (moved) next.splice(index + by, 0, moved);
      return next;
    });

  const linkedAssignments = new Set(
    rows.flatMap((r) => (r.item.kind === "assignment" ? [r.item.assignmentId] : [])),
  );
  const linkedDiscussions = new Set(
    rows.flatMap((r) => (r.item.kind === "discussion" ? [r.item.discussionId] : [])),
  );
  const titleOf = (item: UnitItem) =>
    item.kind === "assignment"
      ? work.assignments.find((a) => a.id === item.assignmentId)?.title
      : item.kind === "discussion"
        ? work.discussions.find((d) => d.id === item.discussionId)?.title
        : undefined;

  const loadTheirs = async () => {
    const [{ data, isSuccess }] = await Promise.all([units.refetch(), work.refetch()]);
    const now = isSuccess && data.find((u) => u.id === unit?.id);
    if (now) onReload?.(now);
  };

  /** Saves what changed here. `itemsVersion` is the contents the teacher knows about. */
  const send = (itemsVersion: string | null | undefined) => {
    if (save.isPending || uploading || deleted) return;
    setTried(true);
    if (titleMissing || itemInvalid) return;
    const items = rows.map((r) => r.item);
    const itemsChanged = JSON.stringify(items) !== JSON.stringify(before) || unsure?.items;
    const titleChanged = title.trim() !== unit?.title || unsure?.title !== undefined;
    const hiddenChanged = hidden !== unit?.hidden || unsure?.hidden !== undefined;
    save.mutate(
      unit
        ? {
            id: unit.id,
            sectionId,
            ...(titleChanged && { title: title.trim() }),
            ...(hiddenChanged && { hidden }),
            ...(itemsChanged && { items, itemsVersion: itemsVersion ?? undefined }),
            standards: standards.change,
          }
        : { sectionId, title: title.trim(), hidden, items, standards: standards.change },
      { onSuccess: onClose },
    );
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send(unit?.itemsVersion);
  };

  return (
    <Card>
      <CardContent>
        <form onSubmit={submit} noValidate aria-labelledby={titleId}>
          <FieldGroup>
            <h3 id={titleId} className="font-heading text-lg font-bold">
              {unit ? t("units.editTitle") : t("units.new")}
            </h3>
            <Field data-invalid={tried && titleMissing}>
              <FieldLabel htmlFor="unit-title">{t("units.title")}</FieldLabel>
              <Input
                id="unit-title"
                dir="auto"
                value={title}
                maxLength={200}
                placeholder={t("units.titlePlaceholder")}
                aria-invalid={tried && titleMissing}
                onChange={(e) => setTitle(e.target.value)}
              />
              {tried && titleMissing && <FieldError>{t("units.titleMissing")}</FieldError>}
            </Field>
            <Field orientation="horizontal">
              <Checkbox
                id="unit-hidden"
                checked={hidden}
                onCheckedChange={(checked) => setHidden(checked)}
              />
              <FieldLabel htmlFor="unit-hidden">{t("units.hide")}</FieldLabel>
            </Field>

            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">{t("units.items")}</span>
              {rows.length === 0 && (
                <p className="text-sm text-muted-foreground">{t("units.emptyUnit")}</p>
              )}
              <ol className="flex flex-col gap-2">
                {rows.map((row, i) => (
                  <li key={row.key} className="flex items-start gap-2 rounded-lg border p-2">
                    <div className="min-w-0 flex-1">
                      <ItemEditor
                        item={row.item}
                        title={titleOf(row.item)}
                        invalid={tried}
                        onChange={(item, unfinished) => update(row.key, item, unfinished)}
                        hrefFor={files.url}
                      />
                    </div>
                    <div className="flex shrink-0 items-center">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("units.itemUp")}
                        disabled={i === 0}
                        onClick={() => shift(i, -1)}
                      >
                        <ArrowUpIcon aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("units.itemDown")}
                        disabled={i === rows.length - 1}
                        onClick={() => shift(i, 1)}
                      >
                        <ArrowDownIcon aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("units.itemRemove")}
                        onClick={() => setRows((rs) => rs.filter((r) => r.key !== row.key))}
                      >
                        <XIcon aria-hidden />
                      </Button>
                    </div>
                  </li>
                ))}
              </ol>
              {adding === "attachment" && (
                <AttachmentsField
                  value={[]}
                  onUploadingChange={setUploading}
                  onChange={(added) => {
                    add(
                      ...added.map((attachment) => ({ kind: "attachment" as const, attachment })),
                    );
                    setAdding(null);
                  }}
                  upload={files.upload}
                  hrefFor={files.url}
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
              )}
              <DropdownMenu>
                <DropdownMenuTrigger
                  className={buttonVariants({ variant: "outline", className: "self-start" })}
                >
                  <PlusIcon aria-hidden />
                  {t("units.addItem")}
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem onClick={() => add({ kind: "page", title: "", body: EMPTY })}>
                    <FileTextIcon aria-hidden />
                    {t("units.addPage")}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() =>
                      add({ kind: "practice", id: crypto.randomUUID(), title: "", questions: [] })
                    }
                  >
                    <ListChecksIcon aria-hidden />
                    {t("units.addPractice")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setAdding("attachment")}>
                    <PlusIcon aria-hidden />
                    {t("units.addAttachment")}
                  </DropdownMenuItem>
                  {work.assignments.some((a) => !linkedAssignments.has(a.id)) && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuGroup>
                        <DropdownMenuLabel>{t("units.addAssignment")}</DropdownMenuLabel>
                        {work.assignments
                          .filter((a) => !linkedAssignments.has(a.id))
                          .map((a) => (
                            <DropdownMenuItem
                              key={a.id}
                              onClick={() => add({ kind: "assignment", assignmentId: a.id })}
                            >
                              <ClipboardListIcon aria-hidden />
                              <span dir="auto">{a.title}</span>
                              <span className="ms-auto ps-4 text-muted-foreground">
                                {shortDate(a.dueAt)}
                              </span>
                            </DropdownMenuItem>
                          ))}
                      </DropdownMenuGroup>
                    </>
                  )}
                  {work.discussions.some((d) => !linkedDiscussions.has(d.id)) && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuGroup>
                        <DropdownMenuLabel>{t("units.addDiscussion")}</DropdownMenuLabel>
                        {work.discussions
                          .filter((d) => !linkedDiscussions.has(d.id))
                          .map((d) => (
                            <DropdownMenuItem
                              key={d.id}
                              onClick={() => add({ kind: "discussion", discussionId: d.id })}
                            >
                              <MessagesSquareIcon aria-hidden />
                              <span dir="auto">{d.title}</span>
                            </DropdownMenuItem>
                          ))}
                      </DropdownMenuGroup>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            <StandardsPicker
              sectionId={sectionId}
              standards={standards}
              unavailable={unavailable}
            />

            {deleted ? (
              <p role="alert">{t("units.deleted")}</p>
            ) : conflict ? (
              <div role="alert" className="flex flex-col items-start gap-2">
                <p>{t("errors.unitChanged")}</p>
                <Button
                  type="button"
                  variant="outline"
                  disabled={uploading}
                  onClick={() => send(conflict.version)}
                >
                  {t("units.saveMine")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={units.isFetching}
                  onClick={() => void loadTheirs()}
                >
                  {t("units.loadTheirs")}
                </Button>
                {units.isError && !units.isFetching && <p>{t("units.theirsFailed")}</p>}
              </div>
            ) : (
              ((save.isError && !unavailable.length) || remove.isError) && (
                <p role="alert">{t("units.saveFailed")}</p>
              )
            )}
            <div className="flex flex-wrap items-center gap-2">
              {unit &&
                !deleted &&
                (confirmDelete ? (
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={remove.isPending}
                    onClick={() => remove.mutate({ id: unit.id }, { onSuccess: onClose })}
                  >
                    {t("units.confirmDelete")}
                  </Button>
                ) : (
                  <Button type="button" variant="ghost" onClick={() => setConfirmDelete(true)}>
                    {t("units.delete")}
                  </Button>
                ))}
              <div className="ms-auto flex gap-2">
                <Button type="button" variant="outline" onClick={onClose}>
                  {t("units.cancel")}
                </Button>
                <Button type="submit" disabled={save.isPending || uploading || deleted}>
                  {t("units.save")}
                </Button>
              </div>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}

function ItemEditor({
  item,
  title,
  invalid,
  onChange,
  hrefFor,
}: {
  item: UnitItem;
  /** The linked work's current title. */
  title: string | undefined;
  invalid: boolean;
  /** `unfinished`: a practice quiz has a question that isn't finished. */
  onChange: (item: UnitItem, unfinished?: boolean) => void;
  hrefFor: (key: string) => string | undefined;
}) {
  const { t } = useTranslation();
  const labels = useEditorLabels();
  const titleId = useId();
  const bodyLabel = useId();
  if (item.kind === "page") {
    const missing = invalid && item.title.trim() === "";
    return (
      <div className="flex flex-col gap-2">
        <Field data-invalid={missing}>
          <FieldLabel htmlFor={titleId}>{t("units.pageTitle")}</FieldLabel>
          <Input
            id={titleId}
            dir="auto"
            value={item.title}
            maxLength={200}
            aria-invalid={missing}
            onChange={(e) => onChange({ ...item, title: e.target.value })}
          />
          {missing && <FieldError>{t("units.pageTitleMissing")}</FieldError>}
        </Field>
        <Field>
          <FieldLabel id={bodyLabel}>{t("units.pageBody")}</FieldLabel>
          <RichTextEditor
            labels={labels}
            defaultValue={item.body}
            aria-labelledby={bodyLabel}
            onChange={(body) => onChange({ ...item, body })}
          />
        </Field>
      </div>
    );
  }
  if (item.kind === "practice") {
    const missing = invalid && item.title.trim() === "";
    return (
      <div className="flex flex-col gap-4">
        <Field data-invalid={missing}>
          <FieldLabel htmlFor={titleId}>{t("units.practiceTitle")}</FieldLabel>
          <Input
            id={titleId}
            dir="auto"
            value={item.title}
            maxLength={200}
            aria-invalid={missing}
            onChange={(e) => onChange({ ...item, title: e.target.value })}
          />
          <FieldDescription>{t("units.practiceHelp")}</FieldDescription>
          {missing && <FieldError>{t("units.practiceTitleMissing")}</FieldError>}
        </Field>
        <QuestionList
          initial={item.questions}
          tried={invalid}
          essays={false}
          onChange={(questions) => {
            const ready = questions.filter((q) => q !== null);
            onChange({ ...item, questions: ready }, ready.length !== questions.length);
          }}
        />
      </div>
    );
  }
  if (item.kind === "attachment")
    return <AttachmentList items={[item.attachment]} hrefFor={hrefFor} />;
  const Icon = item.kind === "assignment" ? ClipboardListIcon : MessagesSquareIcon;
  return (
    <span className="flex items-center gap-2 py-1">
      <Icon className="size-4 text-muted-foreground" aria-hidden />
      <span dir="auto">{title ?? t("units.loading")}</span>
    </span>
  );
}
