import type { ImportPreview, ImportReport } from "@school-os/contract";
import {
  errorKind,
  hasRole,
  IMPORT_COLUMNS,
  IMPORT_OPTIONAL_COLUMNS,
  MAX_IMPORT_BYTES,
  parseCsv,
} from "@school-os/contract";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Alert, AlertDescription, AlertTitle } from "@school-os/ui/components/alert";
import { Badge } from "@school-os/ui/components/badge";
import { Button } from "@school-os/ui/components/button";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@school-os/ui/components/table";
import { ToggleGroup, ToggleGroupItem } from "@school-os/ui/components/toggle-group";
import { statusIcon } from "@school-os/ui/lib/icons";
import { DownloadIcon, FileUpIcon } from "lucide-react";

import { useFormat } from "../format.ts";
import { ColumnMapping, guessMapping, type Mapping } from "./column-mapping.tsx";
import { useImportCommit, useImportPreview, useMe } from "../hooks.ts";

const COLUMNS = [...IMPORT_OPTIONAL_COLUMNS, ...IMPORT_COLUMNS].join(",");
const FIELDS = [
  ...IMPORT_COLUMNS.map((name) => ({ name, required: true })),
  ...IMPORT_OPTIONAL_COLUMNS.map((name) => ({ name, required: false })),
];

// Made-up names for trying the import. Never put a real school's file in the repo.
const SAMPLE = [
  COLUMNS,
  "S-101,Yusuf,Qasim,4,Hana,Qasim,hana.q@example.com,813-555-0140",
  "S-102,Mariam,Qasim,1,Hana,Qasim,HANA.Q@example.com,",
  "S-103,Idris,Qasim,9,Tariq,Qasim,tariq.q@example.com,",
  "S-104,Zainab,Farouk,K,Amal,Farouk,amal@example.com,(727) 555-0122",
  "S-105,Bilal,Nasser,6,Huda,Ibrahim,,727 555 0122",
  "S-106,Sami,Darwish,14,Lina,Darwish,lina@example.com,",
  "S-107,Noor,Saleh,3,Omar,Saleh,omar.saleh@example,",
].join("\n");

type Decision = "join" | "separate" | "skip" | "add";
type Change = ImportPreview["changes"][number];
type Skipped = ImportReport["rowsSkipped"];

/** A CSV field, quoted when it needs to be. */
const cell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

/** Reads a chosen file as UTF-8, refusing one over the size limit or in another encoding (#22). */
async function readFile(file: File): Promise<{ text: string } | { error: "tooBig" | "notUtf8" }> {
  if (file.size > MAX_IMPORT_BYTES) return { error: "tooBig" };
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()) };
  } catch {
    return { error: "notUtf8" };
  }
}
const choices: Record<ImportPreview["uncertain"][number]["kind"], Decision[]> = {
  sameSurnameNoContact: ["join", "separate"],
  sharedPhoneDifferentSurnames: ["join", "skip"],
  possibleDuplicate: ["add", "skip"],
};

/** Normalized 10-digit phones back to (813) 555-0101 for reading. */
// Wrapped in a left-to-right isolate (LRI…PDI) so a phone keeps its order inside Arabic text.
const showContact = (v: string) =>
  "\u2066" +
  (/^\d{10}$/.test(v) ? `(${v.slice(0, 3)}) ${v.slice(3, 6)}-${v.slice(6)}` : v) +
  "\u2069";

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = Object.assign(document.createElement("a"), {
    href: url,
    download: name,
  });
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Bringing a school's students and families in from a spreadsheet (#22).
 * Choose a file, review what will happen, import. Children who share a guardian
 * email or phone become one family; anything uncertain waits for a person.
 */
