import { ErrorData, type StandardTagChange, type TaggedStandard } from "@school-os/contract";
import { useState } from "react";

export type TickRow = Pick<TaggedStandard, "id" | "code" | "text" | "retired" | "notice">;

/**
 * What a teacher has ticked in an open editor. It compares with what was saved when the editor opened,
 * not with the newest data, so another person's later change is neither undone nor sent again.
 */
export function useTickedStandards(saved: readonly TaggedStandard[]) {
  const [start] = useState(() => saved.map((s) => s.id));
  // An unticked standard keeps its row, so a slip is one press to undo.
  const [rows, setRows] = useState<readonly TickRow[]>(saved);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(start));
  const change: StandardTagChange = {
    add: [...ticked].filter((id) => !start.includes(id)),
    remove: start.filter((id) => !ticked.has(id)),
  };
  return {
    rows,
    ticked,
    change,
    tick: (standard: TickRow, on: boolean) => {
      setRows((all) => (all.some((r) => r.id === standard.id) ? all : [...all, standard]));
      setTicked((all) => {
        const next = new Set(all);
        if (on) next.add(standard.id);
        else next.delete(standard.id);
        return next;
      });
    },
    /** New work moved from one unit to another: the first one's standards go, the other's come. */
    swap: (from: readonly TickRow[], to: readonly TickRow[]) => {
      const gone = new Set(from.map((s) => s.id));
      const coming = new Set(to.map((s) => s.id));
      setRows((all) => [...all.filter((r) => !gone.has(r.id) && !coming.has(r.id)), ...to]);
      setTicked((all) => new Set([...[...all].filter((id) => !gone.has(id)), ...coming]));
    },
  };
}
export type TickedStandards = ReturnType<typeof useTickedStandards>;

/** The standards a save was refused for: retired, or their set turned off, after the editor opened. */
export function unavailableStandards(error: unknown): readonly string[] {
  if (!(error instanceof Error) || !("data" in error)) return [];
  const parsed = ErrorData.safeParse(error.data);
  if (!parsed.success || parsed.data.reason !== "standardUnavailable") return [];
  const { ids = [] } = parsed.data;
  return ids;
}
