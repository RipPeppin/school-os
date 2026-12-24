import { Link } from "@tanstack/react-router";
import {
  errorKind,
  RubricCriterion,
  rubricPoints,
  type Rubric,
  type SectionId,
} from "@school-os/contract";
import { ArrowDownIcon, ArrowLeftIcon, ArrowUpIcon, PlusIcon, XIcon } from "lucide-react";
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { Card, CardContent } from "@school-os/ui/components/card";
import { ClosedNote } from "@school-os/ui/components/closed-note";
import { ErrorText } from "@school-os/ui/components/error-text";
import { FieldError } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";
import { Reopenable, SaveProblem, useVersionedSave } from "@school-os/ui/components/save-problem";
import { toast } from "@school-os/ui/components/toast";

import { useLoadRubric, useRubric, useSaveRubric, useWorkEditing } from "../hooks.ts";

/** Typed text, parsed on save, so a half-typed number doesn't jump around. */
type LevelDraft = { key: string; title: string; points: string };
type Draft = { key: string; title: string; levels: LevelDraft[] };

const MAX_LEVELS = 6;
const MAX_CRITERIA = 20;

const level = (points = ""): LevelDraft => ({ key: crypto.randomUUID(), title: "", points });
const blank = (): Draft => ({
  key: crypto.randomUUID(),
  title: "",
  levels: [level(), level(), level("0")],
});
const fromCriterion = (c: RubricCriterion): Draft => ({
  key: crypto.randomUUID(),
  title: c.title,
  levels: c.levels.map((l) => ({ ...level(String(l.points)), title: l.title })),
});
const toCriterion = (d: Draft) => {
  const parsed = RubricCriterion.safeParse({
    title: d.title,
    levels: d.levels.map((l) => ({
      title: l.title,
      points: l.points.trim() === "" ? Number.NaN : Number(l.points),
    })),
  });
  return parsed.success ? parsed.data : null;
};

export function RubricBuilderPage({
  sectionId,
  assignmentId,
}: {
  sectionId: SectionId;
  assignmentId: string;
}) {
  const { t } = useTranslation();
  const rubric = useRubric(assignmentId);
  const { canEdit, closed } = useWorkEditing(sectionId, assignmentId);
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Link
        to="/classes/$sectionId/assignments/$assignmentId"
        params={{ sectionId, assignmentId }}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
      >
        <ArrowLeftIcon className="size-4 rtl:rotate-180" aria-hidden />
        {t("rubrics.back")}
      </Link>
      <ClosedNote closed={closed} />
      {!rubric.data ? (
        rubric.isError ? (
          <ErrorText>{t("rubrics.loadFailed")}</ErrorText>
        ) : (
          <ListSkeleton rows={4} />
        )
      ) : canEdit ? (
        <Reopenable current={{ rubric: rubric.data.rubric }}>
          {(opened, reopen) => (
            <Builder
              assignmentId={assignmentId}
              inUse={!!rubric.data?.rubric}
              rubric={opened.rubric}
              reopen={reopen}
            />
          )}
        </Reopenable>
      ) : (
        <ReadOnlyRubric rubric={rubric.data.rubric} />
      )}
    </div>
  );
}

