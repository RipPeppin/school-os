import { useId } from "react";
import type { RoleScope, SectionId } from "@school-os/contract";
import { FieldLegend, FieldSet } from "@school-os/ui/components/field";
import { Mistake } from "@school-os/ui/components/form";
import { useTranslation } from "react-i18next";

import { useFormat } from "../format.ts";
import type { RoleSection } from "../role-text.ts";

/** A scope while it is being chosen: each kind keeps its picks, so switching back loses nothing. */
export type ScopeDraft = {
  kind: RoleScope["kind"];
  gradeLevels: number[];
  sectionIds: SectionId[];
};

export const draftOf = (scope: RoleScope = { kind: "school" }): ScopeDraft => ({
  kind: scope.kind,
  gradeLevels: scope.kind === "grades" ? scope.gradeLevels : [],
  sectionIds: scope.kind === "classes" ? scope.sectionIds : [],
});

/** The scope, or which pick is missing. */
export function finishScope({ kind, gradeLevels, sectionIds }: ScopeDraft) {
  if (kind === "school") return { scope: { kind } satisfies RoleScope };
  if (kind === "grades")
    return gradeLevels.length > 0
      ? { scope: { kind, gradeLevels } satisfies RoleScope }
      : { missing: "permissions.pickGrade" as const };
  return sectionIds.length > 0
    ? { scope: { kind, sectionIds } satisfies RoleScope }
    : { missing: "permissions.pickClass" as const };
}

/** Where a role counts: the whole school, some grades or some classes. */
export function ScopePicker({
  legend,
  draft,
  sections,
  mistake,
  onChange,
}: {
  legend: string;
  draft: ScopeDraft;
  sections: RoleSection[];
  /** What is still to pick, said in the list it belongs to. */
  mistake?: string | undefined;
  onChange: (draft: ScopeDraft) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Radios
        legend={legend}
        options={(["school", "grades", "classes"] as const).map((k) => ({
          value: k,
          label: t(`permissions.where_${k}`),
        }))}
        chosen={draft.kind}
        onChange={(kind) => onChange({ ...draft, kind })}
      />
      {draft.kind === "grades" && (
        <GradeChoices
          sections={sections}
          mistake={mistake}
          chosen={draft.gradeLevels}
          onChange={(gradeLevels) => onChange({ ...draft, gradeLevels })}
        />
      )}
      {draft.kind === "classes" && (
        <Choices
          legend={t("permissions.classes")}
          mistake={mistake}
          options={sections.map((s) => ({ value: s.id, label: s.courseName, detail: s.room }))}
          chosen={draft.sectionIds}
          onChange={(sectionIds) => onChange({ ...draft, sectionIds })}
        />
      )}
    </>
  );
}

export function GradeChoices({
  sections,
  chosen,
  mistake,
  onChange,
}: {
  sections: RoleSection[];
  chosen: number[];
  mistake?: string | undefined;
  onChange: (chosen: number[]) => void;
}) {
  const { t } = useTranslation();
  const { gradeName } = useFormat();
  return (
    <Choices
      legend={t("permissions.grades")}
      options={[...new Set(sections.map((s) => s.gradeLevel))].map((g) => ({
        value: g,
        label: gradeName(g),
      }))}
      chosen={chosen}
      mistake={mistake}
      onChange={onChange}
    />
  );
}

export function Radios<T extends string>({
  legend,
  options,
  chosen,
  onChange,
}: {
  legend: string;
  options: { value: T; label: string }[];
  chosen: T;
  onChange: (chosen: T) => void;
}) {
  const name = useId();
  return (
    <FieldSet>
      <FieldLegend variant="label">{legend}</FieldLegend>
      {options.map(({ value, label }) => (
        <label key={value} className="flex min-h-6 items-center gap-3">
          <input
            type="radio"
            name={name}
            className="size-4 accent-primary"
            checked={chosen === value}
            onChange={() => onChange(value)}
          />
          {label}
        </label>
      ))}
    </FieldSet>
  );
}

export function Choices<T extends string | number>({
  legend,
  options,
  chosen,
  mistake,
  onChange,
}: {
  legend: string;
  options: { value: T; label: string; detail?: string }[];
  chosen: T[];
  mistake?: string | undefined;
  onChange: (chosen: T[]) => void;
}) {
  const mistakeId = useId();
  return (
    <FieldSet>
      <FieldLegend variant="label">{legend}</FieldLegend>
      <div className="grid max-h-56 gap-2 overflow-y-auto rounded-lg border p-3 sm:grid-cols-2">
        {options.map(({ value, label, detail }) => (
          <label key={value} className="flex min-h-6 items-start gap-3">
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 accent-primary"
              checked={chosen.includes(value)}
              aria-describedby={mistake ? mistakeId : undefined}
              onChange={(e) =>
                onChange(e.target.checked ? [...chosen, value] : chosen.filter((c) => c !== value))
              }
            />
            <span>
              <bdi>{label}</bdi>
              {detail && <span className="block text-muted-foreground">{detail}</span>}
            </span>
          </label>
        ))}
      </div>
      {mistake && <Mistake id={mistakeId}>{mistake}</Mistake>}
    </FieldSet>
  );
}
