import { describe, expect, it } from "vitest";
import type { BoardCard } from "@school-os/contract";
import { applyMove } from "./move.ts";

const card = (id: string, columnId: string, position: number): BoardCard => ({
  id,
  schoolId: "sch",
  boardId: "brd",
  columnId,
  position,
  title: id,
  description: "",
  assigneeId: null,
  dueOn: null,
  labels: [],
  archived: false,
});
const order = (cards: BoardCard[], columnId: string) =>
  cards
    .filter((c) => c.columnId === columnId)
    .map((c) => `${c.id}@${c.position}`)
    .join(" ");

describe("applyMove", () => {
  const cards = [card("a", "x", 0), card("b", "x", 1), card("c", "x", 2), card("d", "y", 0)];

  it("reorders within a column", () => {
    expect(order(applyMove(cards, "c", "x", 0), "x")).toBe("c@0 a@1 b@2");
  });

  it("moves between columns and closes the gap", () => {
    const after = applyMove(cards, "a", "y", 1);
    expect(order(after, "x")).toBe("b@0 c@1");
    expect(order(after, "y")).toBe("d@0 a@1");
  });

  it("puts a too-large position last", () => {
    expect(order(applyMove(cards, "d", "x", 99), "x")).toBe("a@0 b@1 c@2 d@3");
  });
});
