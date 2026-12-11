import { PaperclipIcon, XIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Attachment } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { fileSize } from "../file-size.ts";

/** A reply's files with their sizes; with `onRemove`, each can be taken off before posting. */
export function AttachmentList({
  files,
  onRemove,
}: {
  files: Attachment[];
  onRemove?: (i: number) => void;
}) {
  const { t, i18n } = useTranslation();
  if (files.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {files.map((f, i) => (
        <li
          key={`${f.name}-${i}`}
          className="flex items-center gap-1.5 rounded-lg border bg-muted px-2 py-1 text-sm"
        >
          <PaperclipIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <bdi className="max-w-48 truncate">{f.name}</bdi>
          <span className="text-muted-foreground">{fileSize(f.size, i18n.language)}</span>
          {onRemove && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("discussions.removeFile", { name: f.name })}
              onClick={() => onRemove(i)}
            >
              <XIcon aria-hidden />
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
