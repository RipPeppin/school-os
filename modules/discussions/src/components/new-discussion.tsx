import { useEffect, useId } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "@tanstack/react-router";
import { DiscussionDraft, errorKind, wordCount, type SectionId } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { Card, CardContent } from "@school-os/ui/components/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@school-os/ui/components/field";
import { Form, Mistake, typedNumber, useSchoolForm } from "@school-os/ui/components/form";
import { RichTextEditor } from "@school-os/ui/components/rich-text-editor";
import { EMPTY, useEditorLabels } from "../editor.ts";
import { useCategories, useCreateDiscussion } from "../hooks.ts";

/** A teacher starts a discussion: a title, a prompt, a word minimum and, if graded, its gradebook entry. */
export function NewDiscussion({
  sectionId,
  onClose,
}: {
  sectionId: SectionId;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const labels = useEditorLabels();
  const create = useCreateDiscussion();
  const promptLabel = useId();
  const promptError = useId();
  const form = useSchoolForm({
    values: {
      title: "",
      prompt: EMPTY,
      minWords: "0",
      postFirst: false,
      isGraded: false,
      categoryId: "",
      pointsPossible: "10",
      dueAt: "",
    },
    schema: DiscussionDraft,
    toInput: ({ minWords, isGraded, categoryId, pointsPossible, dueAt, ...typed }) => ({
      ...typed,
      sectionId,
      minWords: typedNumber(minWords) ?? 0,
      graded: isGraded ? { categoryId, pointsPossible: typedNumber(pointsPossible), dueAt } : null,
    }),
    check: (typed) => ({
      title: typed.title.trim() ? undefined : t("discussions.form.titleMissing"),
      prompt: wordCount(typed.prompt) ? undefined : t("discussions.form.promptMissing"),
    }),
    onSubmit: (draft) => create.mutateAsync(draft, { onSuccess: onClose }),
  });
  const { isGraded, categoryId } = form.values;
  const categories = useCategories(sectionId, isGraded);
  const first = categories.data?.[0]?.id;
  const { set } = form;
  // The first category is the usual one; the list arrives after "Graded" is ticked.
  useEffect(() => {
    if (first && !categoryId) set("categoryId", first);
  }, [first, categoryId, set]);

  return (
    <Card>
      <CardContent>
        <Form of={form}>
          <FieldGroup>
            <form.Text
              name="title"
              label={t("discussions.form.title")}
              inputProps={{ dir: "auto" }}
            />
            <form.Control name="prompt">
              {({ error }) => (
                <Field data-invalid={error ? true : undefined}>
                  <FieldLabel id={promptLabel}>{t("discussions.form.prompt")}</FieldLabel>
                  <RichTextEditor
                    labels={labels}
                    placeholder={t("discussions.form.promptPlaceholder")}
                    aria-labelledby={promptLabel}
                    aria-invalid={!!error}
                    {...(error && { "aria-describedby": promptError })}
                    onChange={(prompt) => form.set("prompt", prompt)}
                  />
                  {error && <Mistake id={promptError}>{error}</Mistake>}
                </Field>
              )}
            </form.Control>
            <form.Number
              name="minWords"
              label={t("discussions.form.minWords")}
              help={t("discussions.form.minWordsHelp")}
              className="max-w-48"
            />
            <form.Checkbox name="postFirst" label={t("discussions.form.postFirst")} />
            <form.Checkbox name="isGraded" label={t("discussions.form.graded")} />
            {isGraded && (
              <div className="grid gap-4 sm:grid-cols-3">
                <form.Choice
                  name="categoryId"
                  label={t("discussions.form.category")}
                  options={(categories.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
                />
                <form.Number
                  name="pointsPossible"
                  label={t("discussions.form.points")}
                  inputProps={{ inputMode: "decimal" }}
                />
                <form.DateTime name="dueAt" label={t("discussions.form.due")} />
                {categories.data?.length === 0 && (
                  <FieldError className="sm:col-span-3">
                    {t("work.noCategories")}{" "}
                    <Link
                      to="/classes/$sectionId/grades"
                      params={{ sectionId }}
                      className="underline underline-offset-4"
                    >
                      {t("work.addCategories")}
                    </Link>
                  </FieldError>
                )}
              </div>
            )}
            {create.isError && (
              <p role="alert">
                {t(
                  errorKind(create.error) === "categoryNotInPeriod"
                    ? "errors.categoryNotInPeriod"
                    : errorKind(create.error) === "periodClosed"
                      ? "errors.periodClosed"
                      : "discussions.form.failed",
                )}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                {t("discussions.form.cancel")}
              </Button>
              {/* Pressed before the categories arrive, the refusal would vanish as one is picked. */}
              <Button
                type="submit"
                disabled={create.isPending || (isGraded && categories.isLoading)}
              >
                {t("discussions.form.post")}
              </Button>
            </div>
          </FieldGroup>
        </Form>
      </CardContent>
    </Card>
  );
}