export function ImportPage() {
  const { t } = useTranslation();
  const me = useMe();
  const preview = useImportPreview();
  // A second preview, with the decisions: what the import will create, update and skip.
  const plan = useImportPreview();
  const commit = useImportCommit();
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState<string>();
  const [mapping, setMapping] = useState<Mapping>({});
  // A file whose columns aren't all found by name waits here for the user to match them.
  const [toMap, setToMap] = useState<{
    text: string;
    name: string;
    headers: string[];
    guess: Mapping;
  }>();
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [readFailed, setReadFailed] = useState<"failed" | "tooBig" | "notUtf8">();

  const allowed =
    hasRole(me.person, "admin") &&
    me.person.permissions.some((x) => x === "principal" || x === "office");
  if (!allowed)
    return (
      <Page width="narrow">
        <PageHeader title={t("import.title")} />
        <p className="text-muted-foreground">{t("import.notAllowed")}</p>
      </Page>
    );

  const start = (text: string, name?: string, columns: Mapping = {}) => {
    setReadFailed(undefined);
    setToMap(undefined);
    setCsv(text);
    setFileName(name);
    setMapping(columns);
    setDecisions({});
    commit.reset();
    plan.reset();
    preview.mutate({ csv: text, mapping: columns });
  };
  const choose = (text: string, name: string) => {
    const headers = parseCsv(text.slice(0, 64 * 1024))[0] ?? [];
    const { mapping: guess, complete } = guessMapping("students", FIELDS, headers);
    if (complete) start(text, name, guess);
    else setToMap({ text, name, headers, guess });
  };
  const reset = () => {
    setToMap(undefined);
    setCsv("");
    preview.reset();
    plan.reset();
    commit.reset();
  };

  return (
    <Page width="narrow">
      <PageHeader title={t("import.title")} description={t("import.description")} />
      {commit.data ? (
        <Done report={commit.data} csv={csv} fileName={fileName} onAgain={reset} />
      ) : toMap ? (
        <ColumnMapping
          kind="students"
          fields={FIELDS}
          headers={toMap.headers}
          initial={toMap.guess}
          onDone={(columns) => start(toMap.text, toMap.name, columns)}
          onBack={reset}
        />
      ) : preview.data && csv ? (
        <Review
          data={preview.data}
          decisions={decisions}
          onDecide={(id, d) => {
            setDecisions((all) => ({ ...all, [id]: d }));
            plan.reset();
          }}
          onBack={reset}
          onCheck={() => plan.mutate({ csv, decisions, mapping })}
          checking={plan.isPending}
          checkFailed={plan.isError}
          changes={plan.data?.changes}
          onImport={() =>
            commit.mutate({ csv, decisions, mapping, ...(fileName ? { fileName } : {}) })
          }
          importing={commit.isPending}
          failed={commit.isError}
        />
      ) : (
        <PageSection title={t("import.chooseTitle")}>
          <p className="text-sm text-muted-foreground">{t("import.chooseHelp")}</p>
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed bg-card p-8 text-center focus-within:ring-3 focus-within:ring-ring/50">
            <FileUpIcon className="size-6 text-muted-foreground" aria-hidden />
            <span className="font-medium">{t("import.chooseFile")}</span>
            <span className="text-sm text-muted-foreground">{t("import.fileHint")}</span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                try {
                  const read = await readFile(file);
                  if ("error" in read) setReadFailed(read.error);
                  else choose(read.text, file.name);
                } catch {
                  setReadFailed("failed");
                }
              }}
            />
          </label>
          {preview.isPending && <output className="block">{t("import.reading")}</output>}
          {readFailed && (
            <ErrorText>
              {t(
                readFailed === "tooBig"
                  ? "import.tooBig"
                  : readFailed === "notUtf8"
                    ? "import.notUtf8"
                    : "import.readFailed",
              )}
            </ErrorText>
          )}
          {preview.isError && (
            <QueryError
              kind={errorKind(preview.error)}
              onRetry={() => preview.mutate({ csv, mapping })}
            />
          )}

          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => download("students-template.csv", COLUMNS + "\n")}
            >
              <DownloadIcon data-icon="inline-start" />
              {t("import.template")}
            </Button>
            <Button variant="ghost" onClick={() => start(SAMPLE)}>
              {t("import.trySample")}
            </Button>
          </div>
        </PageSection>
      )}
    </Page>
  );
}

