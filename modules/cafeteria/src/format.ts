import type { LunchOption } from "@school-os/contract";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

/** Days, times and prices in the active language, with Western digits like the calendar. */
export function useLunchFormat() {
  const { i18n } = useTranslation();
  const lang = i18n.language;
  return useMemo(() => {
    const locale = lang === "ar" ? "ar-u-nu-latn" : "en-US";
    const day = new Intl.DateTimeFormat(locale, {
      weekday: "long",
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    });
    const when = new Intl.DateTimeFormat(locale, {
      weekday: "long",
      month: "long",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: "UTC",
    });
    // shortcut: dollars, like emergency alert costs; make the currency a school setting when a school outside the US joins.
    const price = new Intl.NumberFormat(locale, { style: "currency", currency: "USD" });
    return {
      /** "2026-12-14" as "Monday, December 14". */
      day: (date: string) => day.format(new Date(`${date}T00:00:00Z`)),
      /** School wall time "2026-12-11T12:00" as "Friday, December 11, 12:00 PM". */
      when: (wallTime: string) => when.format(new Date(`${wallTime.slice(0, 16)}:00Z`)),
      price: (cents: number) => price.format(cents / 100),
    };
  }, [lang]);
}

/** Options grouped by day, in date order. */
export function byDay(options: LunchOption[]) {
  const days = new Map<string, LunchOption[]>();
  for (const o of options.toSorted((a, b) => a.date.localeCompare(b.date)))
    days.set(o.date, [...(days.get(o.date) ?? []), o]);
  return days;
}
