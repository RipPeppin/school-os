import { errorData, type StandardTagChange, type TaggedStandard } from "@school-os/contract";
import { useState } from "react";

export type TickRow = Pick<TaggedStandard, "id" | "code" | "text" | "retired" | "notice">;

/**
 * What a teacher has ticked in an open editor. It compares with what was saved when the editor opened,
 * not with the newest data, so another person's later change is neither undone nor sent again. `unsure` is
 * a change that may have been saved already, so ticks put back after it are sent too.
 */
export function useTickedStandards(
  saved: readonly TaggedStandard[],
  unsure: StandardTagChange = { add: [], remove: [] },
) {
  const [start] = useState(() => saved.map((s) => s.id));
  // An unticked standard keeps its row, so a slip is one press to undo.
  const [rows, setRows] = useState<readonly TickRow[]>(saved);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(start));
  /** Ticked by the unit new work starts in, not by hand: they go again with the unit. */
  const [fromUnit, setFromUnit] = useState<ReadonlySet<string>>(new Set());
  const change: StandardTagChange = {
    add: [...ticked].filter((id) => !start.includes(id) || unsure.remove.includes(id)),
    remove: [...start, ...unsure.add].filter((id) => !ticked.has(id)),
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
      if (on) setFromUnit((all) => new Set([...all].filter((id) => id !== standard.id)));
    },
    /** New work moved to another unit: the last one's standards go, and this one's come. */
    startFrom: (unit: readonly TickRow[]) => {
      const coming = unit.map((s) => s.id);
      const own = [...ticked].filter((id) => !fromUnit.has(id));
      setRows((all) => [
        ...all.filter((r) => !fromUnit.has(r.id) && !coming.includes(r.id)),
        ...unit,
      ]);
      setTicked(new Set([...own, ...coming]));
      setFromUnit(new Set(coming.filter((id) => !own.includes(id))));
    },
  };
}
export type TickedStandards = ReturnType<typeof useTickedStandards>;

/** The standards a save was refused for: retired, or their set turned off, after the editor opened. */
export function unavailableStandards(error: unknown): readonly string[] {
  const refusal = errorData(error);
  return refusal?.reason === "standardUnavailable" ? (refusal.ids ?? []) : [];
}
