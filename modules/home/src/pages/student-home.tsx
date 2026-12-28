import type { ModuleManifest } from "@school-os/contract";
import { useTranslation } from "react-i18next";
import { Page, PageHeader } from "@school-os/ui/components/page";
import { firstName, greetingKey, longDate } from "@school-os/ui/lib/format";

import { HomeWidgets } from "../widgets/home-widgets.tsx";
import { LeftNote } from "../widgets/left-note.tsx";
import { useMe } from "../hooks.ts";

/**
 * Grades 6–12. Students told us they don't know what's due or what they missed, so that comes first
 * (issue 770), then the week, then new grades and news.
 */
export function StudentHome({ manifests }: { manifests: readonly ModuleManifest[] }) {
  const { t } = useTranslation();
  const me = useMe();
  return (
    <Page>
      <PageHeader
        title={t(greetingKey(), { name: firstName(me.person) })}
        description={longDate(me.today)}
      />
      {me.students[0]?.left && <LeftNote>{t("home.left.self")}</LeftNote>}
      <HomeWidgets manifests={manifests} home="student" />
    </Page>
  );
}
