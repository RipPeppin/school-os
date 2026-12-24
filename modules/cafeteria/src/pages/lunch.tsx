import { useSourceTarget } from "@school-os/ui/lib/source-target";
import { Link } from "@tanstack/react-router";
import {
  errorKind,
  holds,
  type LunchEater,
  type LunchOrder,
  type LunchWeek,
} from "@school-os/contract";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@school-os/ui/components/empty";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { Skeleton } from "@school-os/ui/components/skeleton";
import { longDate } from "@school-os/ui/lib/format";
import { useLunch, useMe, useOrderLunch } from "../hooks.ts";
import { byDay, useLunchFormat } from "../format.ts";

/**
 * Lunch orders (issue 487): families pick a meal for each child and day, staff for themselves,
 * until the week's deadline. Each choice saves at once.
 */
export function LunchPage() {
  const { t } = useTranslation();
  const me = useMe();
  const lunch = useLunch();
  const manages = holds(me.person, "manageLunch");

  return (
    <Page width="narrow">
      <PageHeader
        title={t("lunch.title")}
        description={t("lunch.description")}
        actions={
          manages && (
            <Button variant="outline" render={<Link to="/lunch/manage" />}>
              {t("lunch.manageLink")}
            </Button>
          )
        }
      />
      {lunch.isPending ? (
        <Skeleton className="h-40" />
      ) : lunch.isError ? (
        <QueryError kind={errorKind(lunch.error)} onRetry={lunch.refetch} />
      ) : !lunch.data.orderFor.length ? (
        <p className="text-muted-foreground">{t("lunch.notForYou")}</p>
      ) : !lunch.data.weeks.some((w) => w.options.length) ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{t("lunch.noMenu")}</EmptyTitle>
            <EmptyDescription>{t("lunch.noMenuHint")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        lunch.data.weeks
          .filter((w) => w.options.length)
          .map((week) => (
            <WeekSection
              key={week.startsOn}
              week={week}
              orderFor={lunch.data.orderFor}
              orders={lunch.data.orders}
              today={me.today}
            />
          ))
      )}
    </Page>
  );
}

function WeekSection({
  week,
  orderFor,
  orders,
  today,
}: {
  week: LunchWeek;
  orderFor: LunchEater[];
  orders: LunchOrder[];
  today: string;
}) {
  const { t } = useTranslation();
  const fmt = useLunchFormat();
  const order = useOrderLunch();
  const target = useSourceTarget();
  const days = [...byDay(week.options)].filter(([date]) => date >= today);
  const status = week.open
    ? week.reopenUntil && week.deadline < week.reopenUntil
      ? t("lunch.reopened", { time: fmt.when(week.reopenUntil) })
      : t("lunch.orderBy", { time: fmt.when(week.deadline) })
    : t("lunch.closed");

  return (
    <PageSection title={t("lunch.weekOf", { day: longDate(week.startsOn) })} description={status}>
      {order.isError && (
        <ErrorText>
          {t(errorKind(order.error) === "conflict" ? "lunch.closedNow" : "lunch.failed")}
        </ErrorText>
      )}
      <div className="flex flex-col gap-6">
        {orderFor.map((eater) => {
          const mine = orders.filter((o) => o.personId === eater.personId);
          const until = eater.lastDay;
          const theirs = until ? days.filter(([date]) => date <= until) : days;
          const total = mine.reduce(
            (sum, o) => sum + (week.options.find((x) => x.id === o.optionId)?.priceCents ?? 0),
            0,
          );
          return (
            <div key={eater.personId} className="rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-medium">
                  <bdi>{eater.name}</bdi>
                </h3>
                <p className="text-sm text-muted-foreground tabular-nums">
                  {until && !theirs.length
                    ? t("lunch.lastDay", { day: longDate(until) })
                    : t("lunch.weekTotal", { total: fmt.price(total) })}
                </p>
              </div>
              <div className="mt-3 flex flex-col gap-4">
                {theirs.map(([date, options]) => {
                  const chosen = mine.find((o) => o.date === date)?.optionId ?? "";
                  const name = `lunch-${eater.personId}-${date}`;
                  const choices = [
                    ...options.map((x) => ({
                      id: x.id,
                      label: `${x.name} · ${fmt.price(x.priceCents)}`,
                    })),
                    { id: "", label: t("lunch.noLunch") },
                  ];
                  return (
                    <fieldset key={date} disabled={!week.open || order.isPending}>
                      <legend
                        // The first who still eats that day, so a search result has where to land.
                        {...(eater === orderFor.find((e) => !e.lastDay || date <= e.lastDay) &&
                          target("meal-" + date))}
                        className="text-sm font-medium"
                      >
                        {longDate(date)}
                      </legend>
                      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
                        {choices.map((c) => (
                          <label key={c.id} className="flex min-h-11 items-center gap-2 sm:min-h-0">
                            <input
                              type="radio"
                              name={name}
                              className="size-4 accent-primary"
                              checked={chosen === c.id}
                              onChange={() =>
                                order.mutate({
                                  personId: eater.personId,
                                  date,
                                  optionId: c.id || null,
                                })
                              }
                            />
                            {c.label}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </PageSection>
  );
}
