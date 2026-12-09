import { Link } from "@tanstack/react-router";
import { ChevronLeftIcon, ChevronRightIcon, CopyIcon, PlusIcon, RssIcon } from "lucide-react";
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { Class, LegacyCalendarEvent as CalendarEvent } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { Calendar } from "@school-os/ui/components/calendar";
import { Checkbox } from "@school-os/ui/components/checkbox";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogContent,
  DialogTitle,
} from "@school-os/ui/components/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@school-os/ui/components/empty";
import { Input } from "@school-os/ui/components/input";
import { Label } from "@school-os/ui/components/label";
import { Skeleton } from "@school-os/ui/components/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@school-os/ui/components/toggle-group";
import { useIsMobile } from "@school-os/ui/hooks/use-media-query";
import { tint } from "@school-os/ui/lib/tint";
import { cn } from "@school-os/ui/lib/utils";
import { addDays, days, sameDay, startOfDay, startOfWeek, step, viewRange } from "../dates.ts";
import type { View } from "../dates.ts";
import {
  useAddPersonalEvent,
  useCalendarEvents,
  useCalendarFeed,
  useMyClasses,
  useResetCalendarFeed,
} from "../hooks.ts";

const MAX_CHIPS = 3;
const KIND_LABEL: Record<CalendarEvent["kind"], string> = {
  assignment: "Assignment due",
  class: "Class event",
  school: "School event",
  personal: "Personal event",
};

const fmt = {
  month: new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }),
  range: new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }),
  weekday: new Intl.DateTimeFormat(undefined, { weekday: "short" }),
  day: new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }),
  time: new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }),
};

/** Which calendar (sidebar checkbox) an event belongs to. */
const calendarOf = (e: CalendarEvent) => e.classId ?? e.kind;

type Lookup = Map<string, Class>;

function colors(e: CalendarEvent, classes: Lookup) {
  const cls = e.classId ? classes.get(e.classId) : undefined;
  if (cls) return tint[cls.color];
  return e.kind === "personal"
    ? { border: "border-foreground", bg: "bg-foreground" }
    : { border: "border-muted-foreground", bg: "bg-muted-foreground" };
}
const stripe = (e: CalendarEvent, classes: Lookup) => colors(e, classes).border;

function timeLabel(e: CalendarEvent) {
  return e.allDay ? "All day" : fmt.time.format(new Date(e.startsAt));
}

