import type { TaggedStandard } from "@school-os/contract";
import { useTranslation } from "react-i18next";
import { Badge } from "@school-os/ui/components/badge";

import type { TickRow } from "../ticked.ts";

/** A standard's code and full wording, both on the side its wording starts from: `dir="auto"` skips a `bdi`. */
export function StandardText({ code, text, retired }: Pick<TickRow, "code" | "text" | "retired">) {
  const { t } = useTranslation();
  return (
    <span dir="auto" className="flex min-w-0 flex-col gap-0.5 text-sm">
      {(code || retired) && (
        <span className="flex flex-wrap items-center gap-2">
          {code && <bdi className="font-semibold break-all">{code}</bdi>}{" "}
          {retired && (
            <bdi>
              <Badge variant="outline">{t("standards.tag.retired")}</Badge>
            </bdi>
          )}
        </span>
      )}{" "}
      <span className="break-words whitespace-pre-line">{text}</span>
    </span>
  );
}

/** The licence or copyright notices of the sets these standards are from, each once. */
export function SetNotices({ standards }: { standards: readonly Pick<TickRow, "notice">[] }) {
  const { t } = useTranslation();
  const notices = [...new Set(standards.flatMap((s) => s.notice ?? []))];
  if (notices.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 text-xs text-muted-foreground">
      <p>{t("standards.notice")}</p>
      {notices.map((notice) => (
        <p key={notice} dir="auto" className="wrap-anywhere whitespace-pre-line">
          {notice}
        </p>
      ))}
    </div>
  );
}

/** The standards on a unit or an assignment, for whoever may read it. */
export function StandardsList({ standards }: { standards: readonly TaggedStandard[] }) {
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-3">
        {standards.map((standard) => (
          <li key={standard.id}>
            <StandardText {...standard} />
          </li>
        ))}
      </ul>
      <SetNotices standards={standards} />
    </div>
  );
}

/** The same list, closed until someone wants it. Nothing at all when there are none. */
export function StandardsDetails({ standards }: { standards: readonly TaggedStandard[] }) {
  const { t } = useTranslation();
  if (standards.length === 0) return null;
  return (
    <details className="rounded-lg border bg-card px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium">
        {t("standards.tag.summary", { count: standards.length })}
      </summary>
      <div className="mt-3">
        <StandardsList standards={standards} />
      </div>
    </details>
  );
}
