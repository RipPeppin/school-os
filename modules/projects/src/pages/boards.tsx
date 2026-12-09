import { Link, useNavigate } from "@tanstack/react-router";
import { KanbanSquareIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@school-os/ui/components/button";
import { Input } from "@school-os/ui/components/input";
import { Skeleton } from "@school-os/ui/components/skeleton";
import { useBoards, useCreateBoard } from "../hooks.ts";

export function BoardsPage() {
  const boards = useBoards();

  return (
    <section aria-labelledby="projects" className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 id="projects" className="text-2xl font-semibold">
          Projects
        </h1>
        <p className="text-muted-foreground">
          Staff boards for school work: events, moves, competitions. Every staff member sees them.
        </p>
      </div>
      {boards.isPending ? (
        <div
          aria-busy="true"
          aria-label="Loading boards"
          className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
        >
          {[1, 2, 3].map((n) => (
            <Skeleton key={n} className="h-24" />
          ))}
        </div>
      ) : boards.isError ? (
        <p role="alert">The boards could not load. Refresh the page to try again.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {boards.data.map((b) => (
            <li key={b.id}>
              <article className="relative flex h-full items-start gap-3 rounded-xl border bg-card p-4 text-card-foreground shadow-xs transition-shadow hover:shadow-md">
                <KanbanSquareIcon
                  aria-hidden="true"
                  className="mt-0.5 size-5 shrink-0 text-muted-foreground"
                />
                <div className="flex min-w-0 flex-col gap-1">
                  <h2 className="font-semibold">
                    {/* The title link covers the whole card. */}
                    <Link
                      to="/projects/$boardId"
                      params={{ boardId: b.id }}
                      className="outline-none after:absolute after:inset-0 after:rounded-xl hover:underline focus-visible:after:ring-3 focus-visible:after:ring-ring/50"
                    >
                      {b.name}
                    </Link>
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {b.openCards === 1 ? "1 card" : `${b.openCards} cards`}
                  </p>
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}
      <NewBoard />
    </section>
  );
}

function NewBoard() {
  const create = useCreateBoard();
  const navigate = useNavigate();
  const [name, setName] = useState("");

  return (
    <form
      aria-labelledby="new-board"
      className="flex max-w-md flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        create.mutate(
          { name: name.trim() },
          {
            onSuccess: (board) =>
              void navigate({ to: "/projects/$boardId", params: { boardId: board.id } }),
          },
        );
      }}
    >
      <h2 id="new-board" className="font-semibold">
        New board
      </h2>
      <div className="flex gap-2">
        <Input
          aria-label="Board name"
          placeholder="For example, Science fair"
          value={name}
          maxLength={80}
          required
          onChange={(e) => setName(e.target.value)}
        />
        <Button type="submit" loading={create.isPending}>
          <PlusIcon aria-hidden="true" />
          Add board
        </Button>
      </div>
      {create.isError && <p role="alert">The board was not added. Try again.</p>}
    </form>
  );
}
