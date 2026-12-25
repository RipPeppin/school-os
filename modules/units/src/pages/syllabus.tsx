import type { RichText, SectionId } from "@school-os/contract";
import { FileTextIcon, PencilIcon } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { Card, CardContent } from "@school-os/ui/components/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@school-os/ui/components/empty";
import { Field, FieldGroup, FieldLabel } from "@school-os/ui/components/field";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";
import { RichTextEditor, RichTextView } from "@school-os/ui/components/rich-text-editor";

import { useSaveSyllabus, useSyllabus, useMayInClass } from "../hooks.ts";
import { useEditorLabels } from "./class-units.tsx";

/** The class's Syllabus tab (Canvas Syllabus): the teacher writes it; students and parents read it. */
export function ClassSyllabusPage({ sectionId }: { sectionId: SectionId }) {
  const { t } = useTranslation();
  const syllabus = useSyllabus(sectionId);
  const edits = useMayInClass(sectionId, "changeGrades");
  const [editing, setEditing] = useState(false);
  return (
    <PageSection
      mainAction
      title={t("classes.tabs.syllabus")}
      description={edits && t("units.syllabus.howTo")}
      className="max-w-3xl"
      actions={
        edits &&
        !editing &&
        syllabus.data && (
          <Button onClick={() => setEditing(true)}>
            <PencilIcon aria-hidden />
            {t("units.syllabus.edit")}
          </Button>
        )
      }
    >
      {editing && syllabus.data ? (
        <SyllabusEditor
          sectionId={sectionId}
          body={syllabus.data.body}
          onClose={() => setEditing(false)}
        />
      ) : (
        <Syllabus
          query={syllabus}
          empty={t(edits ? "units.syllabus.noneTeacher" : "units.syllabus.noneFamily")}
        />
      )}
    </PageSection>
  );
}

/** A class's syllabus as its students and parents read it. */
export function SyllabusView({ sectionId }: { sectionId: string }) {
  const { t } = useTranslation();
  return <Syllabus query={useSyllabus(sectionId)} empty={t("units.syllabus.noneFamily")} />;
}

function Syllabus({ query, empty }: { query: ReturnType<typeof useSyllabus>; empty: string }) {
  const { t } = useTranslation();
  if (query.isError) return <p role="alert">{t("units.syllabus.loadFailed")}</p>;
  if (!query.data) return <ListSkeleton rows={3} />;
  const { body } = query.data;
  if (!body?.content?.length)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileTextIcon />
          </EmptyMedia>
          <EmptyTitle>{t("units.syllabus.none")}</EmptyTitle>
          <EmptyDescription>{empty}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  return (
    <Card>
      <CardContent>
        <RichTextView value={body} />
      </CardContent>
    </Card>
  );
}

function SyllabusEditor({
  sectionId,
  body: saved,
  onClose,
}: {
  sectionId: SectionId;
  body: RichText | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const save = useSaveSyllabus();
  const labels = useEditorLabels();
  const labelId = useId();
  const [body, setBody] = useState<RichText>(saved ?? { type: "doc" });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!save.isPending) save.mutate({ sectionId, body }, { onSuccess: onClose });
  };
  return (
    <Card>
      <CardContent>
        <form onSubmit={submit} noValidate>
          <FieldGroup>
            <Field>
              <FieldLabel id={labelId}>{t("classes.tabs.syllabus")}</FieldLabel>
              <RichTextEditor
                labels={labels}
                {...(saved && { defaultValue: saved })}
                aria-labelledby={labelId}
                onChange={setBody}
              />
            </Field>
            {save.isError && <p role="alert">{t("units.syllabus.saveFailed")}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                {t("units.cancel")}
              </Button>
              <Button type="submit" disabled={save.isPending}>
                {t("units.syllabus.save")}
              </Button>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
