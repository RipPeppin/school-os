import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { changedVersion, errorKind } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { ErrorText } from "@school-os/ui/components/error-text";
import { cn } from "@school-os/ui/lib/utils";

/** The Save button is off while a save runs, so without this keyboard focus falls to the page. */
const focus = (el: HTMLElement | null) => el?.focus();

/**
 * An editor's save when someone else may have changed the record (issues 739, 983): the version it
 * opened with, and after a refusal the choice to load theirs or save mine over it. `<SaveProblem>`
 * shows it.
 */
export function useVersionedSave<T>({
  opened,
  kept,
  isNew = false,
  error,
  saving,
  load,
  reopen,
  send,
}: {
  /** The version the editor opened with; undefined where the server gave none. */
  opened: string | undefined;
  /** Where to keep it instead, when it has to outlive the editor, as a draft on the device does. */
  kept?: readonly [string | undefined, (version: string) => void];
  /** Saving a new record again adds a second one. */
  isNew?: boolean;
  /** The save's error. */
  error: unknown;
  saving: boolean;
  /** The record as stored now; null once it is gone. */
  load: () => Promise<T | null>;
  /** Starts the editor again from it. */
  reopen: (theirs: T) => void;
  /** Saves what is typed over `version`. */
  send: (version: string | undefined) => void;
}) {
  const own = useState(opened);
  const [version, setVersion] = kept ?? own;
  const [theirs, setTheirs] = useState<"idle" | "loading" | "failed" | "gone">("idle");
  // A closed editor must not be opened again, or lose its draft, by a late answer.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const changed = changedVersion(error);
  const deleted = !isNew && (theirs === "gone" || errorKind(error) === "notFound");
  const loading = theirs === "loading";

  const save = (over = version) => {
    if (saving || loading || deleted) return;
    setTheirs("idle");
    send(over);
  };
  const loadTheirs = () => {
    if (loading) return;
    setTheirs("loading");
    load().then(
      (now) => {
        if (!open.current) return;
        setTheirs(now === null ? "gone" : "idle");
        if (now !== null) reopen(now);
      },
      (failure: unknown) => setTheirs(errorKind(failure) === "notFound" ? "gone" : "failed"),
    );
  };

  return {
    save: () => save(),
    /** After a save that leaves the editor open: the version it made. */
    saved: (now: string | undefined) => {
      if (now !== undefined) setVersion(now);
    },
    /** Make what is typed inert meanwhile: it would be lost. */
    loading,
    /** No plain save: the person chooses first, or there is nothing left to save over. */
    blocked: changed !== undefined || deleted,
    problem:
      error || deleted
        ? {
            kind: deleted ? "notFound" : errorKind(error),
            isNew,
            theirs: { load: loadTheirs, pending: loading, failed: theirs === "failed" },
            saveMine: () => {
              if (changed === undefined) return;
              setVersion(changed);
              save(changed);
            },
          }
        : undefined,
  };
}

/** Holds an editor that "load theirs" starts again: it gets the loaded record and focus. */
export function Reopenable<T>({
  current,
  className,
  children,
}: {
  current: T;
  className?: string;
  children: (opened: T, reopen: (theirs: T) => void) => ReactNode;
}) {
  const [held, setHeld] = useState<{ round: number; theirs: T }>();
  const round = held?.round ?? 0;
  return (
    <div
      key={round}
      tabIndex={-1}
      ref={held ? focus : undefined}
      className={cn("outline-none", className)}
    >
      {children(held ? held.theirs : current, (theirs) => setHeld({ round: round + 1, theirs }))}
    </div>
  );
}

/**
 * Why an editor's save failed. When someone else changed the record, the person chooses whose
 * version stays; nothing is merged.
 */
export function SaveProblem({
  of,
  refused,
  note,
  resendSafe = false,
}: {
  of: ReturnType<typeof useVersionedSave>;
  /** A new record sent again stays one record, so there is nothing to check first. */
  resendSafe?: boolean;
  /** For any other refusal, in the editor's words. */
  refused: string;
  /** What saving mine does to what is already in use, if anything. */
  note?: ReactNode;
}) {
  const { t } = useTranslation();
  const id = useId();
  const box = { tabIndex: -1, ref: focus, className: "rounded-lg outline-none" };
  if (!of.problem) return null;
  const { kind, isNew, theirs, saveMine } = of.problem;
  if (kind === "recordChanged")
    return (
      <div key={kind} {...box} role="group" aria-labelledby={id}>
        <div className="flex flex-col items-start gap-3 rounded-lg border p-3">
          <div id={id} className="flex flex-col gap-2">
            <ErrorText>{t("errors.recordChanged")}</ErrorText>
            <p className="text-sm">{t("saveProblem.lost")}</p>
            {note && <p className="text-sm font-medium">{note}</p>}
          </div>
          {/* Above the buttons: on a phone, below them is off the screen. */}
          {theirs.pending ? (
            <p role="status" className="text-sm text-muted-foreground">
              {t("saveProblem.loading")}
            </p>
          ) : (
            theirs.failed && <ErrorText>{t("saveProblem.loadFailed")}</ErrorText>
          )}
          <div className="flex flex-wrap gap-2">
            {/* Off, not silent, while theirs loads: a save then does nothing. */}
            <Button
              type="button"
              variant="outline"
              disabled={theirs.pending}
              focusableWhenDisabled
              className="aria-disabled:opacity-50"
              onClick={saveMine}
            >
              {t("saveProblem.saveMine")}
            </Button>
            <Button type="button" variant="outline" onClick={theirs.load}>
              {t("saveProblem.loadTheirs")}
            </Button>
          </div>
        </div>
      </div>
    );
  const unsure = ["network", "server", "unknown"].includes(kind);
  return (
    <div key={kind} {...box}>
      <ErrorText>
        {unsure
          ? t(isNew && !resendSafe ? "saveProblem.unsureNew" : "saveProblem.unsure")
          : kind === "notFound" && !isNew
            ? t("saveProblem.deleted")
            : refused}
      </ErrorText>
    </div>
  );
}
