import {
  closestCorners,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  type Announcements,
  type DragOverEvent,
  type KeyboardCoordinateGetter,
  type UniqueIdentifier,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { errorKind, hasRole } from "@school-os/contract";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { ErrorText } from "@school-os/ui/components/error-text";
import { eventKindIcon, projectStageIcon } from "@school-os/ui/lib/icons";
import { EllipsisIcon, PlusIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { isStale, type Person, type Project, type ProjectStage } from "@school-os/contract";
import { Avatar, AvatarFallback } from "@school-os/ui/components/avatar";
import { Badge } from "@school-os/ui/components/badge";
import { Button, buttonVariants } from "@school-os/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@school-os/ui/components/dropdown-menu";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { Skeleton } from "@school-os/ui/components/skeleton";
import { SortableItem, SortableItemHandle } from "@school-os/ui/components/sortable";
import { ToggleGroup, ToggleGroupItem } from "@school-os/ui/components/toggle-group";
import { useMe, useMoveProject, useProjects } from "../hooks.ts";
import { personName, relativeDay, shortDate, STAGES } from "../labels.ts";
import {
  ChangeLog,
  LabelChips,
  NewProjectSheet,
  ProjectSheet,
  type PendingMove,
} from "./project-sheet.tsx";

/** A stage's moves that need nothing more happen at once; "doing" without a next step and "waiting" ask first. */
const needsDetail = (p: Project, to: ProjectStage) =>
  (to === "doing" && !p.nextStep) || to === "waiting";

/**
 * Staff projects (#31): what stage each is in, who owns it, the next step and who it waits on.
 * A board (a column per stage, cards dragged by handle or keyboard) or a list sorted by due date;
 * the list is the default on a phone. Every card also has a "…" menu to move it.
 */
export function ProjectsPage() {
  const { t } = useTranslation();
  const me = useMe();
  const data = useProjects();
  const [mine, setMine] = useState(false);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string>();
  const [pending, setPending] = useState<PendingMove>();
  const [view, setView] = useState<"board" | "list">(() =>
    window.matchMedia("(min-width: 64rem)").matches ? "board" : "list",
  );

  if (!me.data)
    return me.isError ? (
      <QueryError kind={errorKind(me.error)} onRetry={me.refetch} />
    ) : (
      <Skeleton className="h-40" />
    );
  const { person, today } = me.data;
  if (!hasRole(person, "teacher") && !hasRole(person, "admin"))
    return (
      <Page width="narrow">
        <PageHeader title={t("projects.title")} />
        <p className="text-muted-foreground">{t("projects.notAllowed")}</p>
      </Page>
    );

  const staff = data.data?.staff ?? [];
  const all = data.data?.projects ?? [];
  const isMine = (p: Project) => p.ownerId === person.id || p.helperIds.includes(person.id);
  const shown = mine ? all.filter(isMine) : all;
  const open = all.find((p) => p.id === openId);
  const canEdit = (p: Project) => isMine(p) || person.permissions.includes("principal");
  const show = (id?: string, move?: PendingMove) => {
    setPending(move);
    setOpenId(id);
  };
  const card = (p: Project, extra: Partial<CardProps> = {}) => (
    <ProjectCard
      project={p}
      owner={staff.find((s) => s.id === p.ownerId)}
      today={today}
      editable={canEdit(p)}
      onOpen={() => show(p.id)}
      onAsk={(stage, position) => show(p.id, { stage, position })}
      {...extra}
    />
  );
  const byDue = (a: Project, b: Project) => (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999");
  const empty = (
    <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
      {t("projects.empty")}
    </p>
  );

  return (
    <Page>
      <PageHeader
        title={t("projects.title")}
        description={t("projects.description")}
        actions={
          <Button onClick={() => setCreating(true)}>
            <PlusIcon data-icon="inline-start" />
            {t("projects.new")}
          </Button>
        }
      />
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <ToggleGroup
          aria-label={t("projects.show")}
          value={[mine ? "mine" : "all"]}
          onValueChange={(v: string[]) => v[0] && setMine(v[0] === "mine")}
          variant="outline"
          size="sm"
        >
          <ToggleGroupItem value="all">{t("projects.all")}</ToggleGroupItem>
          <ToggleGroupItem value="mine">{t("projects.mine")}</ToggleGroupItem>
        </ToggleGroup>
        <ToggleGroup
          aria-label={t("projects.view")}
          value={[view]}
          onValueChange={(v: string[]) => v[0] && setView(v[0] === "board" ? "board" : "list")}
          variant="outline"
          size="sm"
        >
          <ToggleGroupItem value="list">{t("projects.list")}</ToggleGroupItem>
          <ToggleGroupItem value="board">{t("projects.board")}</ToggleGroupItem>
        </ToggleGroup>
        {view === "board" && (
          <p className="text-sm text-muted-foreground pointer-coarse:hidden">
            {t("projects.dragHint")}
          </p>
        )}
      </div>

      {!data.data ? (
        data.isError ? (
          <QueryError kind={errorKind(data.error)} onRetry={data.refetch} />
        ) : (
          <div aria-busy="true" className="flex flex-col gap-3">
            {[1, 2, 3].map((n) => (
              <Skeleton key={n} className="h-24 max-w-2xl" />
            ))}
          </div>
        )
      ) : view === "list" ? (
        shown.length === 0 ? (
          empty
        ) : (
          <ul className="flex max-w-2xl flex-col gap-3">
            {[...shown]
              .sort(
                (a, b) => Number(a.stage === "done") - Number(b.stage === "done") || byDue(a, b),
              )
              .map((p) => (
                <li key={p.id}>{card(p, { showStage: true })}</li>
              ))}
          </ul>
        )
      ) : (
        <Board all={all} shown={shown} card={card} empty={empty} canEdit={canEdit} onAsk={show} />
      )}

      {data.data && data.data.log.length > 0 && (
        <PageSection title={t("projects.log")} className="mt-10 max-w-2xl">
          <ChangeLog log={data.data.log.slice(0, 10)} staff={staff} />
        </PageSection>
      )}

      <ProjectSheet
        project={open}
        staff={staff}
        log={data.data?.log.filter((e) => e.subjectId === open?.id) ?? []}
        editable={open ? canEdit(open) : false}
        deletable={
          !!open && (open.ownerId === person.id || person.permissions.includes("principal"))
        }
        pending={pending}
        onClose={() => show(undefined)}
      />
      <NewProjectSheet
        open={creating}
        onClose={() => setCreating(false)}
        ownerId={person.id}
        onCreated={(id) => show(id)}
      />
    </Page>
  );
}

/** Projects per stage, each in board order. */
type Lanes = Record<ProjectStage, Project[]>;

const toLanes = (projects: Project[]): Lanes => {
  const lane = (s: ProjectStage) =>
    projects.filter((p) => p.stage === s).sort((a, b) => a.position - b.position);
  return { idea: lane("idea"), doing: lane("doing"), waiting: lane("waiting"), done: lane("done") };
};

const laneOf = (lanes: Lanes, id: UniqueIdentifier) =>
  STAGES.find((s) => s === id) ?? STAGES.find((s) => lanes[s].some((p) => p.id === id));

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

function Board({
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

  // Moves the card into whichever stage or card it is over, live while dragging.
  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over) return;
    setDrag((prev) => {
      if (!prev) return prev;
      const from = laneOf(prev, active.id);
      const to = laneOf(prev, over.id);
      if (!from || !to) return prev;
      const source = prev[from];
      const target = prev[to];
      const fromIndex = source.findIndex((p) => p.id === active.id);
      const moving = source[fromIndex];
      if (!moving) return prev;
      const overIndex = target.findIndex((p) => p.id === over.id);
      if (from === to) {
        if (overIndex === -1 || overIndex === fromIndex) return prev;
        const next = source.filter((p) => p.id !== active.id);
        next.splice(overIndex, 0, moving);
        return { ...prev, [to]: next };
      }
      const insertAt = overIndex === -1 ? target.length : overIndex;
      return {
        ...prev,
        [from]: source.filter((p) => p.id !== active.id),
        [to]: [...target.slice(0, insertAt), moving, ...target.slice(insertAt)],
      };
    });
  };

  const onDragEnd = (id: UniqueIdentifier) => {
    const stage = drag && laneOf(drag, id);
    const project = all.find((p) => p.id === id);
    const lane = stage ? drag[stage] : [];
    const index = lane.findIndex((p) => p.id === id);
    if (!stage || !project || index === -1) return setDrag(null);
    // The lane may be filtered ("Mine"), so place it before the same neighbour in the full stage.
    const full = all
      .filter((p) => p.stage === stage && p.id !== id)
      .sort((a, b) => a.position - b.position);
    const after = lane[index + 1];
    const before = lane[index - 1];
    const position = after ? full.indexOf(after) : before ? full.indexOf(before) + 1 : full.length;
    if (project.stage === stage && project.position === position) return setDrag(null);
    if (needsDetail(project, stage)) {
      setDrag(null);
      return onAsk(project.id, { stage, position });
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
      onDragOver={onDragOver}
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
      <h2
        id={`stage-${stage}`}
        className="flex items-start gap-2 px-1 pt-1 font-heading font-semibold"
      >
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

type CardProps = {
  project: Project;
  owner?: Person | undefined;
  today: string;
  editable: boolean;
  showStage?: boolean;
  /** The drag handle, on the board only. */
  handle?: ReactNode;
  onOpen: () => void;
  onAsk: (stage: ProjectStage, position?: number) => void;
};

function ProjectCard({
  project: p,
  owner,
  today,
  editable,
  showStage,
  handle,
  onOpen,
  onAsk,
}: CardProps) {
  const { t, i18n } = useTranslation();
  const move = useMoveProject();
  const moveTo = (to: ProjectStage) =>
    needsDetail(p, to) ? onAsk(to) : move.mutate({ id: p.id, stage: to });
  const overdue = p.stage !== "done" && !!p.dueOn && p.dueOn < today;

  return (
    <article className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-3 text-card-foreground shadow-xs">
      <div className="flex items-start gap-1">
        {handle}
        <button
          type="button"
          onClick={onOpen}
          dir="auto"
          className="min-w-0 flex-1 py-0.5 text-start font-medium wrap-break-word hover:underline focus-visible:underline"
        >
          {p.title}
        </button>
        {editable && (
          <DropdownMenu>
            <DropdownMenuTrigger
              className={buttonVariants({
                variant: "ghost",
                size: "icon-sm",
                className: "-me-1 text-muted-foreground",
              })}
              aria-label={t("projects.moveLabel", { title: p.title })}
            >
              <EllipsisIcon aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuGroup>
                <DropdownMenuLabel>{t("projects.moveTo")}</DropdownMenuLabel>
                {STAGES.filter((s) => s !== p.stage).map((s) => (
                  <DropdownMenuItem key={s} onClick={() => moveTo(s)}>
                    {t(`projects.stage.${s}`)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {/* Both languages end these lines with the person's words, so they go after the text in a <bdi>. */}
      {p.stage === "waiting" && p.waitingOn ? (
        <p className="text-sm wrap-break-word">
          {t("projects.waitingOn", { who: "" })}
          <bdi>{p.waitingOn}</bdi>
        </p>
      ) : (
        p.stage === "doing" &&
        p.nextStep && (
          <p className="text-sm wrap-break-word">
            {t("projects.next", { step: "" })}
            <bdi>{p.nextStep}</bdi>
          </p>
        )
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        {owner && (
          <span className="flex items-center" title={personName(owner, i18n.language)}>
            <Avatar className="size-6" aria-hidden="true">
              <AvatarFallback className="text-[0.625rem]">
                {owner.givenName[0]}
                {owner.familyName[0]}
              </AvatarFallback>
            </Avatar>
            <span className="sr-only">{personName(owner, i18n.language)}</span>
          </span>
        )}
        {p.dueOn &&
          // Only overdue is loud; an ordinary due date is quiet text.
          (overdue ? (
            <Badge
              variant="destructive"
              className="h-auto max-w-full whitespace-normal"
              title={shortDate(p.dueOn, i18n.language)}
            >
              {t("projects.overdue", { date: shortDate(p.dueOn, i18n.language) })}
            </Badge>
          ) : (
            <span className="flex items-center gap-1" title={shortDate(p.dueOn, i18n.language)}>
              <eventKindIcon.due aria-hidden="true" className="size-3.5" />
              {t("projects.dueOn", { date: relativeDay(p.dueOn, today, i18n.language) })}
            </span>
          ))}
        {isStale(p, today) && (
          <Badge variant="warning" className="h-auto max-w-full whitespace-normal">
            {t("projects.stale")}
          </Badge>
        )}
        {showStage && <Badge variant="outline">{t(`projects.stage.${p.stage}`)}</Badge>}
        <LabelChips labels={p.labels} />
      </div>
      {move.isError && <ErrorText>{t("projects.notSaved")}</ErrorText>}
    </article>
  );
}
