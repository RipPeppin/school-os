import { useSourceTarget } from "@school-os/ui/lib/source-target";
import { errorKind, MemoCategory, type MemoAudience, type MemoItem } from "@school-os/contract";
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@school-os/ui/components/badge";
import { Button } from "@school-os/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@school-os/ui/components/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@school-os/ui/components/empty";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Input } from "@school-os/ui/components/input";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";
import { PrintButton, PrintDocument, PrintPlaceholder } from "@school-os/ui/components/print";
import { QueryError } from "@school-os/ui/components/query-error";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import { Textarea } from "@school-os/ui/components/textarea";
import { toast } from "@school-os/ui/components/toast";
import { addDays, gradeName, longDate, personName } from "@school-os/ui/lib/format";
import { memoCategoryIcon } from "@school-os/ui/lib/icons";

import {
  useAddMemoItem,
  useEditMemoItem,
  useMe,
  usePrintSettings,
  useRefreshForPrint,
  useMemoWeek,
  usePublishMemo,
  useReviewMemoItem,
  useStaffGroups,
} from "../hooks.ts";

type Week = { weekOf: string; mayReview: boolean; mayContribute: boolean; gradeLevels: number[] };

/**
 * The weekly memo (issue 481). Readers get the published items meant for them, laid out the same
 * every week and printable. Contributors add items and follow them through review; a reviewer
 * approves, changes, sends back or moves each one, then publishes.
 */
export function MemoPage({ initialWeek }: { initialWeek?: string | undefined }) {
  const { t } = useTranslation();
  const me = useMe();
  const print = usePrintSettings();
  const refreshForPrint = useRefreshForPrint();
  const [weekOf, setWeekOf] = useState(initialWeek);
  const week = useMemoWeek(weekOf);
  const [editing, setEditing] = useState<MemoItem | "new" | null>(null);

  if (week.isPending)
    return (
      <Page width="narrow">
        <ListSkeleton />
        <PrintPlaceholder />
      </Page>
    );
  if (week.isError)
    return (
      <Page width="narrow">
        <QueryError kind={errorKind(week.error)} onRetry={week.refetch} />
        <PrintPlaceholder />
      </Page>
    );
  const data = week.data;
  const published = data.items.filter((i) => i.status === "published");
  const mine = data.items.filter((i) => i.authorId === me.person.id && i.status !== "published");
  const edit = (item: MemoItem) => setEditing(item);
  const title = t("memo.title", { date: longDate(data.weekOf) });

  return (
    <Page width="narrow">
      <PageHeader
        title={title}
        description={data.mayReview ? t("memo.forReviewer") : t("memo.forYou")}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setWeekOf(addDays(data.weekOf, -7))}>
              <ChevronLeftIcon data-icon="inline-start" className="rtl:rotate-180" aria-hidden />
              {t("memo.previousWeek")}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setWeekOf(addDays(data.weekOf, 7))}>
              {t("memo.nextWeek")}
              <ChevronRightIcon data-icon="inline-end" className="rtl:rotate-180" aria-hidden />
            </Button>
            {/* Keyed by week: changing weeks cancels a print still waiting on its refresh. */}
            <PrintButton
              key={data.weekOf}
              disabled={print === "loading"}
              refresh={refreshForPrint}
            />
            {data.mayContribute && (
              <Button size="sm" onClick={() => setEditing("new")}>
                <PlusIcon data-icon="inline-start" aria-hidden />
                {t("memo.add")}
              </Button>
            )}
          </div>
        }
      />

      {data.mayReview ? (
        <ReviewQueue week={data} onEdit={edit} />
      ) : (
        mine.length > 0 && (
          <PageSection title={t("memo.yourItems")}>
            <ItemList items={mine} week={data} onEdit={edit} />
          </PageSection>
        )
      )}

      <PublishedMemo
        items={published}
        onEdit={data.mayReview ? edit : undefined}
        titled={data.mayReview || mine.length > 0}
      />

      {/* On paper: what a reader gets, this week's published items, without the review tools. */}
      <PrintDocument schoolName={me.school.name} title={title} settings={print}>
        <PublishedMemo items={published} onEdit={undefined} titled={false} />
      </PrintDocument>

      {editing && (
        <ItemDialog
          week={data}
          editing={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Page>
  );
}

/** What waits for the reviewer, in the order they work through it, then Publish. */
function ReviewQueue({ week, onEdit }: { week: Week & { items: MemoItem[] }; onEdit: Edit }) {
  const { t } = useTranslation();
  const publish = usePublishMemo();
  const waiting = week.items.filter((i) => i.status === "submitted");
  const returned = week.items.filter((i) => i.status === "returned");
  const approved = week.items.filter((i) => i.status === "approved");
  return (
    <>
      <PageSection title={t("memo.waiting")}>
        {waiting.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("memo.nothingWaiting")}</p>
        ) : (
          <ItemList items={waiting} week={week} onEdit={onEdit} />
        )}
      </PageSection>
      {returned.length > 0 && (
        <PageSection title={t("memo.sentBack")}>
          <ItemList items={returned} week={week} onEdit={onEdit} />
        </PageSection>
      )}
      {approved.length > 0 && (
        <PageSection
          title={t("memo.ready")}
          description={t("memo.publishHint")}
          actions={
            <Button
              disabled={publish.isPending}
              onClick={() =>
                publish.mutate(
                  { weekOf: week.weekOf },
                  {
                    onSuccess: ({ published }) =>
                      toast.add({ title: t("memo.publishedToast", { count: published }) }),
                  },
                )
              }
            >
              {t("memo.publish", { count: approved.length })}
            </Button>
          }
        >
          {publish.isError && <ErrorText>{t("memo.failed")}</ErrorText>}
          <ItemList items={approved} week={week} onEdit={onEdit} />
        </PageSection>
      )}
    </>
  );
}

