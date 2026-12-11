import { type QuizAttempt, type QuizLogEntry } from "@school-os/contract";
import { useTranslation } from "react-i18next";
import { Badge } from "@school-os/ui/components/badge";
import { shortDate, time } from "@school-os/ui/lib/format";

/** One past attempt: its score or marking state, and for staff, its log of leaving the quiz. */
export function AttemptLine({ attempt, n }: { attempt: QuizAttempt; n: number }) {
  const { t } = useTranslation();
  const when = shortDate(attempt.submittedAt);
  const line =
    attempt.score !== null && attempt.right !== null
      ? t("quizzes.attemptScore", {
          n,
          when,
          right: attempt.right.filter(Boolean).length,
          count: attempt.right.filter((r) => r !== null).length,
          score: attempt.score,
        })
      : attempt.points?.includes(null)
        ? t("quizzes.attemptMarking", { n, when })
        : t("quizzes.attemptHeld", { n, when });
  const shown = (
    <>
      {line}
      {attempt.late && (
        <Badge variant="warning" className="ms-2">
          {t("quizzes.overTime")}
        </Badge>
      )}
    </>
  );
  if (!attempt.log) return shown;
  const times = (kind: QuizLogEntry["kind"]) => attempt.log?.filter((e) => e.kind === kind) ?? [];
  return (
    <>
      {shown}
      <span className="block text-muted-foreground">
        {t("quizzes.attemptLog", {
          start: time(attempt.startedAt),
          end: time(attempt.submittedAt),
          tab: times("leftTab").length,
          full: times("leftFullScreen").length,
        })}
        {attempt.logDropped > 0 &&
          ` ${t("quizzes.attemptLogDropped", { count: attempt.logDropped })}`}
      </span>
    </>
  );
}