export function CalendarPage() {
  const isMobile = useIsMobile();
  const [view, setView] = useState<View | null>(null);
  const shown: View = view ?? (isMobile ? "agenda" : "month");
  // Read once per visit, so "today" stays stable while the page is open.
  const [today] = useState(() => startOfDay(new Date()));
  const [cursor, setCursor] = useState(today);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<CalendarEvent | null>(null);
  const [openDay, setOpenDay] = useState<Date | null>(null);
  const [adding, setAdding] = useState(false);

  const { start, end } = viewRange(shown, cursor);
  const events = useCalendarEvents(start.toISOString(), end.toISOString());
  const classes = useMyClasses();
  const byId: Lookup = new Map(classes.data?.map((c) => [c.id, c]));
  const visible = (events.data ?? []).filter((e) => !hidden.has(calendarOf(e)));
  const onDay = (d: Date) => visible.filter((e) => sameDay(new Date(e.startsAt), d));

  const title =
    shown === "month" ? fmt.month.format(cursor) : fmt.range.formatRange(start, addDays(end, -1));

  const toggle = (key: string, on: boolean) =>
    setHidden((h) => {
      const next = new Set(h);
      if (on) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <section aria-labelledby="calendar-title" className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="sr-only">Calendar</h1>
          <Button variant="outline" onClick={() => setCursor(startOfDay(new Date()))}>
            Today
          </Button>
          <div className="flex">
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Previous ${shown === "agenda" ? "4 weeks" : shown}`}
              onClick={() => setCursor((c) => step(shown, c, -1))}
            >
              <ChevronLeftIcon aria-hidden="true" className="rtl:rotate-180" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Next ${shown === "agenda" ? "4 weeks" : shown}`}
              onClick={() => setCursor((c) => step(shown, c, 1))}
            >
              <ChevronRightIcon aria-hidden="true" className="rtl:rotate-180" />
            </Button>
          </div>
          <h2 id="calendar-title" aria-live="polite" className="me-auto text-xl font-semibold">
            {title}
          </h2>
          <ToggleGroup
            aria-label="View"
            variant="outline"
            value={[shown]}
            onValueChange={(v: unknown[]) => {
              const next = v[0];
              if (next === "month" || next === "week" || next === "agenda") setView(next);
            }}
          >
            <ToggleGroupItem value="month">Month</ToggleGroupItem>
            <ToggleGroupItem value="week">Week</ToggleGroupItem>
            <ToggleGroupItem value="agenda">Agenda</ToggleGroupItem>
          </ToggleGroup>
          <Button onClick={() => setAdding(true)}>
            <PlusIcon aria-hidden="true" />
            Add event
          </Button>
        </div>

        {events.isPending ? (
          <Skeleton aria-busy="true" aria-label="Loading calendar" className="h-[32rem]" />
        ) : events.isError ? (
          <p role="alert">The calendar could not load. Refresh the page to try again.</p>
        ) : shown === "month" ? (
          <MonthView
            today={today}
            cursor={cursor}
            start={start}
            end={end}
            onDay={onDay}
            classes={byId}
            onSelect={setSelected}
            onOpenDay={setOpenDay}
          />
        ) : shown === "week" ? (
          <WeekView
            today={today}
            start={start}
            end={end}
            onDay={onDay}
            classes={byId}
            onSelect={setSelected}
          />
        ) : (
          <AgendaView
            today={today}
            start={start}
            end={end}
            onDay={onDay}
            classes={byId}
            onSelect={setSelected}
          />
        )}
      </section>

      <aside aria-label="Calendars" className="flex flex-col gap-6">
        <Calendar
          mode="single"
          className="mx-auto max-lg:hidden"
          selected={cursor}
          onSelect={(d: Date | undefined) => d && setCursor(d)}
          month={cursor}
          onMonthChange={(m: Date) => setCursor(m)}
          required
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 border-b pb-2 text-base font-semibold">Calendars</legend>
          {[
            ...(classes.data ?? []).map((c) => ({
              key: c.id,
              label: c.name,
              swatch: tint[c.color].bg,
            })),
            { key: "school", label: "School events", swatch: "bg-muted-foreground" },
            { key: "personal", label: "Personal", swatch: "bg-foreground" },
          ].map(({ key, label, swatch }) => (
            <label key={key} className="flex items-center gap-2 text-sm">
              <Checkbox checked={!hidden.has(key)} onCheckedChange={(on) => toggle(key, on)} />
              <span aria-hidden="true" className={cn("size-3 shrink-0 rounded-full", swatch)} />
              {label}
            </label>
          ))}
        </fieldset>
        <FeedLink />
      </aside>

      <EventDialog event={selected} classes={byId} onClose={() => setSelected(null)} />
      <DayDialog
        day={openDay}
        events={openDay ? onDay(openDay) : []}
        classes={byId}
        onClose={() => setOpenDay(null)}
        onSelect={(e) => {
          setOpenDay(null);
          setSelected(e);
        }}
      />
      <AddEventDialog
        open={adding}
        defaultDay={cursor}
        onClose={(saved) => {
          setAdding(false);
          if (saved) setCursor(startOfDay(saved));
        }}
      />
    </div>
  );
}

type ViewProps = {
  today: Date;
  start: Date;
  end: Date;
  onDay: (d: Date) => CalendarEvent[];
  classes: Lookup;
  onSelect: (e: CalendarEvent) => void;
};

function Chip({
  event,
  classes,
  onSelect,
}: {
  event: CalendarEvent;
  classes: Lookup;
  onSelect: (e: CalendarEvent) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(event)}
      className={cn(
        "w-full truncate rounded-sm border-s-4 bg-muted px-1 py-0.5 text-start text-xs hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        stripe(event, classes),
      )}
    >
      {!event.allDay && (
        <span className="text-muted-foreground">{fmt.time.format(new Date(event.startsAt))} </span>
      )}
      {event.title}
    </button>
  );
}

