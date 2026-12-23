import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "@tanstack/react-router";
import { errorKind, wordCount, type RichText, type SectionId } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { Card, CardContent } from "@school-os/ui/components/card";
import { Checkbox } from "@school-os/ui/components/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { RichTextEditor } from "@school-os/ui/components/rich-text-editor";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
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
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState<RichText>(EMPTY);
  const [minWords, setMinWords] = useState("0");
  const [postFirst, setPostFirst] = useState(false);
  const [graded, setGraded] = useState(false);
  const categories = useCategories(sectionId, graded);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [points, setPoints] = useState("10");
  const [dueAt, setDueAt] = useState("");
  const [tried, setTried] = useState(false);
  const titleMissing = title.trim() === "";
  const promptMissing = wordCount(prompt) === 0;
  const category = categoryId ?? categories.data?.[0]?.id ?? null;
  const pointsBad = !(Number(points) > 0);
  const gradedBad = graded && (!category || pointsBad || !dueAt);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (create.isPending) return;
    setTried(true);
    if (titleMissing || promptMissing || gradedBad) return;
    create.mutate(
      {
        sectionId,
        title: title.trim(),
        prompt,
        minWords: Math.max(0, Number(minWords) || 0),
        postFirst,
        graded:
          graded && category
            ? { categoryId: category, pointsPossible: Number(points), dueAt }
            : null,
      },
      { onSuccess: onClose },
    );
  };

  return (
    <Card>
      <CardContent>
        <form onSubmit={submit} noValidate>
          <FieldGroup>
            <Field data-invalid={tried && titleMissing}>
              <FieldLabel htmlFor="discussion-title">{t("discussions.form.title")}</FieldLabel>
              <Input
                id="discussion-title"
                dir="auto"
                value={title}
                maxLength={200}
                aria-invalid={tried && titleMissing}
                onChange={(e) => setTitle(e.target.value)}
              />
              {tried && titleMissing && (
                <FieldError>{t("discussions.form.titleMissing")}</FieldError>
              )}
            </Field>
            <Field data-invalid={tried && promptMissing}>
              <FieldLabel id={promptLabel}>{t("discussions.form.prompt")}</FieldLabel>
              <RichTextEditor
                labels={labels}
                placeholder={t("discussions.form.promptPlaceholder")}
                aria-labelledby={promptLabel}
                aria-invalid={tried && promptMissing}
                onChange={setPrompt}
              />
              {tried && promptMissing && (
                <FieldError>{t("discussions.form.promptMissing")}</FieldError>
              )}
            </Field>
            <Field className="max-w-48">
              <FieldLabel htmlFor="discussion-min">{t("discussions.form.minWords")}</FieldLabel>
              <Input
                id="discussion-min"
                type="number"
                inputMode="numeric"
                min={0}
                max={5000}
                value={minWords}
                aria-describedby="discussion-min-help"
                onChange={(e) => setMinWords(e.target.value)}
              />
              <FieldDescription id="discussion-min-help">
                {t("discussions.form.minWordsHelp")}
              </FieldDescription>
            </Field>
            <Field orientation="horizontal">
              <Checkbox
                id="discussion-post-first"
                checked={postFirst}
                onCheckedChange={setPostFirst}
              />
              <FieldLabel htmlFor="discussion-post-first" className="font-normal">
                {t("discussions.form.postFirst")}
              </FieldLabel>
            </Field>
            <Field orientation="horizontal">
              <Checkbox id="discussion-graded" checked={graded} onCheckedChange={setGraded} />
              <FieldLabel htmlFor="discussion-graded" className="font-normal">
                {t("discussions.form.graded")}
              </FieldLabel>
            </Field>
            {graded && (
              <div className="grid gap-4 sm:grid-cols-3">
                <Field data-invalid={(tried && !category) || undefined}>
                  <FieldLabel htmlFor="discussion-category">
                    {t("discussions.form.category")}
                  </FieldLabel>
                  <Select
                    items={(categories.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
                    value={category}
                    onValueChange={(v) => typeof v === "string" && setCategoryId(v)}
                  >
                    <SelectTrigger id="discussion-category" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(categories.data ?? []).map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field data-invalid={(tried && pointsBad) || undefined}>
                  <FieldLabel htmlFor="discussion-points">
                    {t("discussions.form.points")}
                  </FieldLabel>
                  <Input
                    id="discussion-points"
                    type="number"
                    inputMode="decimal"
                    min={1}
                    value={points}
                    aria-invalid={(tried && pointsBad) || undefined}
                    onChange={(e) => setPoints(e.target.value)}
                  />
                </Field>
                <Field data-invalid={(tried && !dueAt) || undefined}>
                  <FieldLabel htmlFor="discussion-due">{t("discussions.form.due")}</FieldLabel>
                  <Input
                    id="discussion-due"
                    type="datetime-local"
                    value={dueAt.slice(0, 16)}
                    aria-invalid={(tried && !dueAt) || undefined}
                    onChange={(e) => setDueAt(e.target.value ? `${e.target.value}:00` : "")}
                  />
                </Field>
                {categories.data?.length === 0 ? (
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
                ) : (
                  tried &&
                  gradedBad && (
                    <FieldError className="sm:col-span-3">
                      {t("discussions.form.gradedBad")}
                    </FieldError>
                  )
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
              <Button type="submit" disabled={create.isPending}>
                {t("discussions.form.post")}
              </Button>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
