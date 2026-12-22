import { errorKind, hasRole } from "@school-os/contract";
import { useTranslation } from "react-i18next";
import { PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";

import { useAnnouncements, useMe } from "../hooks.ts";
import { Attention } from "./attention.tsx";

/**
 * Today's emergency alerts, first on a staff Home as families have them on theirs (issue 734).
 * Only alerts: another urgent notice stays in the announcements. A staff member who is also a
 * parent gets the alerts sent only to families too. Nothing shows on a day without one.
 */
export function StaffAlerts({ except }: { except?: string | undefined }) {
  const { t } = useTranslation();
  const me = useMe();
  const notices = useAnnouncements();
  if (notices.isLoadingError)
    return (
      <PageSection title={t("home.emergencyAlerts")}>
        <QueryError kind={errorKind(notices.error)} onRetry={notices.refetch} />
      </PageSection>
    );
  if (!notices.data) return null;
  const parent = hasRole(me.person, "parent");
  const alerts = notices.data.filter(
    (a) =>
      a.urgent &&
      (a.alertTo === "familiesAndStaff" || (a.alertTo === "families" && parent)) &&
      a.publishedAt.startsWith(me.today) &&
      a.id !== except,
  );
  if (alerts.length === 0) return null;
  return (
    <PageSection title={t("home.emergencyAlerts")} description={t("home.emergencyAlertsHelp")}>
      <Attention
        items={alerts.map((a) => ({ id: a.id, tone: "urgent", title: a.title, detail: a.body }))}
      />
    </PageSection>
  );
}
