import {
  closestCorners,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  type Announcements,
  type KeyboardCoordinateGetter,
  type UniqueIdentifier,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Project, ProjectStage } from "@school-os/contract";
import { ErrorText } from "@school-os/ui/components/error-text";
import { SortableItem, SortableItemHandle } from "@school-os/ui/components/sortable";
import { projectStageIcon } from "@school-os/ui/lib/icons";
import {
  dropPlace,
  laneOf,
  moveOver,
  needsDetail,
  toLanes,
  type Lanes,
  type PendingMove,
} from "../board.ts";
import { useMoveProject } from "../hooks.ts";
import { STAGES } from "../labels.ts";
import type { CardProps } from "./project-card.tsx";

/**
 * Up and down move within the card's stage; left and right move between stages.
 * The library's own getter jumps to the nearest card in any stage, so a tall card could land in the next column.
 */
const keyboardCoordinates: KeyboardCoordinateGetter = (event, args) => {
  if (event.code !== "ArrowUp" && event.code !== "ArrowDown")
    return sortableKeyboardCoordinates(event, args);
  // Cards without a rect are skipped, so hiding the other stages' rects keeps the move in this one.
  const { active, droppableContainers, droppableRects } = args.context;
  const lane = (id: UniqueIdentifier) =>
    droppableContainers.get(id)?.data.current?.["sortable"]?.containerId;
  const here = active && lane(active.id);
  const sameLane = new Map([...droppableRects].filter(([id]) => lane(id) === here));
  return sortableKeyboardCoordinates(event, {
    ...args,
    context: { ...args.context, droppableRects: sameLane },
  });
};

/** A column per stage; cards move by drag handle or keyboard, and the server hears only the drop. */
export function Board({
  all,
  shown,
  card,
  empty,
  canEdit,
  onAsk,
}: {
  all: Project[];
  shown: Project[];
  card: (p: Project, extra?: Partial<CardProps>) => ReactNode;
  empty: ReactNode;
  canEdit: (p: Project) => boolean;
  onAsk: (id: string, move: PendingMove) => void;
}) {
  const { t } = useTranslation();
  const move = useMoveProject();
  // The small distance keeps clicks on the card's buttons working.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    // Instant scroll: with the default smooth scroll, a keyboard move past mid-screen scrolled nowhere and the card stayed put.
    useSensor(KeyboardSensor, { coordinateGetter: keyboardCoordinates, scrollBehavior: "auto" }),
  );
  // While a card is dragged, the board shows this local copy; the server hears only the drop.
  const [drag, setDrag] = useState<Lanes | null>(null);
  const lanes = drag ?? toLanes(shown);

  const title = (id: UniqueIdentifier) => all.find((p) => p.id === id)?.title ?? "";
  const place = (id: UniqueIdentifier) => {
    const stage = laneOf(lanes, id);
    if (!stage) return "";
    const list = lanes[stage];
    const index = list.findIndex((p) => p.id === id);
    const name = t(`projects.stage.${stage}`);
    return index === -1
      ? name
      : t("projects.dragPlace", { stage: name, position: index + 1, total: list.length });
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      t("projects.dragStart", { title: title(active.id), place: place(active.id) }),
    onDragOver: ({ active, over }) =>
      over
        ? t("projects.dragOver", { title: title(active.id), place: place(over.id) })
        : t("projects.dragOutside", { title: title(active.id) }),
    onDragEnd: ({ active }) =>
      t("projects.dragEnd", { title: title(active.id), place: place(active.id) }),
    onDragCancel: ({ active }) => t("projects.dragCancel", { title: title(active.id) }),
  };

  const onDragEnd = (id: UniqueIdentifier) => {
    const project = all.find((p) => p.id === id);
    const dropped = drag ? dropPlace(drag, all, id) : undefined;
    if (!dropped || !project) {
      setDrag(null);
      return;
    }
    const { stage, position } = dropped;
    if (project.stage === stage && project.position === position) {
      setDrag(null);
      return;
    }
    if (needsDetail(project, stage)) {
      setDrag(null);
      onAsk(project.id, { stage, position });
      return;
    }
    // Keep showing the drop until the move lands, so the card never jumps back.
    move.mutate({ id: project.id, stage, position }, { onSettled: () => setDrag(null) });
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      accessibility={{
        announcements,
        screenReaderInstructions: { draggable: t("projects.dragInstructions") },
      }}
      onDragStart={() => setDrag(toLanes(shown))}
      // Moves the card into whichever stage or card it is over, live while dragging.
      onDragOver={({ active, over }) =>
        over && setDrag((prev) => prev && moveOver(prev, active.id, over.id))
      }
      onDragCancel={() => setDrag(null)}
      onDragEnd={({ active }) => onDragEnd(active.id)}
    >
      {/* `relative` keeps the screen reader text inside the board. Columns follow the board's
          own width (a container query), so an open sidebar can't squeeze four into too little room. */}
      <div className="@container relative">
        <div className="grid grid-cols-1 gap-4 @xl:grid-cols-2 @5xl:grid-cols-4">
          {STAGES.map((stage) => (
            <Lane key={stage} stage={stage} projects={lanes[stage]} empty={empty}>
              {(p) =>
                card(p, {
                  handle: canEdit(p) && (
                    <SortableItemHandle
                      aria-label={t("projects.dragLabel", { title: p.title })}
                      className="-ms-1 size-7 pointer-coarse:hidden"
                    />
                  ),
                })
              }
            </Lane>
          ))}
        </div>
      </div>
      {move.isError && <ErrorText className="mt-3">{t("projects.notSaved")}</ErrorText>}
    </DndContext>
  );
}

function Lane({
  stage,
  projects,
  empty,
  children,
}: {
  stage: ProjectStage;
  projects: Project[];
  empty: ReactNode;
  children: (p: Project) => ReactNode;
}) {
  const { t } = useTranslation();
  // Lets cards drop into an empty stage. Off once it has cards, or the keyboard's up and down keys find the lane, not the next card.
  const { setNodeRef } = useDroppable({ id: stage, disabled: projects.length > 0 });
  const Icon = projectStageIcon[stage];
  return (
    // Stages are categories, so the lane is neutral grey, not a hue (docs/design-system.md).
    <section
      aria-labelledby={`stage-${stage}`}
      className="flex flex-col gap-3 rounded-2xl bg-muted p-2"
    >
      <h2 id={`stage-${stage}`} className="flex items-start gap-2 px-1 pt-1 font-heading font-bold">
        <Icon aria-hidden="true" className="mt-1 size-4 shrink-0 text-muted-foreground" />
        {t(`projects.stage.${stage}`)}
        <span className="text-sm font-normal text-muted-foreground tabular-nums">
          {projects.length}
        </span>
      </h2>
      <SortableContext
        id={stage}
        items={projects.map((p) => p.id)}
        strategy={verticalListSortingStrategy}
      >
        <ul ref={setNodeRef} className="flex min-h-16 flex-col gap-3">
          {projects.map((p) => (
            <li key={p.id}>
              <SortableItem value={p.id}>{children(p)}</SortableItem>
            </li>
          ))}
          {projects.length === 0 && <li>{empty}</li>}
        </ul>
      </SortableContext>
    </section>
  );
}
