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
import { useMe, useSetPrintSettings, useSetStaffAlerts } from "../hooks.ts";

/** The school's own settings (issue 672): its printouts, and who sees emergency alerts. Each change saves at once. */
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
      <AlertSection staffAlerts={me.school.staffAlerts} />
    </Page>
  );
}

function PrintSection({ settings }: { settings: PrintSettings }) {
  const { t } = useTranslation();
  const id = useId();
  const save = useSetPrintSettings();
  const change = (next: Partial<PrintSettings>) =>
    save.mutate(next, {
      onSuccess: () => toast.success(t("schoolSettings.saved")),
      onError: () => toast.error(t("schoolSettings.failed")),
    });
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
        <CheckSetting
          label={t("schoolSettings.print.confidentialLine")}
          help={t("schoolSettings.print.confidentialHelp")}
          checked={settings.confidentialLine}
          disabled={save.isPending}
          onChange={(on) => change({ confidentialLine: on })}
        />
      </div>
    </PageSection>
  );
}

function AlertSection({ staffAlerts }: { staffAlerts: boolean }) {
  const { t } = useTranslation();
  const save = useSetStaffAlerts();
  return (
    <PageSection title={t("schoolSettings.alerts.title")}>
      <CheckSetting
        label={t("schoolSettings.alerts.staff")}
        help={t("schoolSettings.alerts.staffHelp")}
        checked={staffAlerts}
        disabled={save.isPending}
        onChange={(on) =>
          save.mutate(
            { on },
            {
              onSuccess: () => toast.success(t("schoolSettings.saved")),
              onError: () => toast.error(t("schoolSettings.failed")),
            },
          )
        }
      />
    </PageSection>
  );
}

function CheckSetting({
  label,
  help,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  help: string;
  checked: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-start gap-2 text-sm">
      <Checkbox
        id={id}
        aria-describedby={`${id}-help`}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
      <div>
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        <p id={`${id}-help`} className="text-muted-foreground">
          {help}
        </p>
      </div>
    </div>
  );
}
