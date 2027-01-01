import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  PHONE_FULL,
} from "@school-os/ui/components/dialog";

export function MessageAudience({
  trigger,
  onFamily,
  onStaff,
  onClose,
}: {
  trigger: RefObject<HTMLButtonElement | null>;
  onFamily: (() => void) | undefined;
  onStaff: (() => void) | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={PHONE_FULL} finalFocus={() => trigger.current}>
        <DialogHeader>
          <DialogTitle className="pe-8">{t("common.messageAudience.title")}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          {(
            [
              ["family", onFamily],
              ["staff", onStaff],
            ] as const
          ).map(([audience, choose]) => (
            <Button
              key={audience}
              variant="outline"
              className="h-auto min-h-12 flex-col items-start gap-1 whitespace-normal py-3 text-start"
              disabled={!choose}
              onClick={choose}
            >
              {t(`common.messageAudience.${audience}`)}
              <span className="font-normal text-muted-foreground">
                {choose
                  ? t(`common.messageAudience.${audience}Hint`)
                  : t("common.messageAudience.unavailable")}
              </span>
            </Button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
