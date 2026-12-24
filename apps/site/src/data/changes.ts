import { Gauge, SlidersHorizontal, Sparkles, Wrench } from "lucide-react";
import { getUpdates } from "../../../../scripts/updates/feed.ts";
export type { Highlight } from "../../../../scripts/updates/feed.ts";

const day = 86_400_000;
const offset = (date: string, days: number) =>
  new Date(Date.parse(date) + days * day).toISOString().slice(0, 10);

function mondayOf(date: string) {
  return offset(date, -((new Date(date).getUTCDay() + 6) % 7));
}

export function changeHistory({ activity, highlights } = getUpdates()) {
  const changes = new Map(activity.map(({ date, prs }) => [date, prs.length]));
  const notes = Map.groupBy(highlights, (note) => note.date);
  const dates = [...new Set([...changes.keys(), ...notes.keys()])].sort().reverse();
  const latest = dates[0];
  // End the chart at the latest recorded day, even in an offline or shallow build.
  const week = latest
    ? Array.from({ length: 7 }, (_, i) => {
        const date = offset(latest, i - 6);
        return { date, changes: changes.get(date) ?? 0, highlights: notes.get(date)?.length ?? 0 };
      })
    : [];

  return {
    week,
    weeks: Map.groupBy(dates, mondayOf),
    notes,
  };
}

export const categories = {
  new: { label: "New", Icon: Sparkles },
  improved: { label: "Improved", Icon: SlidersHorizontal },
  faster: { label: "Faster", Icon: Gauge },
  fixed: { label: "Fixed", Icon: Wrench },
};

export function dateLabel(
  date: string,
  options: Intl.DateTimeFormatOptions = { dateStyle: "medium" },
) {
  return new Date(date).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
}
