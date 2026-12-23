// Curriculum standards (issue 606): the school's sets, and importing one from a CASE link, a CASE file or
// the school's own spreadsheet. Every import shows what it would change before anything is saved.
import {
  errorKind,
  holds,
  MAX_STANDARDS_BYTES,
  STANDARD_COLUMNS,
  standardsCsv,
  toCsv,
  type StandardSetSummary,
  type StandardsListed,
  type StandardsPreview,
  type StandardsProblem,
  type StandardsSource,
} from "@school-os/contract";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, AlertDescription, AlertTitle } from "@school-os/ui/components/alert";
import { Badge } from "@school-os/ui/components/badge";
import { Button } from "@school-os/ui/components/button";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { Textarea } from "@school-os/ui/components/textarea";
import { toast } from "@school-os/ui/components/toast";
import { downloadCsv } from "@school-os/ui/lib/csv";
import { statusIcon } from "@school-os/ui/lib/icons";
import { DownloadIcon } from "lucide-react";

import { useFormat } from "../format.ts";
import {
  useImportStandards,
  useMe,
  usePreviewStandards,
  useReadStandards,
  useSetStandardsActive,
  useStandardSets,
} from "../hooks.ts";
import { useRoleText } from "../role-text.ts";
import { FileChooser } from "./import-files.tsx";

/** The set being updated, or a new one. */
type Target = StandardSetSummary | "new";

export function StandardsPage() {
  const { t } = useTranslation();
  const me = useMe();
  const allowed = holds(me.person, "manageStandards");
  if (!allowed)
    return (
      <Page width="narrow">
        <PageHeader title={t("standards.title")} />
        <p className="text-muted-foreground">{t("standards.notAllowed")}</p>
      </Page>
    );
  return <Standards />;
}

function Standards() {
  const { t } = useTranslation();
  const sets = useStandardSets();
  const [target, setTarget] = useState<Target>();
  // A set just imported from a spreadsheet, whose new IDs the school needs for its next update.
  const [filled, setFilled] = useState<StandardSetSummary>();
  const importButton = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  // Keyboard focus goes back to a button that is still there when the import closes.
  useEffect(() => {
    if (!target && wasOpen.current) importButton.current?.focus();
    wasOpen.current = !!target;
  }, [target]);

  return (
    <Page width="narrow">
      <PageHeader
        title={t("standards.title")}
        description={t("standards.description")}
        actions={
          !target && (
            <Button
              ref={importButton}
              onClick={() => {
                setFilled(undefined);
                setTarget("new");
              }}
            >
              {t("standards.import")}
            </Button>
          )
        }
      />
      {target ? (
        <ImportStandards
          target={target}
          onClose={() => setTarget(undefined)}
          onSaved={(set) => {
            toast.success(t("standards.saved", { title: set.title }));
            setFilled(set.source === "csv" ? set : undefined);
            setTarget(undefined);
          }}
        />
      ) : (
        <>
          {filled && (
            <Alert>
              <statusIcon.info aria-hidden />
              <AlertTitle>{t("standards.idsTitle")}</AlertTitle>
              <AlertDescription className="flex flex-col items-start gap-3">
                {t("standards.idsHelp")}
                <DownloadSet set={filled} />
              </AlertDescription>
            </Alert>
          )}
          <PageSection title={t("standards.sets")}>
            {sets.isPending && <ListSkeleton announce />}
            {sets.isLoadingError && (
              <QueryError kind={errorKind(sets.error)} onRetry={sets.refetch} />
            )}
            {sets.data?.length === 0 && (
              <p className="text-sm text-muted-foreground">{t("standards.none")}</p>
            )}
            {sets.data && sets.data.length > 0 && (
              <ul className="flex flex-col gap-3">
                {sets.data.map((set) => (
                  <li key={set.id}>
                    <SetCard
                      set={set}
                      onUpdate={() => {
                        setFilled(undefined);
                        setTarget(set);
                      }}
                    />
                  </li>
                ))}
              </ul>
            )}
          </PageSection>
        </>
      )}
    </Page>
  );
}

