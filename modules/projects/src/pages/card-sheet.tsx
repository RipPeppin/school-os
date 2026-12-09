import { ShieldAlertIcon } from "lucide-react";
import { useState } from "react";
import { CardLabel } from "@school-os/contract";
import type { BoardCard, BoardColumn, LegacyPerson as Person } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { Checkbox } from "@school-os/ui/components/checkbox";
import { Input } from "@school-os/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import {
  Sheet,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetContent,
  SheetTitle,
} from "@school-os/ui/components/sheet";
import { Textarea } from "@school-os/ui/components/textarea";
import { cn } from "@school-os/ui/lib/utils";
import { tint } from "@school-os/ui/lib/tint";
import { useCreateCard, useUpdateCard } from "../hooks.ts";
import { fullName, LABELS } from "../labels.ts";

/** A new card for a column, or an existing card to edit. */
export type CardTarget = { column: BoardColumn; card?: BoardCard };

export function CardSheet({
  target,
  open,
  onOpenChange,
  staff,
  onArchive,
}: {
  target: CardTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  staff: Person[];
  onArchive: (card: BoardCard) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        {target && (
          <CardForm
            // A fresh form for each card, so edits never leak between cards.
            key={target.card?.id ?? `new-${target.column.id}`}
            target={target}
            staff={staff}
            onDone={() => onOpenChange(false)}
            onArchive={onArchive}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function CardForm({
  target: { column, card },
  staff,
  onDone,
  onArchive,
}: {
  target: CardTarget;
  staff: Person[];
  onDone: () => void;
  onArchive: (card: BoardCard) => void;
}) {
  const create = useCreateCard();
  const update = useUpdateCard();
  const [title, setTitle] = useState(card?.title ?? "");
  const [description, setDescription] = useState(card?.description ?? "");
  const [assigneeId, setAssigneeId] = useState<string | null>(card?.assigneeId ?? null);
  const [dueOn, setDueOn] = useState(card?.dueOn ?? "");
  const [labels, setLabels] = useState<CardLabel[]>(card?.labels ?? []);
  const saving = create.isPending || update.isPending;
  const failed = create.isError || update.isError;

  const people = [
    { value: null, label: "Nobody yet" },
    ...staff.map((p) => ({ value: p.id, label: fullName(p) })),
  ];

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        const fields = {
          title: title.trim(),
          description: description.trim(),
          assigneeId,
          dueOn: dueOn || null,
          labels,
        };
        if (!fields.title) return;
        if (card) update.mutate({ cardId: card.id, ...fields }, { onSuccess: onDone });
        else create.mutate({ columnId: column.id, ...fields }, { onSuccess: onDone });
      }}
    >
      <SheetHeader>
        <SheetTitle>{card ? "Edit card" : "Add card"}</SheetTitle>
        <SheetDescription>
          {card ? `In ${column.name}.` : `Adds a card at the end of ${column.name}.`}
        </SheetDescription>
      </SheetHeader>
      <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-4">
        <p className="flex gap-2 rounded-lg border border-warning bg-warning/8 p-3 text-sm text-foreground">
          <ShieldAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            Staff work only. Don't put student details here. Health or custody details belong in
            their own records.
          </span>
        </p>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="card-title" className="text-sm font-medium">
            Title
          </label>
          <Input
            id="card-title"
            value={title}
            required
            maxLength={120}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="card-description" className="text-sm font-medium">
            Description <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <Textarea
            id="card-description"
            value={description}
            maxLength={2000}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="card-assignee" className="text-sm font-medium">
            Assigned to
          </label>
          <Select items={people} value={assigneeId} onValueChange={setAssigneeId}>
            <SelectTrigger id="card-assignee">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {people.map((p) => (
                <SelectItem key={p.value ?? "none"} value={p.value}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="card-due" className="text-sm font-medium">
            Due date <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <Input
            id="card-due"
            type="date"
            className="w-auto self-start"
            value={dueOn}
            onChange={(e) => setDueOn(e.target.value)}
          />
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium">Labels</legend>
          {CardLabel.options.map((key) => (
            <label key={key} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={labels.includes(key)}
                onCheckedChange={(checked) =>
                  setLabels((prev) => (checked ? [...prev, key] : prev.filter((l) => l !== key)))
                }
              />
              <span className={cn("font-medium", tint[LABELS[key].color].text)}>
                {LABELS[key].name}
              </span>
            </label>
          ))}
        </fieldset>
        {failed && <p role="alert">The card was not saved. Try again.</p>}
      </div>
      <SheetFooter>
        {card && (
          <Button
            type="button"
            variant="destructive"
            className="sm:me-auto"
            onClick={() => {
              onArchive(card);
              onDone();
            }}
          >
            Archive
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" loading={saving}>
          {card ? "Save" : "Add card"}
        </Button>
      </SheetFooter>
    </form>
  );
}
