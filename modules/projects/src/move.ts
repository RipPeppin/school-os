import type { BoardCard } from "@school-os/contract";

const byPosition = (a: BoardCard, b: BoardCard) => a.position - b.position;
const renumber = (list: BoardCard[]) => list.map((c, i) => ({ ...c, position: i }));

/** The server's move rule, applied locally so a moved card lands at once: insert, then renumber 0..n-1. */
export function applyMove(cards: BoardCard[], cardId: string, columnId: string, position: number) {
  const card = cards.find((c) => c.id === cardId);
  if (!card) return cards;
  const column = (colId: string) =>
    cards.filter((c) => c.columnId === colId && c.id !== cardId).sort(byPosition);
  const target = column(columnId);
  target.splice(Math.min(position, target.length), 0, { ...card, columnId });
  const touched = [
    ...renumber(target),
    ...(card.columnId === columnId ? [] : renumber(column(card.columnId))),
  ];
  const ids = new Set(touched.map((c) => c.id));
  return [...cards.filter((c) => !ids.has(c.id)), ...touched].sort(byPosition);
}
