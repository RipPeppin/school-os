import { ClosedGrades, errorKind } from "@school-os/contract";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { ErrorText } from "@school-os/ui/components/error-text";
import { FieldLegend, FieldSet } from "@school-os/ui/components/field";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { toast } from "@school-os/ui/components/toast";
import { useClosedGradesSetting, useSetClosedGrades } from "../hooks.ts";

const { rules, scores } = ClosedGrades.shape;

/** What may still change after a grading period closes (issue 893). */
export function ClosedGradesSection() {
  const { t } = useTranslation();
  const setting = useClosedGradesSetting();
  return (
    <PageSection
      title={t("schoolSettings.closed.title")}
      description={t("schoolSettings.closed.help")}
    >
      {setting.data ? (
        <ClosedGradesForm saved={setting.data} />
      ) : setting.isError ? (
        <QueryError kind={errorKind(setting.error)} onRetry={setting.refetch} />
      ) : (
        <ListSkeleton rows={3} />
      )}
    </PageSection>
  );
}

/** The choices that differ from the saved ones. */
const changes = (next: ClosedGrades, saved: ClosedGrades): Partial<ClosedGrades> => ({
  ...(next.rules !== saved.rules && { rules: next.rules }),
  ...(next.scores !== saved.scores && { scores: next.scores }),
});

function ClosedGradesForm({ saved }: { saved: ClosedGrades }) {
  const { t } = useTranslation();
  const save = useSetClosedGrades();
  // Only what this person changed, so a save never puts back someone else's change to the other choice. A
  // choice put back to the saved one is no change, also when a refresh brings a newer saved one later.
  const [picked, setPicked] = useState<Partial<ClosedGrades>>({});
  const next = { ...saved, ...picked };
  const changed = changes(next, saved);
  const pick = (choice: Partial<ClosedGrades>) => setPicked(changes({ ...next, ...choice }, saved));
  const effects = [
    changed.rules && t(`schoolSettings.closed.rulesEffect.${changed.rules}`),
    changed.scores && t(`schoolSettings.closed.scoresEffect.${changed.scores}`),
  ].filter((e) => e !== undefined);
  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (save.isPending) return;
        save.mutate(changed, {
          onSuccess: () => {
            setPicked({});
            toast.success(t("schoolSettings.saved"));
          },
        });
      }}
    >
      <Choice
        legend={t("schoolSettings.closed.rules")}
        value={next.rules}
        options={rules.options.map((value) => ({
          value,
          label: t(`schoolSettings.closed.rulesOption.${value}`),
          help: t(`schoolSettings.closed.rulesHelp.${value}`),
        }))}
        onChange={(value) => pick({ rules: value })}
      />
      <Choice
        legend={t("schoolSettings.closed.scores")}
        value={next.scores}
        options={scores.options.map((value) => ({
          value,
          label: t(`schoolSettings.closed.scoresOption.${value}`),
          help: t(`schoolSettings.closed.scoresHelp.${value}`),
        }))}
        onChange={(value) => pick({ scores: value })}
      />
      {/* Never hidden, so a screen reader hears what saving will do as soon as a choice changes. */}
      <div className="flex flex-col">
        <output className="flex flex-col gap-1 text-sm font-medium not-empty:mb-6">
          {effects.map((effect) => (
            <span key={effect}>{effect}</span>
          ))}
        </output>
        {save.isError && <ErrorText className="mb-4">{t("schoolSettings.failed")}</ErrorText>}
        <Button
          type="submit"
          className="self-start"
          disabled={save.isPending || effects.length === 0}
        >
          {t("schoolSettings.closed.save")}
        </Button>
      </div>
    </form>
  );
}

/** One choice out of a few, each with a line that says what it does. */
function Choice<V extends string>({
  legend,
  value,
  options,
  onChange,
}: {
  legend: string;
  value: V;
  options: { value: V; label: string; help: string }[];
  onChange: (value: V) => void;
}) {
  const id = useId();
  return (
    <FieldSet>
      <FieldLegend variant="label">{legend}</FieldLegend>
      {options.map((o) => (
        <div key={o.value} className="flex min-h-6 items-start gap-3 text-sm">
          <input
            id={`${id}-${o.value}`}
            type="radio"
            name={id}
            className="mt-0.5 size-4 shrink-0 accent-primary"
            checked={value === o.value}
            onChange={() => onChange(o.value)}
            aria-describedby={`${id}-${o.value}-help`}
          />
          <div>
            <label htmlFor={`${id}-${o.value}`} className="font-medium">
              {o.label}
            </label>
            <p id={`${id}-${o.value}-help`} className="text-muted-foreground">
              {o.help}
            </p>
          </div>
        </div>
      ))}
    </FieldSet>
  );
}
