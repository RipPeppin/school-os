import { type Quiz } from "@school-os/contract";
import { Trans, useTranslation } from "react-i18next";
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
            <li key={quiz.questions[i]?.id ?? i} className="flex flex-col gap-0.5">
              <span className="font-medium">
                {t("quizzes.question", { n: i + 1 })}: <bdi>{quiz.questions[i]?.prompt}</bdi>
              </span>
              <span className="text-sm text-muted-foreground">
                {s.kind === "essay"
                  ? t("quizzes.statsEssay", { marked: s.marked, unmarked: s.unmarked })
                  : t("quizzes.statsRight", { right: s.right, of: s.answered })}
              </span>
              {s.kind === "auto" && s.wrong && (
                <span className="text-sm text-muted-foreground">
                  <Trans
                    i18nKey="quizzes.statsWrong"
                    count={s.wrong.count}
                    values={{ count: s.wrong.count }}
                    // The student's text goes in as a node, never into the parsed string.
                    components={{ answer: <bdi>{s.wrong.answer}</bdi> }}
                  />
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
    </PageSection>
  );
}
