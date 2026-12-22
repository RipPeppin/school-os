import { useState } from "react";
import { CheckIcon, XIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { nickname, errorKind, type NameTarget } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@school-os/ui/components/dialog";
import { Input } from "@school-os/ui/components/input";
import { Field, FieldLabel } from "@school-os/ui/components/field";
import { statusIcon } from "@school-os/ui/lib/icons";
import { useNicknames } from "../core/hooks.ts";

export type Naming = { target: NameTarget; title: string };
export function Nicknames({ record, onClose }: { record: Naming; onClose: () => void }) {
  const { t } = useTranslation();
  const { target, title } = record;
  const { names, change } = useNicknames(target);
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  const failure = names.error ?? change.error;
  const error = failure && errorKind(failure);
  const blocked = change.isPending || names.isFetching;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("palette.editNames", { name: title })}</DialogTitle>
          <DialogDescription>{t("palette.nameHint")}</DialogDescription>
        </DialogHeader>
        {names.isPending && <output>{t("common.loading")}</output>}
        {names.isSuccess && (
          <>
            <ul className="max-h-48 space-y-2 overflow-y-auto empty:hidden">
              {names.data.map((row) => (
                <li key={row.id} className="flex items-center gap-2">
                  <div className="min-w-0 flex-1 text-sm">
                    <bdi className="wrap-anywhere font-medium">{row.name}</bdi>
                    <p className="text-xs text-muted-foreground">
                      {t(row.approved ? "palette.approvedName" : "palette.pendingName")}
                    </p>
                  </div>
                  {!row.approved && (
                    <Button
                      size="icon"
                      variant="outline"
                      aria-label={t("palette.approveName", { name: row.name })}
                      disabled={blocked}
                      onClick={() => change.mutate({ kind: "approve", id: row.id })}
                    >
                      <CheckIcon />
                    </Button>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={t("palette.removeName", { name: row.name })}
                    disabled={blocked}
                    onClick={() => change.mutate({ kind: "revoke", id: row.id })}
                  >
                    <XIcon />
                  </Button>
                </li>
              ))}
            </ul>
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = nickname.safeParse(value);
                setInvalid(!parsed.success);
                if (parsed.success && !blocked)
                  change.mutate(
                    { kind: "add", target, name: parsed.data },
                    { onSuccess: () => setValue("") },
                  );
              }}
            >
              <Field>
                <FieldLabel htmlFor="school-nickname">{t("palette.nameLabel")}</FieldLabel>
                <Input
                  id="school-nickname"
                  dir="auto"
                  autoComplete="off"
                  value={value}
                  readOnly={blocked}
                  maxLength={80}
                  aria-invalid={invalid}
                  onChange={(e) => {
                    setInvalid(false);
                    setValue(e.target.value);
                    change.reset();
                  }}
                />
              </Field>
              <Button type="submit" disabled={blocked || !value.trim()}>
                {t("palette.addName")}
              </Button>
            </form>
          </>
        )}
        {invalid || error ? (
          <p role="alert" className="text-sm text-destructive">
            {invalid
              ? t("palette.invalidName")
              : error === "conflict"
                ? t("palette.duplicateName")
                : error && t(`errors.${error}`)}
          </p>
        ) : (
          change.isSuccess && (
            <output className="text-sm text-muted-foreground">
              <statusIcon.done className="me-1 inline size-4 text-muted-foreground" aria-hidden />
              {t("palette.nameSaved")}
            </output>
          )
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