function Review({
  data,
  decisions,
  onDecide,
  onBack,
  onCheck,
  checking,
  checkFailed,
  changes,
  onImport,
  importing,
  failed,
}: {
  data: ImportPreview;
  decisions: Record<string, Decision>;
  onDecide: (id: string, d: Decision) => void;
  onBack: () => void;
  onCheck: () => void;
  checking: boolean;
  checkFailed: boolean;
  changes: Change[] | undefined;
  onImport: () => void;
  importing: boolean;
  failed: boolean;
}) {
  const { t } = useTranslation();
  const { gradeName } = useFormat();
  const errors = data.problems.filter((p) => p.level === "error");
  const warnings = data.problems.filter((p) => p.level === "warning");
  const left = data.uncertain.filter((u) => !decisions[u.id]).length;
  const row = (line: number) => data.rows.find((r) => r.line === line);
  const who = (line: number) => {
    const r = row(line);
    return r ? `${r.student.givenName} ${r.student.familyName}` : "";
  };
  const fileError = errors.find((e) => e.line === 1);

  if (fileError)
    return (
      <Alert variant="destructive">
        <statusIcon.destructive aria-hidden />
        <AlertTitle>{t("import.cantRead")}</AlertTitle>
        <AlertDescription>
          {t(`import.problem.${fileError.code}`, { detail: fileError.detail })}
          <div className="mt-3">
            <Button variant="outline" onClick={onBack}>
              {t("import.chooseAnother")}
            </Button>
          </div>
        </AlertDescription>
      </Alert>
    );

  return (
    <div className="flex flex-col gap-8">
      <p className="text-lg">
        {t("import.summary", { count: data.rows.length })}{" "}
        {t("import.summaryFamilies", { count: data.families.length })}
      </p>

      {data.uncertain.length > 0 && (
        <PageSection title={t("import.decideTitle")} description={t("import.decideHelp")}>
          <ul className="flex flex-col gap-3">
            {data.uncertain.map((u) => (
              <li key={u.id} className="flex flex-col gap-3 rounded-xl border bg-card p-4">
                <p className="font-medium">
                  {t(`import.uncertain.${u.kind}`, {
                    detail:
                      u.kind === "possibleDuplicate" ? who(u.lines[0] ?? 0) : showContact(u.detail),
                  })}
                </p>
                <p className="text-sm text-muted-foreground">
                  {u.lines.map((l) => t("import.lineWho", { line: l, name: who(l) })).join(" · ")}
                </p>
                <ToggleGroup
                  aria-label={t("import.decision")}
                  value={[decisions[u.id]].filter((d) => d !== undefined)}
                  onValueChange={(v: string[]) => {
                    const choice = choices[u.kind].find((c) => c === v[0]);
                    if (choice) onDecide(u.id, choice);
                  }}
                  variant="outline"
                >
                  {choices[u.kind].map((c) => (
                    <ToggleGroupItem key={c} value={c}>
                      {t(`import.choice.${c}`)}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </li>
            ))}
          </ul>
        </PageSection>
      )}

      {errors.length > 0 && (
        <PageSection
          title={t("import.errorsTitle", { count: errors.length })}
          description={t("import.errorsHelp")}
        >
          <ProblemList problems={errors} />
        </PageSection>
      )}

      {warnings.length > 0 && (
        <PageSection
          title={t("import.warningsTitle", { count: warnings.length })}
          description={t("import.warningsHelp")}
        >
          <ProblemList problems={warnings} />
        </PageSection>
      )}

      <PageSection title={t("import.familiesTitle")}>
        <ul className="flex flex-col divide-y rounded-xl border bg-card">
          {data.families.map((f) => {
            const rows = f.rowLines.map(row).filter((r) => r !== undefined);
            const guardians = [
              ...new Set(
                rows.map((r) => `${r.guardian.givenName} ${r.guardian.familyName}`.trim()),
              ),
            ];
            return (
              <li key={f.key} className="flex flex-col gap-1 p-3">
                <span className="font-medium">
                  {rows
                    .map((r) => `${r.student.givenName} (${gradeName(r.student.gradeLevel)})`)
                    .join(", ")}
                </span>
                <span className="text-sm text-muted-foreground">
                  {guardians.filter(Boolean).join(", ") || t("import.noGuardian")}
                  {f.matchedBy.length > 0 &&
                    ` · ${t("import.matchedBy", { contact: f.matchedBy.map(showContact).join(", ") })}`}
                </span>
              </li>
            );
          })}
        </ul>
      </PageSection>

      {changes && <Plan changes={changes} />}

      <div className="sticky bottom-0 flex flex-col gap-3 border-t bg-background py-4">
        <p className="text-sm text-muted-foreground">{t("import.noMessages")}</p>
        {failed && <ErrorText>{t("import.failed")}</ErrorText>}
        {checkFailed && <ErrorText>{t("import.checkFailed")}</ErrorText>}
        <div className="flex flex-wrap items-center gap-3">
          {changes ? (
            <Button onClick={onImport} disabled={importing || data.rows.length === 0}>
              {importing
                ? t("import.importing")
                : t("import.importButton", { count: data.rows.length })}
            </Button>
          ) : (
            <Button onClick={onCheck} disabled={left > 0 || checking || data.rows.length === 0}>
              {checking ? t("import.checking") : t("import.check")}
            </Button>
          )}
          <Button variant="ghost" onClick={onBack}>
            {t("import.chooseAnother")}
          </Button>
          {left > 0 && <output className="text-sm">{t("import.left", { count: left })}</output>}
        </div>
      </div>
    </div>
  );
}

const RECORDS = ["student", "guardian", "family"] as const;
const ACTIONS = ["create", "update", "skip"] as const;

/** What the import will do: counts per record and action, then each list. Nothing is saved yet. */
function Plan({ changes }: { changes: Change[] }) {
  const { t } = useTranslation();
  const count = (record: Change["record"], action: Change["action"]) =>
    changes.filter((c) => c.record === record && c.action === action).length;
  return (
    <PageSection title={t("import.planTitle")} description={t("import.planHelp")}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>
              <span className="sr-only">{t("import.planRecord")}</span>
            </TableHead>
            {ACTIONS.map((a) => (
              <TableHead key={a} className="text-end">
                {t(`import.action.${a}`)}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {RECORDS.map((r) => (
            <TableRow key={r}>
              <TableHead scope="row">{t(`import.record.${r}`)}</TableHead>
              {ACTIONS.map((a) => (
                <TableCell key={a} className="text-end tabular-nums">
                  {count(r, a)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {ACTIONS.map((a) => {
        const list = changes.filter((c) => c.action === a);
        return (
          list.length > 0 && (
            <details key={a} className="rounded-xl border bg-card p-3">
              <summary className="cursor-pointer font-medium">
                {t(`import.action.${a}`)} ({list.length})
              </summary>
              <ul className="mt-2 flex flex-col gap-1 text-sm">
                {list.map((c) => (
                  <li key={`${c.record}-${c.line}-${c.name}`}>
                    {t("import.lineWho", { line: c.line, name: c.name })} ·{" "}
                    {t(`import.recordOne.${c.record}`)}
                    {c.reason && ` · ${t(`import.reason.${c.reason}`)}`}
                  </li>
                ))}
              </ul>
            </details>
          )
        );
      })}
    </PageSection>
  );
}

/** The skipped rows as they were in the file, with a column saying why, to fix and import again. */
function skippedCsv(csv: string, skipped: Skipped, why: (row: Skipped[number]) => string) {
  const [header = [], ...rows] = parseCsv(csv);
  const lines = skipped.map((s) => [...(rows[s.line - 2] ?? []), why(s)].map(cell).join(","));
  return [[...header, "problem"].map(cell).join(","), ...lines].join("\n") + "\n";
}

function ProblemList({ problems }: { problems: ImportPreview["problems"] }) {
  const { t } = useTranslation();
  return (
    <ul className="flex flex-col divide-y rounded-xl border bg-card">
      {problems.map((p, i) => (
        <li key={i} className="flex gap-3 p-3">
          <Badge variant={p.level === "error" ? "destructive" : "warning"} className="shrink-0">
            {t("import.line", { line: p.line })}
          </Badge>
          <span>{t(`import.problem.${p.code}`, { detail: p.detail })}</span>
        </li>
      ))}
    </ul>
  );
}

function Done({
  report,
  csv,
  fileName,
  onAgain,
}: {
  report: ImportReport;
  csv: string;
  fileName: string | undefined;
  onAgain: () => void;
}) {
  const { t } = useTranslation();
  const why = (s: ImportReport["rowsSkipped"][number]) =>
    t(`import.problem.${s.code}`, { detail: s.detail ?? "" });
  return (
    <div className="flex flex-col gap-4 rounded-xl border bg-card p-6" aria-live="polite">
      <h2 className="flex items-center gap-2 font-heading text-lg font-semibold">
        <statusIcon.success className="size-5 text-success" aria-hidden />
        {t("import.doneTitle")}
      </h2>
      <ul className="flex flex-col gap-1">
        <li>{t("import.doneStudents", { count: report.studentsAdded })}</li>
        {report.studentsUpdated > 0 && (
          <li>{t("import.doneUpdated", { count: report.studentsUpdated })}</li>
        )}
        <li>{t("import.doneGuardians", { count: report.guardiansAdded })}</li>
        <li>{t("import.doneFamilies", { count: report.familiesAdded })}</li>
        {report.rowsSkipped.length > 0 && (
          <li>
            {t("import.doneSkipped", {
              count: report.rowsSkipped.length,
              lines: report.rowsSkipped.map((r) => r.line).join(", "),
            })}
          </li>
        )}
      </ul>
      <p className="text-sm text-muted-foreground">{t("import.doneNext")}</p>
      <div className="flex flex-wrap gap-2">
        {report.rowsSkipped.length > 0 && (
          <Button
            variant="outline"
            onClick={() =>
              download(
                `skipped-${fileName ?? "rows.csv"}`,
                skippedCsv(csv, report.rowsSkipped, why),
              )
            }
          >
            <DownloadIcon data-icon="inline-start" />
            {t("import.downloadSkipped")}
          </Button>
        )}
        <Button variant="outline" onClick={onAgain}>
          {t("import.another")}
        </Button>
      </div>
    </div>
  );
}
