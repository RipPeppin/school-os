import { holds, PrintSettings } from "@school-os/contract";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Checkbox } from "@school-os/ui/components/checkbox";
import { Field, FieldLabel } from "@school-os/ui/components/field";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import { toast } from "@school-os/ui/components/toast";
import { useMe, useSetPrintSettings } from "../hooks.ts";

/** The school's own settings (issue 672): for now, how its printouts look. Each change saves at once. */
export function SchoolSettingsPage() {
  const { t } = useTranslation();
  const me = useMe();
  if (!holds(me.person, "changeSchoolSettings"))
    return (
      <Page width="narrow">
        <PageHeader title={t("schoolSettings.title")} />
        <p className="text-muted-foreground">{t("schoolSettings.notAllowed")}</p>
      </Page>
    );
  return (
    <Page width="narrow">
      <PageHeader title={t("schoolSettings.title")} description={t("schoolSettings.description")} />
      <PrintSection settings={me.school.print} />
    </Page>
  );
}

function PrintSection({ settings }: { settings: PrintSettings }) {
  const { t } = useTranslation();
  const id = useId();
  const save = useSetPrintSettings();
  const change = (next: Partial<PrintSettings>) =>
    save.mutate(
      { ...settings, ...next },
      {
        onSuccess: () => toast.success(t("schoolSettings.saved")),
        onError: () => toast.error(t("schoolSettings.failed")),
      },
    );
  const papers = PrintSettings.shape.paperSize.options.map((value) => ({
    value,
    label: t(`schoolSettings.paper.${value}`),
  }));
  return (
    <PageSection title={t("schoolSettings.print.title")}>
      <div className="flex flex-col gap-6">
        <Field>
          <FieldLabel htmlFor={`${id}-paper`}>{t("schoolSettings.print.paperSize")}</FieldLabel>
          <Select
            items={papers}
            value={settings.paperSize}
            disabled={save.isPending}
            onValueChange={(v) => {
              const paperSize = PrintSettings.shape.paperSize.safeParse(v);
              if (paperSize.success) change({ paperSize: paperSize.data });
            }}
          >
            <SelectTrigger id={`${id}-paper`} className="w-full sm:w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {papers.map((p) => (
                <SelectItem key={p.value} value={p.value}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <div className="flex items-start gap-2 text-sm">
          <Checkbox
            id={`${id}-confidential`}
            aria-describedby={`${id}-confidential-help`}
            checked={settings.confidentialLine}
            disabled={save.isPending}
            onCheckedChange={(on) => change({ confidentialLine: on })}
          />
          <div>
            <label htmlFor={`${id}-confidential`} className="font-medium">
              {t("schoolSettings.print.confidentialLine")}
            </label>
            <p id={`${id}-confidential-help`} className="text-muted-foreground">
              {t("schoolSettings.print.confidentialHelp")}
            </p>
          </div>
        </div>
      </div>
    </PageSection>
  );
}