function MonthView({
  today,
  cursor,
  start,
  end,
  onDay,
  classes,
  onSelect,
  onOpenDay,
}: ViewProps & { cursor: Date; onOpenDay: (d: Date) => void }) {
  const weekdays = days(startOfWeek(today), addDays(startOfWeek(today), 7));
  return (
    <div className="overflow-hidden rounded-xl border">
      <div aria-hidden="true" className="grid grid-cols-7 border-b bg-muted/50">
        {weekdays.map((d) => (
          <div
            key={d.getDay()}
            className="p-2 text-center text-xs font-medium text-muted-foreground"
          >
            {fmt.weekday.format(d)}
          </div>
        ))}
      </div>
      <ol className="grid grid-cols-7">
        {days(start, end).map((d) => {
          const list = onDay(d);
          const extra = list.length - MAX_CHIPS;
          const outside = d.getMonth() !== cursor.getMonth();
          const isToday = sameDay(d, today);
          return (
            <li
              key={d.toDateString()}
              className={cn(
                "flex min-h-20 min-w-0 flex-col gap-1 border-e border-b p-1 nth-[7n]:border-e-0 sm:min-h-28",
                outside && "bg-muted/40",
              )}
            >
              <button
                type="button"
                onClick={() => onOpenDay(d)}
                aria-label={`${fmt.day.format(d)}, ${list.length === 1 ? "1 event" : `${list.length} events`}`}
                aria-current={isToday ? "date" : undefined}
                className={cn(
                  "grid size-7 place-items-center self-end rounded-full text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:self-start",
                  outside && "text-muted-foreground",
                  isToday && "bg-primary font-semibold text-primary-foreground hover:bg-primary/90",
                )}
              >
                {d.getDate()}
              </button>
              {/* Phone: coloured marks only; tapping the day opens its list. */}
              <div aria-hidden="true" className="flex flex-wrap gap-0.5 sm:hidden">
                {list.map((e) => (
                  <span
                    key={e.id}
                    className={cn("h-1.5 w-3 rounded-full", colors(e, classes).bg)}
                  />
                ))}
              </div>
              <ul className="flex flex-col gap-0.5 max-sm:hidden">
                {list.slice(0, MAX_CHIPS).map((e) => (
                  <li key={e.id}>
                    <Chip event={e} classes={classes} onSelect={onSelect} />
                  </li>
                ))}
                {extra > 0 && (
                  <li>
                    <button
                      type="button"
                      onClick={() => onOpenDay(d)}
                      className="px-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:underline"
                    >
                      +{extra} more
                    </button>
                  </li>
                )}
              </ul>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function WeekView({ today, start, end, onDay, classes, onSelect }: ViewProps) {
  return (
    <ol className="grid gap-2 sm:grid-cols-7">
      {days(start, end).map((d) => (
        <li
          key={d.toDateString()}
          className="flex min-w-0 flex-col gap-1 rounded-xl border p-2 sm:min-h-64"
        >
          <h3
            className={cn(
              "text-sm font-medium",
              sameDay(d, today) ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {fmt.weekday.format(d)}{" "}
            <span
              aria-current={sameDay(d, today) ? "date" : undefined}
              className={cn(
                "inline-grid size-7 place-items-center rounded-full",
                sameDay(d, today) && "bg-primary text-primary-foreground",
              )}
            >
              {d.getDate()}
            </span>
          </h3>
          <ul className="flex flex-col gap-1">
            {onDay(d).map((e) => (
              <li key={e.id}>
                <Chip event={e} classes={classes} onSelect={onSelect} />
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

function AgendaView({ today, start, end, onDay, classes, onSelect }: ViewProps) {
  const groups = days(start, end)
    .map((d) => ({ d, list: onDay(d) }))
    .filter((g) => g.list.length > 0);
  if (groups.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>Nothing on these dates</EmptyTitle>
          <EmptyDescription>Try the next 4 weeks, or turn on more calendars.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <ol className="flex flex-col gap-6">
      {groups.map(({ d, list }) => (
        <li key={d.toDateString()} className="flex flex-col gap-2">
          <h3 className="border-b pb-1 text-sm font-semibold">
            {sameDay(d, today) ? `Today, ${fmt.day.format(d)}` : fmt.day.format(d)}
          </h3>
          <EventList events={list} classes={classes} onSelect={onSelect} />
        </li>
      ))}
    </ol>
  );
}

function EventList({
  events,
  classes,
  onSelect,
}: {
  events: CalendarEvent[];
  classes: Lookup;
  onSelect: (e: CalendarEvent) => void;
}) {
  return (
    <ul className="flex flex-col gap-2">
      {events.map((e) => {
        const cls = e.classId ? classes.get(e.classId) : undefined;
        return (
          <li key={e.id}>
            <button
              type="button"
              onClick={() => onSelect(e)}
              className={cn(
                "flex w-full flex-col items-start rounded-md border-s-4 px-3 py-1.5 text-start hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                stripe(e, classes),
              )}
            >
              <span className="text-sm font-medium">{e.title}</span>
              <span className="text-xs text-muted-foreground">
                {timeLabel(e)} · {cls ? cls.name : KIND_LABEL[e.kind]}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function EventDialog({
  event,
  classes,
  onClose,
}: {
  event: CalendarEvent | null;
  classes: Lookup;
  onClose: () => void;
}) {
  const cls = event?.classId ? classes.get(event.classId) : undefined;
  return (
    <Dialog open={event !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {event && (
          <>
            <DialogHeader>
              <DialogTitle>{event.title}</DialogTitle>
              <DialogDescription>{KIND_LABEL[event.kind]}</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-3">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">When</dt>
                <dd>
                  <time dateTime={event.startsAt}>
                    {fmt.day.format(new Date(event.startsAt))}, {timeLabel(event)}
                  </time>
                </dd>
                {cls && (
                  <>
                    <dt className="text-muted-foreground">Class</dt>
                    <dd>
                      <Link
                        to={
                          event.kind === "assignment"
                            ? "/classes/$classId/assignments"
                            : "/classes/$classId"
                        }
                        params={{ classId: cls.id }}
                        className={cn(
                          "font-medium underline-offset-4 hover:underline",
                          tint[cls.color].text,
                        )}
                      >
                        {cls.name}
                      </Link>
                    </dd>
                  </>
                )}
              </dl>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DayDialog({
  day,
  events,
  classes,
  onClose,
  onSelect,
}: {
  day: Date | null;
  events: CalendarEvent[];
  classes: Lookup;
  onClose: () => void;
  onSelect: (e: CalendarEvent) => void;
}) {
  return (
    <Dialog open={day !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{day ? fmt.day.format(day) : ""}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          {events.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing on this day.</p>
          ) : (
            <EventList events={events} classes={classes} onSelect={onSelect} />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");
const dateValue = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function AddEventDialog({
  open,
  defaultDay,
  onClose,
}: {
  open: boolean;
  defaultDay: Date;
  onClose: (saved?: Date) => void;
}) {
  const add = useAddPersonalEvent();

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const get = (key: string) => {
      const v = form.get(key);
      return typeof v === "string" ? v : "";
    };
    const date = get("date");
    const time = get("time");
    // Local wall-clock time; an empty time means all day.
    const startsAt = new Date(`${date}T${time || "00:00"}`);
    add.mutate(
      { title: get("title"), startsAt: startsAt.toISOString(), allDay: !time },
      { onSuccess: () => onClose(startsAt) },
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose();
        add.reset();
      }}
    >
      <DialogContent>
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>Add personal event</DialogTitle>
            <DialogDescription>Only you see personal events.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <Field label="Title" htmlFor="event-title">
              <Input id="event-title" name="title" required maxLength={200} autoComplete="off" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Date" htmlFor="event-date">
                <Input
                  id="event-date"
                  name="date"
                  type="date"
                  required
                  defaultValue={dateValue(defaultDay)}
                />
              </Field>
              <Field label="Time (optional)" htmlFor="event-time">
                <Input id="event-time" name="time" type="time" />
              </Field>
            </div>
            {add.isError && (
              <p role="alert" className="text-sm text-destructive">
                The event could not be saved. Check the title and date, then try again.
              </p>
            )}
          </div>
          <DialogFooter>
            <DialogClose render={<Button variant="ghost" type="button" />}>Cancel</DialogClose>
            <Button type="submit" disabled={add.isPending}>
              {add.isPending ? "Saving…" : "Save event"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}

/** Placeholder for the private iCal feed (#36): the link and reset work against fake data; no feed is served yet. */
function FeedLink() {
  const feed = useCalendarFeed();
  const reset = useResetCalendarFeed();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="flex flex-col gap-2">
      <h2 className="border-b pb-2 text-base font-semibold">Calendar feed</h2>
      <p className="text-sm text-muted-foreground">
        See these dates in Google, Outlook or Apple Calendar.
      </p>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          setConfirming(false);
          setCopied(false);
        }}
      >
        <Button variant="outline" className="self-start" onClick={() => setOpen(true)}>
          <RssIcon aria-hidden="true" />
          Get feed link
        </Button>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Your calendar feed</DialogTitle>
            <DialogDescription>
              Paste this link into your calendar app ("Add calendar from URL"). In Google Calendar
              this works only on a computer, and updates can take hours.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            {feed.isPending ? (
              <Skeleton className="h-9" />
            ) : feed.isError ? (
              <p role="alert" className="text-sm">
                The feed link could not load. Try again later.
              </p>
            ) : (
              <div className="flex gap-2">
                <Input
                  readOnly
                  aria-label="Feed link"
                  value={feed.data.url}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <Button variant="outline" onClick={() => void copy(feed.data.url)}>
                  <CopyIcon aria-hidden="true" />
                  {copied ? "Copied" : "Copy"}
                </Button>
              </div>
            )}
            <output className="sr-only">{copied ? "Link copied" : ""}</output>
            <p className="text-sm">
              <strong>Keep this link private.</strong> Anyone with it can see your calendar. If it
              gets out, reset it.
            </p>
            <p className="text-xs text-muted-foreground">
              Preview only: no feed is served at this link yet.
            </p>
          </div>
          <DialogFooter>
            {confirming ? (
              <>
                <p className="text-sm sm:me-auto">The old link will stop working.</p>
                <Button variant="ghost" onClick={() => setConfirming(false)}>
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  disabled={reset.isPending}
                  onClick={() =>
                    reset.mutate(undefined, {
                      onSuccess: () => {
                        setConfirming(false);
                        setCopied(false);
                      },
                    })
                  }
                >
                  Reset link
                </Button>
              </>
            ) : (
              <Button variant="ghost" onClick={() => setConfirming(true)}>
                Reset link
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
