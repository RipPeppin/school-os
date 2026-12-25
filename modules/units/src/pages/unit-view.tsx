import { useSourceTarget } from "@school-os/ui/lib/source-target";
import { Link } from "@tanstack/react-router";
import {
  unitSources,
  type SectionId,
  type ShownUnit,
  type ShownUnitItem,
} from "@school-os/contract";
import { PracticeQuiz } from "@school-os/module-quizzes";
import { StandardsDetails } from "@school-os/module-standards";
import { ClipboardListIcon, FileTextIcon, ListChecksIcon, MessagesSquareIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@school-os/ui/components/badge";
import { RichTextView } from "@school-os/ui/components/rich-text-editor";
import { AttachmentList } from "@school-os/ui/components/work-attachments";
import { shortDate } from "@school-os/ui/lib/format";

import { useFiles, usePractice } from "../hooks.ts";

const row =
  "flex items-center large-text:@max-[13em]:flex-wrap gap-2 rounded-lg border bg-card px-3 py-2";
const link =
  "text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Who is reading: the class's staff (links go to grading and the discussion tab), or a family
 * (assignments open the student's own work; `studentId` is the parent's child, unset for the
 * student, who also gets discussion links).
 */
/** `opensWork`: assignments and discussions link to their pages, which show students' work. */
export type Reader =
  | { kind: "staff"; opensWork: boolean }
  | { kind: "family"; studentId: string | undefined };

/** One unit's title and items, in order, read-only. */
export function UnitView({
  unit,
  reader,
  actions,
}: {
  unit: ShownUnit;
  reader: Reader;
  actions?: ReactNode;
}) {
  const { t } = useTranslation();
  const target = useSourceTarget();
  const headingId = `unit-${unit.id}`;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3
          {...target(headingId)}
          dir="auto"
          className="flex-1 font-heading text-lg font-bold large-text:min-w-[min(10rem,100%)]"
        >
          {unit.title}
        </h3>
        {unit.hidden && <Badge variant="outline">{t("units.hiddenBadge")}</Badge>}
        {actions}
      </div>
      {unit.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("units.emptyUnit")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {unitSources(unit).map(({ item, anchor }, i) => (
            <li key={i} className="@container" {...(anchor && target(anchor))}>
              <Item item={item} unitId={unit.id} sectionId={unit.sectionId} reader={reader} />
            </li>
          ))}
        </ul>
      )}
      <StandardsDetails standards={unit.standards} />
    </section>
  );
}

function Item({
  item,
  unitId,
  sectionId,
  reader,
}: {
  item: ShownUnitItem;
  unitId: string;
  sectionId: SectionId;
  reader: Reader;
}) {
  const { t } = useTranslation();
  const files = useFiles();
  const practice = usePractice();
  if (item.kind === "page")
    return (
      <details className="group @container rounded-lg border bg-card px-3 py-2">
        <summary className="flex cursor-pointer items-center gap-2 font-medium large-text:@max-[13em]:flex-wrap">
          <FileTextIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span dir="auto">{item.title}</span>
        </summary>
        <RichTextView value={item.body} className="mt-2" />
      </details>
    );
  if (item.kind === "practice")
    return (
      <details className="group @container rounded-lg border bg-card px-3 py-2">
        <summary className="flex cursor-pointer items-center gap-2 font-medium large-text:@max-[13em]:flex-wrap">
          <ListChecksIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span dir="auto">{item.title}</span>
          <span className="ms-auto text-sm font-normal text-muted-foreground">
            {t("units.practice")}
          </span>
        </summary>
        <div className="mt-3">
          <PracticeQuiz
            questions={item.shown}
            check={(answers) =>
              practice.mutateAsync({
                id: unitId,
                item: item.id,
                questionIds: item.shown.map((q) => q.id),
                answers,
              })
            }
          />
        </div>
      </details>
    );
  if (item.kind === "attachment")
    return <AttachmentList items={[item.attachment]} hrefFor={files.url} />;
  if (item.kind === "assignment")
    return (
      <div className={row}>
        <ClipboardListIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        {reader.kind === "staff" && !reader.opensWork ? (
          <span dir="auto">{item.title}</span>
        ) : reader.kind === "staff" ? (
          <Link
            to="/classes/$sectionId/assignments/$assignmentId"
            params={{ sectionId, assignmentId: item.assignmentId }}
            className={link}
            dir="auto"
          >
            {item.title}
          </Link>
        ) : (
          <Link
            to="/work/$assignmentId"
            params={{ assignmentId: item.assignmentId }}
            search={{ student: reader.studentId }}
            className={link}
            dir="auto"
          >
            {item.title}
          </Link>
        )}
        <span className="ms-auto text-sm text-muted-foreground">
          {t("units.due", { date: shortDate(item.dueAt) })}
        </span>
      </div>
    );
  return (
    <div className={row}>
      <MessagesSquareIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      {reader.kind === "staff" && !reader.opensWork ? (
        <span dir="auto">{item.title}</span>
      ) : reader.kind === "staff" ? (
        <Link
          to="/classes/$sectionId/discussions"
          params={{ sectionId }}
          search={{ open: item.discussionId }}
          className={link}
          dir="auto"
        >
          {item.title}
        </Link>
      ) : !reader.studentId ? (
        <Link
          to="/discussions"
          search={{ class: sectionId, open: item.discussionId }}
          className={link}
          dir="auto"
        >
          {item.title}
        </Link>
      ) : (
        // Parents don't take part in class discussions, so the title is plain text.
        <span dir="auto">{item.title}</span>
      )}
      <span className="ms-auto text-sm text-muted-foreground">{t("units.discussion")}</span>
    </div>
  );
}