function SetCard({ set, onUpdate }: { set: StandardSetSummary; onUpdate: () => void }) {
  const { t } = useTranslation();
  const { date } = useFormat();
  const id = useId();
  const active = useSetStandardsActive();
  return (
    <article
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-3 rounded-xl border bg-card p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 id={`${id}-title`} dir="auto" className="min-w-0 font-medium break-words">
          {set.title}
        </h3>
        <Badge variant={set.active ? "done" : "outline"}>
          {t(set.active ? "standards.on" : "standards.off")}
        </Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        {[
          t("standards.count", { count: set.current }),
          ...(set.retired ? [t("standards.retiredCount", { count: set.retired })] : []),
          t("standards.updatedOn", { date: date(set.importedAt) }),
        ].join(" · ")}
      </p>
      {set.url && (
        <p className="text-sm text-muted-foreground">
          {t("standards.from")}{" "}
          <bdi dir="ltr" className="break-all">
            {set.url}
          </bdi>
        </p>
      )}
      {set.notice && (
        <p dir="auto" className="text-xs whitespace-pre-line text-muted-foreground">
          {set.notice}
        </p>
      )}
      {/* The buttons repeat on every card, so each also says which set it is for. */}
      <div className="flex flex-wrap gap-2">
        <Button
          id={`${id}-update`}
          aria-labelledby={`${id}-update ${id}-title`}
          variant="outline"
          size="sm"
          onClick={onUpdate}
        >
          {t("standards.update")}
        </Button>
        <Button
          id={`${id}-active`}
          aria-labelledby={`${id}-active ${id}-title`}
          variant="outline"
          size="sm"
          aria-disabled={active.isPending}
          onClick={() =>
            !active.isPending &&
            active.mutate(
              { setId: set.id, active: !set.active },
              {
                onSuccess: () =>
                  toast.success(
                    t(set.active ? "standards.turnedOff" : "standards.turnedOn", {
                      title: set.title,
                    }),
                  ),
              },
            )
          }
        >
          {t(set.active ? "standards.turnOff" : "standards.turnOn")}
        </Button>
        {set.source === "csv" && <DownloadSet set={set} />}
      </div>
      {active.isError && <ErrorText>{t(`errors.${errorKind(active.error)}`)}</ErrorText>}
    </article>
  );
}

function DownloadSet({ set }: { set: StandardSetSummary }) {
  const { t } = useTranslation();
  const id = useId();
  const read = useReadStandards();
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        aria-disabled={read.isPending}
        aria-describedby={`${id}-set`}
        onClick={() =>
          !read.isPending &&
          read.mutate(set.id, {
            onSuccess: (standards) =>
              downloadCsv(
                `${set.title.replace(/[\\/:*?"<>|]+/g, "-")}.csv`,
                standardsCsv(standards),
              ),
          })
        }
      >
        <DownloadIcon data-icon="inline-start" />
        {t("standards.download")}
      </Button>
      <span id={`${id}-set`} hidden>
        {set.title}
      </span>
      {read.isError && <ErrorText>{t(`errors.${errorKind(read.error)}`)}</ErrorText>}
    </>
  );
}

/** Each step replaces the one before, so focus moves to the new step's heading. */
function focusHeading(step: HTMLDivElement | null) {
  const heading = step?.querySelector("h2");
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus();
}

