import { useTranslation } from "react-i18next";
import { ProjectLabel, type Project } from "@school-os/contract";
import { Checkbox } from "@school-os/ui/components/checkbox";

export function LabelChips({ labels }: { labels: Project["labels"] }) {
  const { t } = useTranslation();
  if (labels.length === 0) return null;
  return (
    <ul aria-label={t("projects.labels")} className="flex flex-wrap gap-1">
      {labels.map((l) => (
        // Labels are categories, so they stay neutral (docs/design-system.md).
        <li key={l} className="rounded-sm border px-1.5 text-xs font-medium">
          {t(`projects.label.${l}`)}
        </li>
      ))}
    </ul>
  );
}

export function LabelPicker({
  value,
  onChange,
}: {
  value: ProjectLabel[];
  onChange: (labels: ProjectLabel[]) => void;
}) {
  const { t } = useTranslation();
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1.5 text-sm font-medium">{t("projects.labels")}</legend>
      {ProjectLabel.options.map((key) => (
        <label key={key} className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={value.includes(key)}
            onCheckedChange={(checked) =>
              onChange(checked ? [...value, key] : value.filter((l) => l !== key))
            }
          />
          <span className="font-medium">{t(`projects.label.${key}`)}</span>
        </label>
      ))}
    </fieldset>
  );
}
