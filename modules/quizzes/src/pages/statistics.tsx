import { type Quiz } from "@school-os/contract";
import { useTranslation } from "react-i18next";
import { ErrorText } from "@school-os/ui/components/error-text";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";

import { useQuizStats } from "../hooks.ts";

/** Per question, how the class did on the quiz (issue 200). For the class's staff. */
export function QuizStatistics({ assignmentId, quiz }: { assignmentId: string; quiz: Quiz }) {
  const { t } = useTranslation();
  const stats = useQuizStats(assignmentId);
  if (stats.isError) return <ErrorText>{t("quizzes.statsFailed")}</ErrorText>;
  if (stats.isPending) return <ListSkeleton rows={3} />;
  const { students, questions } = stats.data;
  return (
    <PageSection
      title={t("quizzes.statsTitle")}
      description={t("quizzes.statsStudents", { count: students })}
    >
      {students > 0 && (
        <ol className="flex flex-col gap-3">
          {questions.map((s, i) => (
            <li key={i} className="flex flex-col gap-0.5">
              <span className="font-medium">
                {t("quizzes.question", { n: i + 1 })}: {quiz.questions[i]?.prompt}
              </span>
              <span className="text-sm text-muted-foreground">
                {s.kind === "essay"
                  ? t("quizzes.statsEssay", { marked: s.marked, unmarked: s.unmarked })
                  : t("quizzes.statsRight", { right: s.right, of: students })}
              </span>
              {s.kind === "auto" && s.wrong && (
                <span className="text-sm text-muted-foreground">
                  {t("quizzes.statsWrong", { answer: s.wrong.answer, count: s.wrong.count })}
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
    </PageSection>
  );
}
