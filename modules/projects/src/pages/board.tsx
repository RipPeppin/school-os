import {
  closestCorners,
  DndContext,
  type Announcements,
  type DragOverEvent,
  type UniqueIdentifier,
  useDroppable,
} from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Link } from "@tanstack/react-router";
import { CalendarIcon, EllipsisIcon, PencilIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import type { BoardCard, BoardColumn, LegacyPerson as Person } from "@school-os/contract";
import { Avatar, AvatarFallback } from "@school-os/ui/components/avatar";
import { Badge } from "@school-os/ui/components/badge";
import { Button } from "@school-os/ui/components/button";
import { Input } from "@school-os/ui/components/input";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "@school-os/ui/components/menu";
import { Skeleton } from "@school-os/ui/components/skeleton";
import {
  arrayMove,
  SortableItem,
  SortableItemHandle,
  useSortableSensors,
} from "@school-os/ui/components/sortable";
import { cn } from "@school-os/ui/lib/utils";
import { tint } from "@school-os/ui/lib/tint";
import { useBoard, useMoveCard, useRenameColumn, useStaff, useUpdateCard } from "../hooks.ts";
import { formatDue, fullName, LABELS, todayIso } from "../labels.ts";
import { CardSheet, type CardTarget } from "./card-sheet.tsx";

/** Cards per column id, each in board order. */
type Lanes = Record<string, BoardCard[]>;

const toLanes = (columns: BoardColumn[], cards: BoardCard[]): Lanes =>
  Object.fromEntries(columns.map((col) => [col.id, cards.filter((c) => c.columnId === col.id)]));

const laneOf = (lanes: Lanes, id: UniqueIdentifier) =>
  String(id) in lanes
    ? String(id)
    : Object.keys(lanes).find((k) => lanes[k]?.some((c) => c.id === id));

export function BoardPage({ boardId }: { boardId: string }) {
  const board = useBoard(boardId);
  const staff = useStaff();
  const update = useUpdateCard();
  const [target, setTarget] = useState<CardTarget | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [archived, setArchived] = useState<BoardCard | null>(null);

  if (board.isPending) {
    return (
      <div aria-busy="true" aria-label="Loading board" className="flex flex-col gap-4">
        <Skeleton className="h-8 w-64" />
        <div className="flex gap-3 overflow-hidden">
          {[1, 2, 3].map((n) => (
            <Skeleton key={n} className="h-80 w-72 shrink-0" />
          ))}
        </div>
      </div>
    );
  }
  if (board.isError) {
    return (
      <section aria-labelledby="board-missing" className="flex flex-col gap-2">
        <h1 id="board-missing" className="text-2xl font-semibold">
          Board not found
        </h1>
        <p role="alert">This board doesn't exist, or it could not load.</p>
        <Link to="/projects" className="underline underline-offset-4">
          Go to all boards
        </Link>
      </section>
    );
  }

  const { columns, cards } = board.data;
  const staffById = new Map(staff.data?.map((p) => [p.id, p]));
  const edit = (next: CardTarget) => {
    setTarget(next);
    setSheetOpen(true);
  };
  const archive = (card: BoardCard) =>
    update.mutate({ cardId: card.id, archived: true }, { onSuccess: () => setArchived(card) });

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <nav aria-label="Breadcrumb">
        <ol className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
          <li>
            <Link to="/projects" className="underline-offset-4 hover:underline">
              Projects
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="text-foreground">
            {board.data.board.name}
          </li>
        </ol>
      </nav>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{board.data.board.name}</h1>
        <p className="text-sm text-muted-foreground">
          Drag a card by its handle, or use its menu to move it.
        </p>
      </div>
      <output className="empty:hidden">
        {archived && (
          <p className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm">
            Archived “{archived.title}”.
            <Button
              variant="link"
              size="sm"
              className="h-auto p-0"
              onClick={() =>
                update.mutate(
                  { cardId: archived.id, archived: false },
                  { onSuccess: () => setArchived(null) },
                )
              }
            >
              Undo
            </Button>
          </p>
        )}
      </output>
      <BoardLanes
        boardId={boardId}
        columns={columns}
        cards={cards}
        staffById={staffById}
        onEdit={(card) => {
          const column = columns.find((c) => c.id === card.columnId);
          if (column) edit({ column, card });
        }}
        onAdd={(column) => edit({ column })}
        onArchive={archive}
      />
      <CardSheet
        target={target}
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        staff={staff.data ?? []}
        onArchive={archive}
      />
    </div>
  );
}

type CardActions = {
  onEdit: (card: BoardCard) => void;
  onArchive: (card: BoardCard) => void;
  onMove: (card: BoardCard, columnId: string) => void;
};

