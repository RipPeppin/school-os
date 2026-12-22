import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { ErrorText } from "@school-os/ui/components/error-text";

/** The Save button is off while a save runs, so without this keyboard focus falls to the page. */
const focus = (el: HTMLElement | null) => el?.focus();

/**
 * Why an editor's save failed (issue 739). When someone else changed the record, the person chooses
 * whose version stays; nothing is merged. `kind` is `errorKind(save.error)` from the contract, or
 * "notFound" once the record is known to be deleted.
 */
export function SaveProblem({
  kind,
  isNew = false,
  refused,
  note,
  theirs,
  onSaveMine,
}: {
  kind: string;
  /** Saving a new record again adds a second one. */
  isNew?: boolean;
  /** For any other refusal, in the editor's words. */
  refused: string;
  /** What saving mine shows to students, if it does. */
  note?: ReactNode;
  theirs: { load: () => void; pending: boolean; failed: boolean };
  onSaveMine: () => void;
}) {
  const { t } = useTranslation();
  const box = { tabIndex: -1, ref: focus, className: "rounded-lg outline-none" };
  if (kind === "recordChanged")
    return (
      <div key={kind} {...box} role="group" aria-labelledby="save-problem">
        <div className="flex flex-col items-start gap-3 rounded-lg border p-3">
          <div id="save-problem" className="flex flex-col gap-2">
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
            <Button type="button" variant="outline" onClick={onSaveMine}>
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
          ? t(isNew ? "saveProblem.unsureNew" : "saveProblem.unsure")
          : kind === "notFound" && !isNew
            ? t("saveProblem.deleted")
            : refused}
      </ErrorText>
    </div>
  );
}
