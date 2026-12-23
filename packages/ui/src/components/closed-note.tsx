import { LockIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { QueryError } from "@school-os/ui/components/query-error";

/** The most names the note gives: it says whom to ask, not everyone who could. */
const MAX_NAMES = 3;

/**
 * Says that a grading period is closed, and whether this person can still change its grades or whom
 * to ask (issue 893). `closed` is what `useClosedGrades` gives; it renders nothing while the period is open.
 */
export function ClosedNote({
  closed,
  id,
}: {
  closed:
    | {
        period: string;
        mayChange: boolean;
        names: readonly string[] | undefined;
        /** Who may change it didn't load, so it is locked for everyone until a retry works. */
        failed?: ComponentProps<typeof QueryError> | undefined;
      }
    | undefined;
  /** For `aria-describedby` on what the note locks. */
  id?: string;
}) {
  const { t, i18n } = useTranslation();
  if (!closed) return null;
  const { period, mayChange, names, failed } = closed;
  const text = mayChange
    ? t("classes.closed.mayChange", { period })
    : names?.length
      ? t("classes.closed.ask", {
          period,
          names: new Intl.ListFormat(i18n.language, { type: "disjunction" }).format(
            names.slice(0, MAX_NAMES),
          ),
        })
      : t(names ? "classes.closed.noOne" : "classes.closed.locked", { period });
  return (
    <div className="flex flex-col gap-2">
      <p id={id} className="flex items-start gap-2 text-sm">
        <LockIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <span>{text}</span>
      </p>
      {failed && <QueryError {...failed} />}
    </div>
  );
}
