import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SURVEY_MIN_GROUP, type SurveyRules } from "@school-os/contract";
import { statusIcon } from "@school-os/ui/lib/icons";
import { Button } from "@school-os/ui/components/button";
import { Checkbox } from "@school-os/ui/components/checkbox";
import { ErrorText } from "@school-os/ui/components/error-text";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { PageSection } from "@school-os/ui/components/page";
import { gradeName } from "@school-os/ui/lib/format";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";

import { useSetSurveyRules } from "../hooks.ts";

const ANY = "any";

/** The principal's rules for every survey the school sends (issue 516). */
export function SurveyRulesSection({ saved }: { saved: SurveyRules }) {
  const { t } = useTranslation();
  const save = useSetSurveyRules();
  const [youngest, setYoungest] = useState(saved.youngestGrade);
  const [minGroup, setMinGroup] = useState(String(saved.minGroup));
  const [namedStudents, setNamedStudents] = useState(saved.namedStudents);
  const [done, setDone] = useState(false);
  const draft = { youngestGrade: youngest, minGroup: Number(minGroup), namedStudents };
  const changed = JSON.stringify(draft) !== JSON.stringify(saved);
  const items = [
    { value: ANY, label: t("surveys.rules.anyGrade") },
    ...Array.from({ length: 13 }, (_, g) => ({ value: String(g), label: gradeName(g) })),
  ];
  return (
    <PageSection title={t("surveys.rules.title")} description={t("surveys.rules.description")}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!save.isPending) save.mutate(draft, { onSuccess: () => setDone(true) });
        }}
      >
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="survey-youngest">{t("surveys.rules.youngest")}</FieldLabel>
            <Select
              items={items}
              value={youngest === null ? ANY : String(youngest)}
              onValueChange={(v) => {
                setDone(false);
                setYoungest(typeof v === "string" && v !== ANY ? Number(v) : null);
              }}
            >
              <SelectTrigger id="survey-youngest" className="max-w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {items.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription>{t("surveys.rules.youngestHelp")}</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="survey-min-group">{t("surveys.rules.minGroup")}</FieldLabel>
            <Input
              id="survey-min-group"
              type="number"
              required
              min={SURVEY_MIN_GROUP}
              max={100}
              className="max-w-24"
              value={minGroup}
              onChange={(e) => {
                setDone(false);
                setMinGroup(e.target.value);
              }}
            />
            <FieldDescription>
              {t("surveys.rules.minGroupHelp", { min: SURVEY_MIN_GROUP })}
            </FieldDescription>
          </Field>
          <Field orientation="horizontal">
            <Checkbox
              id="survey-named-students"
              aria-describedby="survey-named-students-help"
              checked={namedStudents}
              onCheckedChange={(on) => {
                setDone(false);
                setNamedStudents(on);
              }}
            />
            <FieldContent>
              <FieldLabel htmlFor="survey-named-students">
                {t("surveys.rules.namedStudents")}
              </FieldLabel>
              <FieldDescription id="survey-named-students-help">
                {t("surveys.rules.namedStudentsHelp")}
              </FieldDescription>
            </FieldContent>
          </Field>
          {changed && (
            <Button type="submit" className="self-start" loading={save.isPending}>
              {t("surveys.rules.save")}
            </Button>
          )}
          <div aria-live="polite" className="text-sm empty:hidden">
            {done && !changed && (
              <p>
                <statusIcon.done className="me-1 inline size-4 text-muted-foreground" aria-hidden />
                {t("surveys.rules.saved")}
              </p>
            )}
            {save.isError && <ErrorText>{t("surveys.notSaved")}</ErrorText>}
          </div>
        </FieldGroup>
      </form>
    </PageSection>
  );
}
