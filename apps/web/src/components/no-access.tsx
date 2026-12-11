import type { Person } from "@school-os/contract";
import { useTranslation } from "react-i18next";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@school-os/ui/components/card";
import { AccountMenu } from "./account-menu.tsx";
import { LanguageSwitch } from "./language-switch.tsx";

/**
 * Shown instead of the app to a signed-in person with no role yet, such as staff a staff import
 * added (issue 284). No menu and no school data: the server refuses them everything but who they are.
 */
export function NoAccess({ person }: { person: Person }) {
  const { t, i18n } = useTranslation();
  return (
    <main dir={i18n.dir()} className="flex min-h-svh items-center justify-center bg-muted p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>
            <h1>{t("noAccess.title")}</h1>
          </CardTitle>
          <CardDescription>{t("noAccess.description")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex justify-end">
            <LanguageSwitch />
          </div>
          <AccountMenu person={person} />
        </CardContent>
      </Card>
    </main>
  );
}