type Edit = (item: MemoItem) => void;

/** Items not yet out, with their state, the reviewer's note, and what may be done next. */
function ItemList({ items, week, onEdit }: { items: MemoItem[]; week: Week; onEdit: Edit }) {
  const { t } = useTranslation();
  const review = useReviewMemoItem();
  const audience = useAudienceLabel();
  const target = useSourceTarget();
  const [returning, setReturning] = useState<MemoItem | null>(null);
  const decide = (item: MemoItem, kind: "approve" | "nextWeek") =>
    review.mutate(
      { id: item.id, decision: { kind } },
      { onSuccess: () => toast.add({ title: t(`memo.${kind}Done`) }) },
    );
  const badge = {
    submitted: "secondary",
    returned: "warning",
    approved: "done",
    published: "secondary",
  } as const;
  return (
    <>
      {review.isError && <ErrorText>{t("memo.failed")}</ErrorText>}
      <ul className="flex flex-col gap-3">
        {items.map((item) => (
          <li
            key={item.id}
            {...target("memo-" + item.id)}
            className="flex flex-col gap-2 rounded-xl border bg-card p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <bdi className="font-medium">{item.heading}</bdi>
              <Badge variant={badge[item.status]}>{t(`memo.status.${item.status}`)}</Badge>
            </div>
            <p dir="auto" className="line-clamp-3 text-sm whitespace-pre-line">
              {item.body}
            </p>
            <p className="text-xs text-muted-foreground">
              {[
                t(`memo.categories.${item.category}`),
                audience(item.audience, item.groupName),
                week.mayReview && t("memo.from", { name: personName(item.author) }),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {item.note && (
              <p className="text-sm">
                <span className="font-medium">{t("memo.noteLabel")}</span> <bdi>{item.note}</bdi>
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {week.mayReview && item.status !== "approved" && (
                <Button
                  size="sm"
                  disabled={review.isPending}
                  onClick={() => decide(item, "approve")}
                >
                  {t("memo.approve")}
                </Button>
              )}
              {(week.mayReview || (week.mayContribute && item.status !== "approved")) && (
                <Button size="sm" variant="outline" onClick={() => onEdit(item)}>
                  {t("memo.edit")}
                </Button>
              )}
              {week.mayReview && item.status !== "returned" && (
                <Button size="sm" variant="outline" onClick={() => setReturning(item)}>
                  {t("memo.sendBack")}
                </Button>
              )}
              {week.mayReview && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={review.isPending}
                  onClick={() => decide(item, "nextWeek")}
                >
                  {t("memo.moveNext")}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {returning && <SendBackDialog item={returning} onClose={() => setReturning(null)} />}
    </>
  );
}

/** The memo as readers get it, by category, on screen and in the printout. */
function PublishedMemo({
  items,
  onEdit,
  titled,
}: {
  items: MemoItem[];
  onEdit: Edit | undefined;
  titled: boolean;
}) {
  const { t } = useTranslation();
  const audience = useAudienceLabel();
  const target = useSourceTarget();
  const body =
    items.length === 0 ? (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>{t("memo.none")}</EmptyTitle>
          <EmptyDescription>{t("memo.noneHint")}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    ) : (
      <div className="typeset typeset-post">
        {MemoCategory.options
          .filter((c) => items.some((i) => i.category === c))
          .map((c) => {
            const Icon = memoCategoryIcon[c];
            return (
              <section key={c}>
                <h2 className="flex items-center gap-2">
                  <Icon className="size-5 text-muted-foreground" aria-hidden />
                  {t(`memo.categories.${c}`)}
                </h2>
                {items
                  .filter((i) => i.category === c)
                  .map((i) => (
                    <article key={i.id} {...target("memo-" + i.id)} className="break-inside-avoid">
                      <h3 dir="auto">{i.heading}</h3>
                      <p dir="auto" className="whitespace-pre-line">
                        {i.body}
                      </p>
                      <p className="text-muted-foreground">
                        <small>
                          {[audience(i.audience, i.groupName), i.editedAt && t("memo.updated")]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                      </p>
                      {onEdit && (
                        <Button size="sm" variant="outline" onClick={() => onEdit(i)}>
                          {t("memo.edit")}
                        </Button>
                      )}
                    </article>
                  ))}
              </section>
            );
          })}
      </div>
    );
  return titled ? <PageSection title={t("memo.publishedTitle")}>{body}</PageSection> : body;
}

function useAudienceLabel() {
  const { t } = useTranslation();
  return (a: MemoAudience, groupName?: string) =>
    a.scope === "school"
      ? t("memo.allFamilies")
      : a.scope === "grade"
        ? t("memo.gradeFamilies", { grade: gradeName(a.gradeLevel) })
        : a.scope === "staff"
          ? t("memo.allStaff")
          : (groupName ?? t("memo.staff"));
}

const audienceOf = (choice: string): MemoAudience =>
  choice === "staff"
    ? { scope: "staff" }
    : choice.startsWith("group-")
      ? { scope: "staffGroup", groupId: choice.slice("group-".length) }
      : choice.startsWith("grade-")
        ? { scope: "grade", gradeLevel: Number(choice.slice("grade-".length)) }
        : { scope: "school" };

const choiceOf = (a: MemoAudience) =>
  a.scope === "grade"
    ? `grade-${a.gradeLevel}`
    : a.scope === "staffGroup"
      ? `group-${a.groupId}`
      : a.scope;

type Errors = { heading?: string | undefined; body?: string | undefined };

/** Write or change one item. The author's change goes back for review; a reviewer's doesn't. */
function ItemDialog({
  week,
  editing,
  onClose,
}: {
  week: Week;
  editing: MemoItem | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const add = useAddMemoItem();
  const change = useEditMemoItem();
  const save = editing ? change : add;
  const staffGroups = useStaffGroups(true);
  // Memo contributors and reviewers may list groups. shortcut: a failed load offers "All staff"
  // alone, without an error; show one if people miss their group.
  const groups = staffGroups.isSuccess ? staffGroups.data : [];
  const [heading, setHeading] = useState(editing?.heading ?? "");
  const [body, setBody] = useState(editing?.body ?? "");
  const [category, setCategory] = useState<MemoCategory>(editing?.category ?? "general");
  const [choice, setChoice] = useState(editing ? choiceOf(editing.audience) : "school");
  const [errors, setErrors] = useState<Errors>({});

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found: Errors = {};
    if (!heading.trim()) found.heading = t("memo.errors.heading");
    if (!body.trim()) found.body = t("memo.errors.body");
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(`memo-${first}`)?.focus();
      return;
    }
    const item = { heading, body, category, audience: audienceOf(choice) };
    const done = (message: string) => () => {
      toast.add({ title: message, type: "success" });
      onClose();
    };
    if (editing) change.mutate({ id: editing.id, ...item }, { onSuccess: done(t("memo.saved")) });
    else
      add.mutate(
        { weekOf: week.weekOf, ...item },
        { onSuccess: done(week.mayReview ? t("memo.addedApproved") : t("memo.added")) },
      );
  };
  const categories = MemoCategory.options.map((c) => ({
    value: c,
    label: t(`memo.categories.${c}`),
  }));
  const audiences = [
    { value: "school", label: t("memo.allFamilies") },
    ...week.gradeLevels.map((g) => ({
      value: `grade-${g}`,
      label: t("memo.gradeFamilies", { grade: gradeName(g) }),
    })),
    { value: "staff", label: t("memo.allStaff") },
    ...groups.map((g) => ({ value: `group-${g.id}`, label: g.name })),
  ];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{editing ? t("memo.editTitle") : t("memo.addTitle")}</DialogTitle>
            <DialogDescription>
              {editing?.status === "published"
                ? t("memo.editPublishedHint")
                : week.mayReview
                  ? t("memo.reviewerHint")
                  : t("memo.contributorHint")}
            </DialogDescription>
          </DialogHeader>

          <Field id="memo-heading" label={t("memo.heading")} error={errors.heading}>
            <Input
              id="memo-heading"
              dir="auto"
              maxLength={120}
              value={heading}
              onChange={(e) => {
                setHeading(e.target.value);
                setErrors((prev) => ({ ...prev, heading: undefined }));
              }}
              aria-invalid={!!errors.heading || undefined}
              aria-describedby={errors.heading ? "memo-heading-error" : undefined}
            />
          </Field>
          <Field id="memo-body" label={t("memo.text")} error={errors.body}>
            <Textarea
              id="memo-body"
              dir="auto"
              rows={5}
              maxLength={2000}
              value={body}
              onChange={(e) => {
                setBody(e.target.value);
                setErrors((prev) => ({ ...prev, body: undefined }));
              }}
              aria-invalid={!!errors.body || undefined}
              aria-describedby={errors.body ? "memo-body-error" : undefined}
            />
          </Field>
          <Field id="memo-category" label={t("memo.category")}>
            <Select
              items={categories}
              value={category}
              onValueChange={(v) => setCategory(MemoCategory.catch("general").parse(v))}
            >
              <SelectTrigger id="memo-category" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {categories.map((c) => (
                  <SelectItem key={c.value} value={c.value}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field id="memo-audience" label={t("memo.for")}>
            <Select
              items={audiences}
              value={choice}
              onValueChange={(v) => setChoice(v ?? "school")}
            >
              <SelectTrigger id="memo-audience" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectLabel>{t("memo.families")}</SelectLabel>
                  {audiences
                    .filter((a) => a.value === "school" || a.value.startsWith("grade-"))
                    .map((a) => (
                      <SelectItem key={a.value} value={a.value}>
                        {a.label}
                      </SelectItem>
                    ))}
                </SelectGroup>
                <SelectGroup>
                  <SelectLabel>{t("memo.staff")}</SelectLabel>
                  {audiences
                    .filter((a) => a.value === "staff" || a.value.startsWith("group-"))
                    .map((a) => (
                      <SelectItem key={a.value} value={a.value}>
                        {a.label}
                      </SelectItem>
                    ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>

          <DialogFooter className="flex-wrap items-center">
            {save.isError && <ErrorText className="me-auto">{t("memo.failed")}</ErrorText>}
            <Button variant="ghost" type="button" onClick={onClose}>
              {t("memo.cancel")}
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending
                ? t("memo.saving")
                : editing || week.mayReview
                  ? t("memo.save")
                  : t("memo.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The reviewer says what should change; the author sees it on the item. */
function SendBackDialog({ item, onClose }: { item: MemoItem; onClose: () => void }) {
  const { t } = useTranslation();
  const review = useReviewMemoItem();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!note.trim()) {
      setError(t("memo.errors.note"));
      document.getElementById("memo-note")?.focus();
      return;
    }
    review.mutate(
      { id: item.id, decision: { kind: "sendBack", note } },
      {
        onSuccess: () => {
          toast.add({ title: t("memo.sendBackDone") });
          onClose();
        },
      },
    );
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t("memo.sendBackTitle", { name: personName(item.author) })}</DialogTitle>
            <DialogDescription dir="auto">{item.heading}</DialogDescription>
          </DialogHeader>
          <Field id="memo-note" label={t("memo.note")} error={error}>
            <Textarea
              id="memo-note"
              dir="auto"
              rows={3}
              maxLength={500}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                setError(undefined);
              }}
              aria-invalid={!!error || undefined}
              aria-describedby={error ? "memo-note-error" : undefined}
            />
          </Field>
          <DialogFooter className="flex-wrap items-center">
            {review.isError && <ErrorText className="me-auto">{t("memo.failed")}</ErrorText>}
            <Button variant="ghost" type="button" onClick={onClose}>
              {t("memo.cancel")}
            </Button>
            <Button type="submit" disabled={review.isPending}>
              {t("memo.sendBack")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {error && <ErrorText id={`${id}-error`}>{error}</ErrorText>}
    </div>
  );
}
