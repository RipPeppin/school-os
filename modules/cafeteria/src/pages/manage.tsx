import { Link } from "@tanstack/react-router";
import {
  errorKind,
  holds,
  type LunchOrderer,
  type LunchListRow,
  type LunchOption,
  type LunchWeek,
} from "@school-os/contract";
import { Fragment, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { getI18n, useTranslation } from "react-i18next";
import { statusIcon } from "@school-os/ui/lib/icons";
import { Button } from "@school-os/ui/components/button";
import { Checkbox } from "@school-os/ui/components/checkbox";
import { ErrorText } from "@school-os/ui/components/error-text";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";
import { PrintButton, PrintDocument, PrintPlaceholder } from "@school-os/ui/components/print";
import { QueryError } from "@school-os/ui/components/query-error";
import { Reopenable, SaveProblem, useVersionedSave } from "@school-os/ui/components/save-problem";
import { Skeleton } from "@school-os/ui/components/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@school-os/ui/components/table";
import { downloadCsv } from "@school-os/ui/lib/csv";
import { toCsv } from "@school-os/contract";
import { addDays, gradeName, longDate } from "@school-os/ui/lib/format";
import {
  useLoadLunchWeek,
  useLunch,
  useLunchList,
  useLunchLists,
  useLunchSettings,
  useMe,
  usePrintSettings,
  useRefreshForPrint,
  useSaveLunchSettings,
  useSaveLunchWeek,
} from "../hooks.ts";

/**
 * The office's lunch screen (issue 487): who may order, each week's menu and deadline, reopening
 * for late orders, and the totals and hand-out list to send to the caterer.
 */
export function LunchManagePage() {
  const { t } = useTranslation();
  const me = useMe();
  const lunch = useLunch();
  const print = usePrintSettings();
  const refreshForPrint = useRefreshForPrint();
  // No weeks until the menus load; the printout says it's still loading meanwhile.
  // Only for someone who may see them: anyone else would just be refused.
  const lists = useLunchLists(
    lunch.isSuccess && holds(me.person, "manageLunch") ? lunch.data.weeks : NO_WEEKS,
  );
  // The menus too: a refetch could add or drop a week.
  const ready = lists.kind === "ready" && lunch.fetchStatus === "idle";
  if (!holds(me.person, "manageLunch"))
    return (
      <Page width="narrow">
        <PageHeader title={t("lunch.manage.title")} />
        <p className="text-muted-foreground">{t("lunch.manage.notForYou")}</p>
      </Page>
    );
  return (
    <Page>
      <PageHeader
        title={t("lunch.manage.title")}
        description={t("lunch.manage.description")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {lunch.isSuccess && (
              <PrintButton disabled={!ready || print === "loading"} refresh={refreshForPrint} />
            )}
            <Button variant="outline" render={<Link to="/lunch" />}>
              {t("lunch.manage.orderLink")}
            </Button>
          </div>
        }
      />
      <Orderers />
      {!lunch.data ? (
        lunch.isError ? (
          <QueryError kind={errorKind(lunch.error)} onRetry={lunch.refetch} />
        ) : (
          <Skeleton className="h-40" />
        )
      ) : (
        <>
          {lunch.data.weeks.map((week) => (
            <PageSection
              key={week.startsOn}
              title={t("lunch.weekOf", { day: longDate(week.startsOn) })}
            >
              <Reopenable current={week}>
                {(opened, reopen) => <WeekEditor week={opened} reopen={reopen} />}
              </Reopenable>
              <WeekOrders week={week} />
            </PageSection>
          ))}
          <PageSection title={t("lunch.manage.newWeek")}>
            <Reopenable key={lunch.data.weeks.length} current={newWeek(me.today, lunch.data.weeks)}>
              {(opened, reopen) => <WeekEditor week={opened} reopen={reopen} isNew />}
            </Reopenable>
          </PageSection>
        </>
      )}
      {!lunch.isSuccess && <PrintPlaceholder />}
      {lunch.isSuccess && (
        <PrintDocument
          schoolName={me.school.name}
          title={t("lunch.manage.printTitle")}
          settings={print}
          personalData
        >
          {lists.kind !== "ready" || !ready ? (
            // Ctrl+P before every list has loaded, or after one failed: say so, never print part of it.
            <p>
              {t(
                lists.kind === "failed" ? "lunch.manage.printFailed" : "lunch.manage.printLoading",
              )}
            </p>
          ) : lists.lists.every((l) => l.length === 0) ? (
            <p>{t("lunch.manage.noOrders")}</p>
          ) : (
            lunch.data.weeks.map((week, i) => (
              <PrintWeek key={week.startsOn} rows={lists.lists[i] ?? []} />
            ))
          )}
        </PrintDocument>
      )}
    </Page>
  );
}

/** The Monday after the last week shown (or after today), closing the Friday before at noon. */
function newWeek(today: string, weeks: LunchWeek[]): LunchWeek {
  const after = weeks.at(-1) ? addDays(weeks.at(-1)?.startsOn ?? today, 7) : addDays(today, 1);
  const weekday = new Date(`${after}T00:00:00Z`).getUTCDay();
  const startsOn = addDays(after, (8 - weekday) % 7);
  return { startsOn, deadline: `${addDays(startsOn, -3)}T12:00`, options: [], open: true };
}

const ORDERERS: LunchOrderer[] = ["families", "staff"];

function Orderers() {
  const { t } = useTranslation();
  const settings = useLunchSettings();
  const save = useSaveLunchSettings();
  const ids = useId();
  if (settings.isPending) return <Skeleton className="h-20" />;
  if (settings.isError)
    return <QueryError kind={errorKind(settings.error)} onRetry={settings.refetch} />;
  const on = settings.data.orderers;
  return (
    <PageSection title={t("lunch.manage.whoTitle")} description={t("lunch.manage.whoHelp")}>
      <FieldSet>
        <FieldLegend className="sr-only">{t("lunch.manage.whoTitle")}</FieldLegend>
        <FieldGroup className="gap-3">
          {ORDERERS.map((o) => (
            <Field key={o} orientation="horizontal">
              <Checkbox
                id={`${ids}-${o}`}
                checked={on.includes(o)}
                disabled={save.isPending}
                onCheckedChange={(checked) =>
                  save.mutate({ orderers: checked ? [...on, o] : on.filter((x) => x !== o) })
                }
              />
              <FieldLabel htmlFor={`${ids}-${o}`}>{t(`lunch.manage.who.${o}`)}</FieldLabel>
            </Field>
          ))}
        </FieldGroup>
      </FieldSet>
      {save.isError && <ErrorText>{t("lunch.failed")}</ErrorText>}
    </PageSection>
  );
}

type Row = { key: string; id?: string; date: string; name: string; caterer: string; price: string };

const toRows = (week: LunchWeek): Row[] =>
  week.options.map((o) => ({
    key: o.id,
    id: o.id,
    date: o.date,
    name: o.name,
    caterer: o.caterer,
    price: (o.priceCents / 100).toFixed(2),
  }));

function WeekEditor({
  week,
  reopen,
  isNew = false,
}: {
  week: LunchWeek;
  reopen: (theirs: LunchWeek) => void;
  isNew?: boolean;
}) {
  const { t } = useTranslation();
  const save = useSaveLunchWeek();
  const loadWeek = useLoadLunchWeek();
  const element = useRef<HTMLFormElement>(null);
  const ids = useId();
  const [startsOn, setStartsOn] = useState(week.startsOn);
  const [rows, setRows] = useState(() => toRows(week));
  // A version is of the week on one date: a new week's date may be moved to another.
  const [read, setRead] = useState({ startsOn: week.startsOn, version: week.version ?? "" });
  // A week not there yet has none.
  const readFor = read.startsOn === startsOn ? read.version : "";
  const [added, setAdded] = useState(0);
  const lastDay = addDays(startsOn, 6);
  const caterers = [...new Set(rows.map((r) => r.caterer).filter(Boolean))];
  const change = (key: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const versioned = useVersionedSave({
    opened: readFor,
    kept: [readFor, (now) => setRead({ startsOn, version: now })],
    error: save.error,
    saving: save.isPending,
    load: () => loadWeek(startsOn),
    reopen,
    send: (version) => {
      // "Save mine" gets here without the form's own check.
      if (!element.current?.reportValidity()) return;
      const form = new FormData(element.current);
      const get = (key: string) => {
        const v = form.get(key);
        return typeof v === "string" ? v : "";
      };
      const reopenUntil = get("reopenUntil");
      save.mutate(
        {
          startsOn,
          version,
          deadline: get("deadline").slice(0, 16),
          ...(reopenUntil && { reopenUntil: reopenUntil.slice(0, 16) }),
          options: rows.map((r) => ({
            ...(r.id && { id: r.id }),
            date: r.date,
            name: r.name,
            caterer: r.caterer,
            priceCents: Math.round(Number(r.price) * 100),
          })),
        },
        {
          onSuccess: (saved) => {
            versioned.saved(saved.version);
            if (!isNew) setRows(toRows(saved));
          },
        },
      );
    },
  });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    versioned.save();
  }

  const kind = errorKind(save.error);
  return (
    <form ref={element} onSubmit={submit} className="rounded-xl border bg-card p-4">
      <FieldGroup>
        {/* Still while the other version loads: what is typed now would be lost. */}
        <div inert={versioned.loading} className="contents">
          <div className="grid gap-3 sm:grid-cols-3">
            {isNew && (
              <Field>
                <FieldLabel htmlFor={`${ids}-starts`}>{t("lunch.manage.startsOn")}</FieldLabel>
                <Input
                  id={`${ids}-starts`}
                  type="date"
                  required
                  value={startsOn}
                  onChange={(e) => {
                    setStartsOn(e.target.value);
                    // A refusal was about the other date.
                    save.reset();
                  }}
                />
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor={`${ids}-deadline`}>{t("lunch.manage.deadline")}</FieldLabel>
              <Input
                id={`${ids}-deadline`}
                name="deadline"
                type="datetime-local"
                required
                defaultValue={week.deadline}
              />
            </Field>
            {!isNew && (
              <Field>
                <FieldLabel htmlFor={`${ids}-reopen`}>{t("lunch.manage.reopenUntil")}</FieldLabel>
                <Input
                  id={`${ids}-reopen`}
                  name="reopenUntil"
                  type="datetime-local"
                  defaultValue={week.reopenUntil ?? ""}
                  aria-describedby={`${ids}-reopen-help`}
                />
                <p id={`${ids}-reopen-help`} className="text-sm text-muted-foreground">
                  {t("lunch.manage.reopenHelp")}
                </p>
              </Field>
            )}
          </div>
          <datalist id={`${ids}-caterers`}>
            {caterers.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </datalist>
          {rows.length > 0 && (
            <ul className="flex flex-col gap-3">
              {rows.map((r, i) => (
                <li
                  key={r.key}
                  className="grid items-end gap-2 lg:grid-cols-[10rem_1fr_1fr_7rem_auto]"
                >
                  <Field>
                    <FieldLabel htmlFor={`${ids}-${r.key}-date`}>
                      {t("lunch.manage.day")}
                    </FieldLabel>
                    <Input
                      id={`${ids}-${r.key}-date`}
                      type="date"
                      required
                      min={startsOn}
                      max={lastDay}
                      value={r.date}
                      onChange={(e) => change(r.key, { date: e.target.value })}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={`${ids}-${r.key}-name`}>
                      {t("lunch.manage.meal")}
                    </FieldLabel>
                    <Input
                      id={`${ids}-${r.key}-name`}
                      required
                      maxLength={80}
                      value={r.name}
                      onChange={(e) => change(r.key, { name: e.target.value })}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={`${ids}-${r.key}-caterer`}>
                      {t("lunch.manage.caterer")}
                    </FieldLabel>
                    <Input
                      id={`${ids}-${r.key}-caterer`}
                      list={`${ids}-caterers`}
                      maxLength={80}
                      value={r.caterer}
                      onChange={(e) => change(r.key, { caterer: e.target.value })}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={`${ids}-${r.key}-price`}>
                      {t("lunch.manage.price")}
                    </FieldLabel>
                    <Input
                      id={`${ids}-${r.key}-price`}
                      type="number"
                      inputMode="decimal"
                      required
                      min={0}
                      max={1000}
                      step={0.01}
                      value={r.price}
                      onChange={(e) => change(r.key, { price: e.target.value })}
                    />
                  </Field>
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label={t("lunch.manage.removeOption", { meal: r.name || i + 1 })}
                    onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                  >
                    {t("lunch.manage.remove")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <SaveProblem
          of={versioned}
          refused={t(
            kind === "conflict"
              ? "lunch.manage.conflict"
              : kind === "badRequest"
                ? "lunch.manage.badDay"
                : "lunch.failed",
          )}
          note={!isNew && t("lunch.manage.mineNote")}
        />
        {save.isSuccess && !isNew && (
          <output className="text-sm text-muted-foreground">
            <statusIcon.done className="me-1 inline size-4 text-muted-foreground" aria-hidden />
            {t("lunch.manage.saved")}
          </output>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              const last = rows.at(-1);
              setRows((rs) => [
                ...rs,
                {
                  key: `new-${added}`,
                  date: last?.date ?? startsOn,
                  name: "",
                  caterer: last?.caterer ?? "",
                  price: last?.price ?? "",
                },
              ]);
              setAdded((n) => n + 1);
            }}
          >
            {t("lunch.manage.addOption")}
          </Button>
          <Button type="submit" disabled={save.isPending || versioned.blocked}>
            {t(isNew ? "lunch.manage.addWeek" : "lunch.manage.save")}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}

/** Totals per day and meal for the caterer, and who gets what for handing lunches out. */
function WeekOrders({ week }: { week: LunchWeek }) {
  const { t } = useTranslation();
  const list = useLunchList(week);
  if (list.isPending) return <Skeleton className="mt-4 h-24" />;
  if (list.isError) return <QueryError kind={errorKind(list.error)} onRetry={list.refetch} />;
  const group = (gradeLevel: number | undefined) =>
    gradeLevel === undefined ? t("lunch.manage.staff") : gradeName(gradeLevel);
  const rows = inHandOutOrder(list.data);
  const label = mealLabel(rows);

  function exportCsv() {
    const header = [
      t("lunch.manage.day"),
      t("lunch.manage.group"),
      t("lunch.manage.name"),
      t("lunch.manage.meal"),
      t("lunch.manage.caterer"),
    ];
    const body = rows.map((r) => [r.date, group(r.gradeLevel), r.name, r.meal, r.caterer]);
    downloadCsv(`lunch-${week.startsOn}.csv`, toCsv([header, ...body]));
  }

  return (
    <div className="mt-4 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">{t("lunch.manage.totals")}</h3>
        <Button variant="outline" disabled={!rows.length} onClick={exportCsv}>
          {t("lunch.manage.export")}
        </Button>
      </div>
      {!rows.length ? (
        <p className="text-muted-foreground">{t("lunch.manage.noOrders")}</p>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("lunch.manage.day")}</TableHead>
                <TableHead>{t("lunch.manage.meal")}</TableHead>
                <TableHead>{t("lunch.manage.caterer")}</TableHead>
                <TableHead className="text-end">{t("lunch.manage.count")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {mealTotals(rows, week.options).map((m) => (
                <TableRow key={m.optionId}>
                  <TableCell>{longDate(m.date)}</TableCell>
                  <TableCell>{m.meal}</TableCell>
                  <TableCell>{m.caterer}</TableCell>
                  <TableCell className="text-end tabular-nums">{m.count}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <h3 className="font-medium">{t("lunch.manage.handOut")}</h3>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("lunch.manage.day")}</TableHead>
                <TableHead>{t("lunch.manage.group")}</TableHead>
                <TableHead>{t("lunch.manage.name")}</TableHead>
                <TableHead>{t("lunch.manage.meal")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={`${r.personId}-${r.date}`}>
                  <TableCell>{longDate(r.date)}</TableCell>
                  <TableCell>{group(r.gradeLevel)}</TableCell>
                  <TableCell>
                    <bdi>{rowName(r)}</bdi>
                  </TableCell>
                  <TableCell>{label(r)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </div>
  );
}

const NO_WEEKS: LunchWeek[] = [];

/** The name to show: the Arabic spelling in Arabic when the school has one (ADR 0011). */
const rowName = (r: LunchListRow) => (getI18n().language === "ar" && r.arabicName) || r.name;

/** By day, then grade with staff last, then name. */
const inHandOutOrder = (rows: LunchListRow[]) =>
  rows.toSorted(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.gradeLevel ?? 99) - (b.gradeLevel ?? 99) ||
      a.name.localeCompare(b.name),
  );

/**
 * Orders per meal by day, for the screen and the paper alike. Each meal's name and caterer come
 * from the orders, which the server sends as saved now, never from this page's menu copy, which
 * may be older than a renamed meal (issue 672). The screen passes the menu too, so meals nobody
 * ordered show 0; paper leaves them out.
 */
function mealTotals(rows: LunchListRow[], menu: LunchOption[] = []) {
  const meals = new Map<
    string,
    { optionId: string; date: string; meal: string; caterer: string; count: number }
  >();
  for (const o of menu)
    meals.set(o.id, { optionId: o.id, date: o.date, meal: o.name, caterer: o.caterer, count: 0 });
  for (const r of rows)
    meals.set(r.optionId, {
      optionId: r.optionId,
      date: r.date,
      meal: r.meal,
      caterer: r.caterer,
      count: (meals.get(r.optionId)?.count ?? 0) + 1,
    });
  return [...meals.values()].toSorted(
    (a, b) => a.date.localeCompare(b.date) || a.meal.localeCompare(b.meal),
  );
}

/** A meal's name, with its caterer when two caterers offer a meal of that name the same day. */
const mealLabel = (rows: LunchListRow[]) => {
  const caterers = new Map<string, Set<string>>();
  for (const r of rows) {
    const key = `${r.date} ${r.meal}`;
    caterers.set(key, (caterers.get(key) ?? new Set()).add(r.caterer));
  }
  return (r: LunchListRow) =>
    (caterers.get(`${r.date} ${r.meal}`)?.size ?? 0) > 1 ? `${r.meal} (${r.caterer})` : r.meal;
};

/** A week on paper: each day with orders on its own page, totals per meal, then who gets what. */
function PrintWeek({ rows: unsorted }: { rows: LunchListRow[] }) {
  const { t } = useTranslation();
  const rows = inHandOutOrder(unsorted);
  // Days and meals come from the orders themselves, never this page's menu copy, which may be
  // older than a late order or a renamed meal (issue 672).
  const dates = [...new Set(rows.map((r) => r.date))].toSorted();
  const totals = mealTotals(rows);
  const label = mealLabel(rows);
  return dates.map((date) => {
    const day = rows.filter((r) => r.date === date);
    const options = totals.filter((m) => m.date === date);
    return (
      <section key={date} className="typeset break-before-page first-of-type:break-before-auto">
        <h2>{longDate(date)}</h2>
        <table>
          <thead>
            {/* Repeats at the top of each page, so the caterer's later sheets still say the day. */}
            <tr className="hidden print:table-row" aria-hidden>
              <th colSpan={3} className="text-start">
                {longDate(date)}
              </th>
            </tr>
            <tr>
              <th>{t("lunch.manage.meal")}</th>
              <th>{t("lunch.manage.caterer")}</th>
              <th className="text-end">{t("lunch.manage.count")}</th>
            </tr>
          </thead>
          <tbody>
            {options.map((o) => (
              <tr key={o.optionId}>
                <td dir="auto">{o.meal}</td>
                <td dir="auto">{o.caterer}</td>
                <td className="text-end tabular-nums">{o.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {[...new Set(day.map((r) => r.gradeLevel))].map((grade) => (
          <Fragment key={grade ?? "staff"}>
            <h3>{grade === undefined ? t("lunch.manage.staff") : gradeName(grade)}</h3>
            <table>
              <thead>
                {/* Repeats at the top of each page, so a loose sheet still says whose list it is. */}
                <tr className="hidden print:table-row" aria-hidden>
                  <th colSpan={2} className="text-start">
                    {longDate(date)} ·{" "}
                    {grade === undefined ? t("lunch.manage.staff") : gradeName(grade)}
                  </th>
                </tr>
                <tr>
                  <th>{t("lunch.manage.name")}</th>
                  <th>{t("lunch.manage.meal")}</th>
                </tr>
              </thead>
              <tbody>
                {day
                  .filter((r) => r.gradeLevel === grade)
                  .map((r) => (
                    <tr key={r.personId}>
                      <td>
                        <bdi>{rowName(r)}</bdi>
                      </td>
                      <td dir="auto">{label(r)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </Fragment>
        ))}
      </section>
    );
  });
}