function ReadOnlyRubric({ rubric }: { rubric: Rubric | null }) {
  const { t } = useTranslation();
  if (!rubric)
    return (
      <PageSection title={t("rubrics.builderTitle")}>
        <p className="text-sm text-muted-foreground">{t("rubrics.none")}</p>
      </PageSection>
    );
  const total = rubricPoints(rubric.criteria);
  return (
    <PageSection
      title={t("rubrics.builderTitle")}
      description={t("rubrics.total", { count: total })}
    >
      <ol className="flex flex-col gap-4">
        {rubric.criteria.map((criterion, index) => (
          <li key={`${criterion.title}-${index}`}>
            <Card>
              <CardContent>
                <h3 className="font-medium" dir="auto">
                  {t("rubrics.criterion", { n: index + 1 })}: {criterion.title}
                </h3>
                <ul className="mt-3 flex flex-col gap-1">
                  {criterion.levels.map((item, levelIndex) => (
                    <li key={`${item.title}-${levelIndex}`} className="flex justify-between gap-3">
                      <span dir="auto">{item.title}</span>
                      <span>{t("rubrics.points", { count: item.points })}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </li>
        ))}
      </ol>
    </PageSection>
  );
}

function Builder({
  assignmentId,
  rubric,
  inUse,
  reopen,
}: {
  assignmentId: string;
  rubric: Rubric | null;
  /** There is a rubric now, which the one opened may not say. */
  inUse: boolean;
  reopen: (theirs: { rubric: Rubric | null }) => void;
}) {
  const { t } = useTranslation();
  const save = useSaveRubric();
  const loadRubric = useLoadRubric(assignmentId);
  // What the last press asked for, so "save mine" does that again.
  const removing = useRef(false);
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    rubric ? rubric.criteria.map(fromCriterion) : [blank()],
  );
  const [tried, setTried] = useState(false);
  const criteria = drafts.map(toCriterion);
  const ready = criteria.filter((c): c is RubricCriterion => c !== null);
  const total = rubricPoints(ready);

  const update = (key: string, change: Partial<Draft>) =>
    setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, ...change } : d)));
  const shift = (index: number, by: -1 | 1) =>
    setDrafts((ds) => {
      const next = [...ds];
      const [moved] = next.splice(index, 1);
      if (moved) next.splice(index + by, 0, moved);
      return next;
    });

  const versioned = useVersionedSave({
    opened: rubric ? rubric.version : "",
    error: save.error,
    saving: save.isPending,
    load: async () => ({ rubric: (await loadRubric()).rubric }),
    reopen,
    send: (version) => {
      const remove = removing.current;
      if (!remove) {
        setTried(true);
        if (ready.length !== drafts.length || drafts.length === 0 || !(total > 0)) return;
      }
      save.mutate(
        { assignmentId, criteria: remove ? [] : ready, version },
        {
          onSuccess: (saved) => {
            versioned.saved(saved ? saved.version : "");
            if (remove) {
              setDrafts([blank()]);
              setTried(false);
            }
            toast.add({ title: t(remove ? "rubrics.removed" : "rubrics.saved"), type: "success" });
          },
        },
      );
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    removing.current = false;
    versioned.save();
  };
  const remove = () => {
    removing.current = true;
    versioned.save();
  };

  return (
    <PageSection
      title={t("rubrics.builderTitle")}
      description={t("rubrics.total", { count: total })}
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {/* Still while the other version loads: what is typed now would be lost. */}
        <div inert={versioned.loading} className="contents">
          <ol className="flex flex-col gap-4">
            {drafts.map((d, i) => (
              <li key={d.key}>
                <CriterionEditor
                  draft={d}
                  number={i + 1}
                  invalid={tried && criteria[i] === null}
                  onChange={(change) => update(d.key, change)}
                  controls={
                    <div className="flex items-center">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("rubrics.up", { n: i + 1 })}
                        disabled={i === 0}
                        onClick={() => shift(i, -1)}
                      >
                        <ArrowUpIcon aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("rubrics.down", { n: i + 1 })}
                        disabled={i === drafts.length - 1}
                        onClick={() => shift(i, 1)}
                      >
                        <ArrowDownIcon aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("rubrics.remove", { n: i + 1 })}
                        disabled={drafts.length === 1}
                        onClick={() => setDrafts((ds) => ds.filter((x) => x.key !== d.key))}
                      >
                        <XIcon aria-hidden />
                      </Button>
                    </div>
                  }
                />
              </li>
            ))}
          </ol>
          <Button
            type="button"
            variant="outline"
            className="self-start"
            disabled={drafts.length >= MAX_CRITERIA}
            onClick={() => setDrafts((ds) => [...ds, blank()])}
          >
            <PlusIcon aria-hidden />
            {t("rubrics.addCriterion")}
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">{t("rubrics.pointsNote")}</p>
        {tried && ready.length === drafts.length && !(total > 0) && (
          <ErrorText>{t("rubrics.noPoints")}</ErrorText>
        )}
        <SaveProblem
          of={versioned}
          refused={t(
            errorKind(save.error) === "periodClosed" ? "errors.periodClosed" : "rubrics.saveFailed",
          )}
          note={inUse && t("rubrics.mineNote")}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={save.isPending || versioned.blocked}>
            {t("rubrics.save")}
          </Button>
          {inUse && (
            <Button
              type="button"
              variant="outline"
              disabled={save.isPending || versioned.blocked}
              onClick={remove}
            >
              {t("rubrics.removeRubric")}
            </Button>
          )}
        </div>
      </form>
    </PageSection>
  );
}

function CriterionEditor({
  draft,
  number,
  invalid,
  onChange,
  controls,
}: {
  draft: Draft;
  number: number;
  invalid: boolean;
  onChange: (change: Partial<Draft>) => void;
  controls: ReactNode;
}) {
  const { t } = useTranslation();
  const id = useId();
  const setLevel = (key: string, change: Partial<LevelDraft>) =>
    onChange({ levels: draft.levels.map((l) => (l.key === key ? { ...l, ...change } : l)) });

  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={`${id}-title`} className="text-sm font-medium">
            {t("rubrics.criterion", { n: number })}
          </label>
          {controls}
        </div>
        <Input
          id={`${id}-title`}
          value={draft.title}
          placeholder={t("rubrics.criterionPlaceholder")}
          aria-invalid={invalid && !draft.title.trim()}
          onChange={(e) => onChange({ title: e.target.value })}
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm text-muted-foreground">{t("rubrics.levels")}</legend>
          {draft.levels.map((l, i) => {
            const points = Number(l.points);
            const badPoints = l.points.trim() === "" || !(points >= 0) || points > 1000;
            return (
              <div key={l.key} className="flex items-center gap-2">
                <Input
                  value={l.title}
                  aria-label={t("rubrics.levelTitle", { n: i + 1 })}
                  placeholder={t("rubrics.levelPlaceholder")}
                  aria-invalid={invalid && !l.title.trim()}
                  onChange={(e) => setLevel(l.key, { title: e.target.value })}
                />
                <Input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  className="w-24 tabular-nums"
                  value={l.points}
                  aria-label={t("rubrics.levelPoints", { n: i + 1 })}
                  aria-invalid={invalid && badPoints}
                  onChange={(e) => setLevel(l.key, { points: e.target.value })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("rubrics.removeLevel", { n: i + 1 })}
                  disabled={draft.levels.length === 1}
                  onClick={() => onChange({ levels: draft.levels.filter((x) => x.key !== l.key) })}
                >
                  <XIcon aria-hidden />
                </Button>
              </div>
            );
          })}
        </fieldset>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          disabled={draft.levels.length >= MAX_LEVELS}
          onClick={() => onChange({ levels: [...draft.levels, level()] })}
        >
          <PlusIcon aria-hidden />
          {t("rubrics.addLevel")}
        </Button>
        {invalid && <FieldError>{t("rubrics.criterionBad")}</FieldError>}
      </CardContent>
    </Card>
  );
}