/** Choose a link or a file, check what it changes, then save. */
function ImportStandards({
  target,
  onClose,
  onSaved,
}: {
  target: Target;
  onClose: () => void;
  onSaved: (set: StandardSetSummary) => void;
}) {
  const { t } = useTranslation();
  const set = target === "new" ? undefined : target;
  const preview = usePreviewStandards();
  const save = useImportStandards();
  const [source, setSource] = useState<StandardsSource>();
  // A spreadsheet waiting for the name of its set.
  const [sheet, setSheet] = useState<{ file: string; name: string }>();
  const [stale, setStale] = useState(false);
  // isPending lags a render, so a double click would send twice; this flag doesn't.
  const saving = useRef(false);
  const ready = preview.data?.kind === "ready" ? preview.data : undefined;
  const step = ready ? "review" : sheet ? "sheet" : "choose";

  const about = set ? { setId: set.id } : {};
  // Busy buttons use aria-disabled, not disabled, which would drop keyboard focus to the page.
  const check = (from: StandardsSource) => {
    if (preview.isPending) return;
    setSource(from);
    setStale(false);
    save.reset();
    preview.mutate({ source: from, ...about });
  };
  const back = () => {
    save.reset();
    preview.reset();
  };
  const submit = (from: StandardsSource, { fingerprint }: StandardsPreview) => {
    if (saving.current) return;
    saving.current = true;
    save.mutate(
      { source: from, fingerprint, ...about },
      {
        onSuccess: (result) => {
          if (result.kind === "saved") onSaved(result.set);
          else {
            // The file or the set isn't what was previewed: show what it would change now, or why it can't.
            check(from);
            setStale(result.kind === "stale");
          }
        },
        onSettled: () => {
          saving.current = false;
        },
      },
    );
  };

  const problem = preview.data?.kind === "problem" ? preview.data.problem : undefined;
  const status = (
    <>
      <output className="block text-sm">{preview.isPending && t("standards.reading")}</output>
      {problem && <Problem problem={problem} />}
      {preview.isError && <ErrorText>{t(`errors.${errorKind(preview.error)}`)}</ErrorText>}
    </>
  );
  return (
    <div key={step} ref={focusHeading} className="flex flex-col gap-8">
      {ready && source ? (
        <Review
          preview={ready}
          stale={stale}
          busy={save.isPending || preview.isPending}
          error={save.isError && <ErrorText>{t(`errors.${errorKind(save.error)}`)}</ErrorText>}
          onSave={() => submit(source, ready)}
          onBack={back}
          onClose={onClose}
        />
      ) : sheet ? (
        <SheetForm
          sheet={sheet}
          // Going back from the review keeps what was typed.
          typed={source?.kind === "csv" && source.file === sheet.file ? source : (set ?? {})}
          busy={preview.isPending}
          status={status}
          onCheck={check}
          onBack={() => {
            preview.reset();
            setSheet(undefined);
          }}
        />
      ) : (
        <Choose
          set={set}
          link={source?.kind === "link" ? source.url : (set?.url ?? "")}
          busy={preview.isPending}
          status={status}
          onLink={(url) => check({ kind: "link", url })}
          onFile={(file, name) => {
            preview.reset();
            if (file.trimStart().startsWith("{")) check({ kind: "case", file });
            else setSheet({ file, name });
          }}
          onClose={onClose}
        />
      )}
    </div>
  );
}

/** Text from a file, kept in its own direction inside an Arabic sentence. */
const isolate = (v: string | undefined) => (v ? `\u2068${v}\u2069` : "");

function Problem({ problem: p }: { problem: StandardsProblem }) {
  const { t } = useTranslation();
  return (
    <Alert variant="destructive">
      <statusIcon.destructive aria-hidden />
      <AlertTitle>{t("standards.cantImport")}</AlertTitle>
      <AlertDescription className="break-words">
        {p.row !== undefined && `${t("standards.row", { row: p.row })} `}
        {p.item && `${t("standards.item", { item: isolate(p.item) })} `}
        {t(`standards.problem.${p.code}`, { detail: isolate(p.detail) })}
      </AlertDescription>
    </Alert>
  );
}