function BoardLanes({
  boardId,
  columns,
  cards,
  staffById,
  onAdd,
  ...actions
}: {
  boardId: string;
  columns: BoardColumn[];
  cards: BoardCard[];
  staffById: Map<string, Person>;
  onAdd: (column: BoardColumn) => void;
} & Omit<CardActions, "onMove">) {
  const move = useMoveCard(boardId);
  const sensors = useSortableSensors();
  // While a card is dragged, the board shows this local copy; the server hears only the drop.
  const [drag, setDrag] = useState<Lanes | null>(null);
  const lanes = drag ?? toLanes(columns, cards);

  const title = (id: UniqueIdentifier) => cards.find((c) => c.id === id)?.title ?? "Card";
  const where = (id: UniqueIdentifier) => {
    const lane = laneOf(lanes, id);
    const list = lane ? (lanes[lane] ?? []) : [];
    const name = columns.find((c) => c.id === lane)?.name ?? "";
    const index = list.findIndex((c) => c.id === id);
    return index === -1 ? name : `${name}, position ${index + 1} of ${list.length}`;
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${title(active.id)}, in ${where(active.id)}.`,
    onDragOver: ({ active, over }) =>
      over
        ? `${title(active.id)} is over ${where(over.id)}.`
        : `${title(active.id)} is not over a column.`,
    onDragEnd: ({ active }) => `Dropped ${title(active.id)} in ${where(active.id)}.`,
    onDragCancel: ({ active }) => `Move cancelled. ${title(active.id)} is back where it was.`,
  };

  // Moves the card into whichever column or card it is over, live while dragging.
  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over) return;
    setDrag((prev) => {
      if (!prev) return prev;
      const from = laneOf(prev, active.id);
      const to = laneOf(prev, over.id);
      if (!from || !to) return prev;
      const source = prev[from] ?? [];
      const target = prev[to] ?? [];
      const fromIndex = source.findIndex((c) => c.id === active.id);
      const card = source[fromIndex];
      if (!card) return prev;
      if (from === to) {
        const toIndex = target.findIndex((c) => c.id === over.id);
        if (toIndex === -1 || toIndex === fromIndex) return prev;
        return { ...prev, [to]: arrayMove(target, fromIndex, toIndex) };
      }
      const overIndex = target.findIndex((c) => c.id === over.id);
      const insertAt = overIndex === -1 ? target.length : overIndex;
      return {
        ...prev,
        [from]: source.filter((c) => c.id !== active.id),
        [to]: [...target.slice(0, insertAt), card, ...target.slice(insertAt)],
      };
    });
  };

  const onMove = (card: BoardCard, columnId: string) =>
    move.mutate({
      cardId: card.id,
      columnId,
      position: cards.filter((c) => c.columnId === columnId).length,
    });

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable:
            "To move this card, press Space. Use the arrow keys to move it within and between columns. Press Space again to drop it, or Escape to cancel.",
        },
      }}
      onDragStart={() => setDrag(toLanes(columns, cards))}
      onDragOver={onDragOver}
      onDragCancel={() => setDrag(null)}
      onDragEnd={({ active }) => {
        const lane = drag && laneOf(drag, active.id);
        const position = lane ? (drag[lane]?.findIndex((c) => c.id === active.id) ?? -1) : -1;
        const card = cards.find((c) => c.id === active.id);
        if (
          !lane ||
          !card ||
          position === -1 ||
          (card.columnId === lane && card.position === position)
        ) {
          setDrag(null);
          return;
        }
        // Keep showing the drop until the move lands, so the card never jumps back.
        move.mutate(
          { cardId: card.id, columnId: lane, position },
          { onSettled: () => setDrag(null) },
        );
      }}
    >
      {/* Columns scroll sideways; on phones each one snaps into view. `relative` keeps sr-only text inside the scroller. */}
      <div className="relative -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-4 sm:mx-0 sm:snap-none sm:px-0">
        {columns.map((column) => (
          <Column
            key={column.id}
            column={column}
            columns={columns}
            cards={lanes[column.id] ?? []}
            staffById={staffById}
            onAdd={() => onAdd(column)}
            onMove={onMove}
            {...actions}
          />
        ))}
      </div>
      {move.isError && <p role="alert">The card did not move. Try again.</p>}
    </DndContext>
  );
}

function Column({
  column,
  columns,
  cards,
  staffById,
  onAdd,
  ...actions
}: {
  column: BoardColumn;
  columns: BoardColumn[];
  cards: BoardCard[];
  staffById: Map<string, Person>;
  onAdd: () => void;
} & CardActions) {
  // Lets cards drop into an empty column.
  const { setNodeRef } = useDroppable({ id: column.id });
  const headingId = `${column.id}-name`;

  return (
    <section
      aria-labelledby={headingId}
      className="flex w-[min(18rem,calc(100vw-4rem))] shrink-0 snap-start flex-col gap-2 self-start rounded-xl bg-muted/72 p-2"
    >
      <ColumnHeader column={column} count={cards.length} headingId={headingId} />
      <SortableContext
        id={column.id}
        items={cards.map((c) => c.id)}
        strategy={verticalListSortingStrategy}
      >
        <ol ref={setNodeRef} className="flex min-h-16 flex-col gap-2">
          {cards.map((card) => (
            <li key={card.id}>
              <Card card={card} columns={columns} staffById={staffById} {...actions} />
            </li>
          ))}
          {cards.length === 0 && (
            <li className="grid min-h-16 place-items-center rounded-lg border border-dashed text-sm text-muted-foreground">
              No cards
            </li>
          )}
        </ol>
      </SortableContext>
      <Button variant="ghost" className="justify-start text-muted-foreground" onClick={onAdd}>
        <PlusIcon aria-hidden="true" />
        Add card<span className="sr-only"> to {column.name}</span>
      </Button>
    </section>
  );
}

function ColumnHeader({
  column,
  count,
  headingId,
}: {
  column: BoardColumn;
  count: number;
  headingId: string;
}) {
  const rename = useRenameColumn();
  const [renaming, setRenaming] = useState(false);

  if (renaming) {
    return (
      <form
        className="flex gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          const value = new FormData(e.currentTarget).get("name");
          const name = typeof value === "string" ? value.trim() : "";
          if (name && name !== column.name) rename.mutate({ columnId: column.id, name });
          setRenaming(false);
        }}
      >
        <Input
          name="name"
          aria-label="Column name"
          defaultValue={column.name}
          maxLength={40}
          required
          // Select the old name when the field opens, ready to type over.
          ref={(el) => el?.select()}
          onKeyDown={(e) => e.key === "Escape" && setRenaming(false)}
        />
        <Button type="submit" size="sm">
          Save
        </Button>
      </form>
    );
  }
  return (
    <div className="flex items-center gap-1 ps-1">
      <h2 id={headingId} className="text-sm font-semibold">
        {column.name}
      </h2>
      <span className="text-sm text-muted-foreground tabular-nums">
        {count}
        <span className="sr-only">{count === 1 ? " card" : " cards"}</span>
      </span>
      <Button
        variant="ghost"
        size="icon-xs"
        className="ms-auto text-muted-foreground"
        aria-label={`Rename ${column.name}`}
        onClick={() => setRenaming(true)}
      >
        <PencilIcon aria-hidden="true" />
      </Button>
    </div>
  );
}

function Card({
  card,
  columns,
  staffById,
  onEdit,
  onArchive,
  onMove,
}: {
  card: BoardCard;
  columns: BoardColumn[];
  staffById: Map<string, Person>;
} & CardActions) {
  const assignee = card.assigneeId ? staffById.get(card.assigneeId) : undefined;
  const overdue = card.dueOn !== null && card.dueOn < todayIso();

  return (
    <SortableItem
      value={card.id}
      className="flex flex-col gap-2 rounded-lg border bg-card p-2 text-sm text-card-foreground shadow-xs"
    >
      <div className="flex items-start gap-1">
        <SortableItemHandle
          aria-label={`Drag ${card.title}`}
          className="size-7 pointer-coarse:hidden"
        />
        <h3 className="min-w-0 flex-1 py-1 font-medium pointer-coarse:ps-1">
          <button
            type="button"
            className="rounded-sm text-start outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => onEdit(card)}
          >
            {card.title}
          </button>
        </h3>
        <Menu>
          <MenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground"
                aria-label={`Actions for ${card.title}`}
              />
            }
          >
            <EllipsisIcon aria-hidden="true" />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuGroup>
              <MenuGroupLabel>Move to…</MenuGroupLabel>
              {columns
                .filter((c) => c.id !== card.columnId)
                .map((c) => (
                  <MenuItem key={c.id} onClick={() => onMove(card, c.id)}>
                    {c.name}
                  </MenuItem>
                ))}
            </MenuGroup>
            <MenuSeparator />
            <MenuItem onClick={() => onEdit(card)}>Edit</MenuItem>
            <MenuItem variant="destructive" onClick={() => onArchive(card)}>
              Archive
            </MenuItem>
          </MenuPopup>
        </Menu>
      </div>
      {card.labels.length > 0 && (
        <ul aria-label="Labels" className="flex flex-wrap gap-1 ps-1">
          {card.labels.map((l) => (
            <li
              key={l}
              className={cn(
                "rounded-sm border px-1.5 text-xs font-medium",
                tint[LABELS[l].color].border,
                tint[LABELS[l].color].text,
              )}
            >
              {LABELS[l].name}
            </li>
          ))}
        </ul>
      )}
      {(card.dueOn || assignee) && (
        <div className="flex items-center gap-2 ps-1">
          {card.dueOn && (
            <Badge variant={overdue ? "destructive" : "outline"}>
              <CalendarIcon aria-hidden="true" />
              {overdue ? "Overdue" : "Due"} {formatDue(card.dueOn)}
            </Badge>
          )}
          {assignee && (
            <Avatar className="ms-auto size-6" title={fullName(assignee)}>
              <AvatarFallback className="text-[0.625rem]">
                {assignee.givenName[0]}
                {assignee.familyName[0]}
              </AvatarFallback>
              <span className="sr-only">Assigned to {fullName(assignee)}</span>
            </Avatar>
          )}
        </div>
      )}
    </SortableItem>
  );
}
