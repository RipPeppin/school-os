import { useId, useState } from "react";
import { Button } from "@school-os/ui/components/button";
import { Field, FieldLabel } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Modal, useText } from "./parts.tsx";
import { schoolLink } from "./rich-text.tsx";

export function InsertLink({
  initial,
  label,
  insert,
  close,
}: {
  initial: string;
  label: string;
  insert: (value: string) => void;
  close: () => void;
}) {
  const t = useText();
  const id = useId();
  const [href, update] = useState(initial);
  const [title, rename] = useState(label);
  const school = schoolLink(href);
  const url = URL.parse(href);
  const safe =
    url &&
    (url.protocol === "http:" || url.protocol === "https:") &&
    !url.username &&
    !url.password &&
    (url.origin !== location.origin || school);
  const add = (card: boolean) => {
    if (!url || !safe) return;
    const text = (title.trim() || (school ? t("linkModerator") : url.hostname)).replace(
      /[[\]\n]/gu,
      " ",
    );
    const path = (school ?? url.href).replaceAll("(", "%28").replaceAll(")", "%29");
    insert("[" + text + "](" + path + (card ? ' "card"' : "") + ") ");
    close();
  };
  return (
    <Modal title={initial ? t("schoolLink") : t("insertLink")} close={close}>
      {!initial && (
        <Field>
          <FieldLabel htmlFor={id}>{t("webAddress")}</FieldLabel>
          <Input
            id={id}
            dir="ltr"
            type="url"
            value={href}
            onChange={(e) => update(e.target.value)}
          />
        </Field>
      )}
      {href && !safe && <ErrorText>{t("badAddress")}</ErrorText>}
      <Field>
        <FieldLabel htmlFor={id + "-title"}>{t("linkText")}</FieldLabel>
        <Input
          id={id + "-title"}
          dir="auto"
          value={title}
          maxLength={160}
          placeholder={school ? t("linkModerator") : url?.hostname}
          onChange={(e) => rename(e.target.value)}
        />
      </Field>
      {school && <p className="text-sm text-muted-foreground">{t("checkAccess")}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {initial && (
          <Button
            variant="outline"
            onClick={() => {
              insert(initial);
              close();
            }}
          >
            {t("asPlain")}
          </Button>
        )}
        {school && (
          <Button variant="outline" onClick={() => add(true)}>
            {t("asCard")}
          </Button>
        )}
        <Button disabled={!safe} onClick={() => add(false)}>
          {school ? t("asInline") : t("insertLink")}
        </Button>
      </div>
    </Modal>
  );
}