function Choose({
  set,
  link,
  busy,
  status,
  onLink,
  onFile,
  onClose,
}: {
  set: StandardSetSummary | undefined;
  /** The link typed before, or the one the set came from. */
  link: string;
  busy: boolean;
  status: React.ReactNode;
  onLink: (url: string) => void;
  onFile: (file: string, name: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [url, setUrl] = useState(link);
  const csv = set?.source === "csv";
  return (
    <PageSection
      title={set ? t("standards.updateTitle", { title: set.title }) : t("standards.newTitle")}
      description={t(set ? "standards.updateHelp" : "standards.newHelp")}
    >
      {!csv && (
        <form
          className="flex flex-col gap-3 rounded-xl border bg-card p-4"
          onSubmit={(e) => {
            e.preventDefault();
            onLink(url.trim());
          }}
        >
          <Field>
            <FieldLabel htmlFor={`${id}-url`}>{t("standards.link")}</FieldLabel>
            <Input
              id={`${id}-url`}
              type="url"
              dir="ltr"
              required
              maxLength={2000}
              placeholder="https://"
              aria-describedby={`${id}-url-help`}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <FieldDescription id={`${id}-url-help`}>{t("standards.linkHelp")}</FieldDescription>
          </Field>
          <div>
            <Button type="submit" aria-disabled={busy}>
              {t("standards.checkLink")}
            </Button>
          </div>
        </form>
      )}
      {!csv && <p className="text-sm font-medium">{t("standards.orFile")}</p>}
      <FileChooser
        label={t(
          csv ? "standards.chooseCsv" : set ? "standards.chooseCase" : "standards.chooseFile",
        )}
        hint={t(csv ? "standards.csvHint" : set ? "standards.caseHint" : "standards.fileHint")}
        accept={
          csv
            ? ".csv,text/csv"
            : set
              ? ".json,application/json"
              : ".json,.csv,application/json,text/csv"
        }
        limit={{ bytes: MAX_STANDARDS_BYTES, tooBig: t("standards.fileTooBig") }}
        onFile={(file, name) => {
          if (!busy) onFile(file, name);
        }}
      />
      {status}
      <div className="flex flex-wrap gap-2">
        {!set && (
          <Button
            variant="outline"
            onClick={() => downloadCsv("standards-template.csv", toCsv([[...STANDARD_COLUMNS]]))}
          >
            <DownloadIcon data-icon="inline-start" />
            {t("standards.template")}
          </Button>
        )}
        {csv && <DownloadSet set={set} />}
        <Button variant="ghost" onClick={onClose}>
          {t("standards.cancel")}
        </Button>
      </div>
    </PageSection>
  );
}

/** A spreadsheet can't say what its set is called or who owns the text, so the person does. */
function SheetForm({
  sheet,
  typed,
  busy,
  status,
  onCheck,
  onBack,
}: {
  sheet: { file: string; name: string };
  typed: { title?: string; notice?: string | null | undefined };
  busy: boolean;
  status: React.ReactNode;
  onCheck: (source: StandardsSource) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const get = (key: string) => {
      const v = form.get(key);
      return typeof v === "string" ? v.trim() : "";
    };
    onCheck({ kind: "csv", file: sheet.file, title: get("title"), notice: get("notice") });
  };
  return (
    <PageSection title={t("standards.nameTitle")}>
      <form onSubmit={submit} className="rounded-xl border bg-card p-4">
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor={`${id}-title`}>{t("standards.name")}</FieldLabel>
            <Input
              id={`${id}-title`}
              name="title"
              dir="auto"
              required
              pattern=".*\S.*"
              maxLength={200}
              defaultValue={typed.title ?? sheet.name.replace(/\.csv$/i, "").slice(0, 200)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-notice`}>{t("standards.noticeLabel")}</FieldLabel>
            <Textarea
              id={`${id}-notice`}
              name="notice"
              dir="auto"
              maxLength={5000}
              aria-describedby={`${id}-notice-help`}
              defaultValue={typed.notice ?? ""}
            />
            <FieldDescription id={`${id}-notice-help`}>
              {t("standards.noticeHelp")}
            </FieldDescription>
          </Field>
          {status}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" aria-disabled={busy}>
              {t("standards.checkFile")}
            </Button>
            <Button type="button" variant="ghost" onClick={onBack}>
              {t("standards.back")}
            </Button>
          </div>
        </FieldGroup>
      </form>
    </PageSection>
  );
}

const KINDS = ["added", "changed", "returned", "retired"] as const;

/** One value an import replaces, new and old. Blank values read as "none". */
function ChangedField({
  field,
  now,
  was,
}: {
  field: "title" | "notice" | "url" | "code" | "subject" | "grades" | "parent" | "type";
  now: string | null;
  was: string | null | undefined;
}) {
  const { t } = useTranslation();
  if (was === undefined) return null;
  const show = (v: string | null) => (v ? isolate(v) : t("standards.noValue"));
  return (
    <p>
      {t("standards.fieldChanged", {
        field: t(`standards.field.${field}`),
        now: show(now),
        before: show(was),
      })}
    </p>
  );
}

/** A standard in the preview: where a new one goes, or what changes on one the set has. */
function Listed({ standard: s, added }: { standard: StandardsListed; added: boolean }) {
  const { t } = useTranslation();
  const { gradeName } = useFormat();
  const { list } = useRoleText();
  const grades = (levels: number[]) => list(levels.map(gradeName));
  const { before = {} } = s;
  const fields = [
    { field: "code", now: s.code, was: before.code },
    { field: "subject", now: s.subject, was: before.subject },
    { field: "grades", now: grades(s.grades), was: before.grades && grades(before.grades) },
    { field: "parent", now: s.parent, was: before.parent },
    { field: "type", now: s.type, was: before.type },
  ] as const;
  return (
    <li className="break-words">
      <p dir="auto">
        {s.code && <span className="font-medium">{s.code} </span>}
        {s.text}
      </p>
      <div className="text-muted-foreground">
        {before.text !== undefined && <p>{t("standards.before", { text: before.text })}</p>}
        {fields.map(({ field, now, was }) => {
          if (was !== undefined)
            return <ChangedField key={field} field={field} now={now} was={was} />;
          return (
            added &&
            (field === "subject" || field === "grades" || field === "parent") && (
              <p key={field}>
                {t("standards.fieldNow", {
                  field: t(`standards.field.${field}`),
                  now: now ? isolate(now) : t("standards.noValue"),
                })}
              </p>
            )
          );
        })}
      </div>
    </li>
  );
}

/** What saving will change: the set itself, the counts, then the standards behind each. */
function Review({
  preview: p,
  stale,
  busy,
  error,
  onSave,
  onBack,
  onClose,
}: {
  preview: StandardsPreview;
  stale: boolean;
  busy: boolean;
  error: React.ReactNode;
  onSave: () => void;
  onBack: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <PageSection
      title={t("standards.reviewTitle")}
      description={
        p.updates === null
          ? t("standards.reviewNew", { title: p.title })
          : t("standards.reviewUpdate", { title: p.updates })
      }
    >
      {stale && (
        <Alert role="alert">
          <statusIcon.warning aria-hidden />
          <AlertTitle>{t("standards.staleTitle")}</AlertTitle>
          <AlertDescription>{t("standards.staleHelp")}</AlertDescription>
        </Alert>
      )}
      {p.upToDate && <p className="font-medium">{t("standards.upToDate")}</p>}
      {Object.keys(p.before).length > 0 && (
        <div className="rounded-xl border bg-card p-3 text-sm break-words">
          <h3 className="text-base font-medium">{t("standards.setChanges")}</h3>
          <ChangedField field="title" now={p.title} was={p.before.title} />
          <ChangedField field="notice" now={p.notice} was={p.before.notice} />
          <ChangedField field="url" now={p.url} was={p.before.url} />
        </div>
      )}
      <dl className="flex flex-col divide-y rounded-xl border bg-card">
        {[
          ...KINDS.map((kind) => ({ kind, count: p[kind].count })),
          { kind: "unchanged" as const, count: p.unchanged },
        ].map(({ kind, count }) => (
          <div key={kind} className="flex items-baseline justify-between gap-4 p-3">
            <dt>
              <span className="font-medium">{t(`standards.change.${kind}`)}</span>
              <span className="block text-sm text-muted-foreground">
                {t(`standards.changeHelp.${kind}`)}
              </span>
            </dt>
            <dd className="font-semibold tabular-nums">{count}</dd>
          </div>
        ))}
      </dl>
      {p.moved && <p className="text-sm">{t("standards.moved")}</p>}
      {KINDS.map((kind) => {
        const { count, first } = p[kind];
        return (
          count > 0 && (
            <details key={kind} className="rounded-xl border bg-card p-3">
              <summary className="cursor-pointer font-medium">
                {t("standards.show", { change: t(`standards.change.${kind}`), count })}
              </summary>
              <ul className="mt-2 flex flex-col gap-3 text-sm">
                {first.map((s, i) => (
                  <Listed key={i} standard={s} added={kind === "added"} />
                ))}
              </ul>
              {count > first.length && (
                <p className="mt-2 text-sm text-muted-foreground">
                  {t("standards.more", { count: count - first.length })}
                </p>
              )}
            </details>
          )
        );
      })}
      {p.repeatedCodes.length > 0 && (
        <Alert>
          <statusIcon.warning aria-hidden />
          <AlertTitle>{t("standards.repeatedTitle")}</AlertTitle>
          <AlertDescription className="break-words">{p.repeatedCodes.join(", ")}</AlertDescription>
        </Alert>
      )}
      {p.notice && (
        <div className="text-sm">
          <h3 className="font-medium">{t("standards.notice")}</h3>
          <p dir="auto" className="whitespace-pre-line text-muted-foreground">
            {p.notice}
          </p>
        </div>
      )}
      {error}
      <div className="flex flex-wrap gap-2">
        {p.upToDate ? (
          <Button onClick={onClose}>{t("standards.done")}</Button>
        ) : (
          <Button onClick={onSave} aria-disabled={busy}>
            {busy ? t("standards.saving") : t("standards.save")}
          </Button>
        )}
        <Button variant="ghost" onClick={onBack} disabled={busy}>
          {t("standards.back")}
        </Button>
      </div>
    </PageSection>
  );
}
