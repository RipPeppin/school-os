import { hasRole, wordCount, type Attachment, type RichText } from "@school-os/contract";
import { CheckIcon } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { RichTextEditor } from "@school-os/ui/components/rich-text-editor";
import { EMPTY, useEditorLabels } from "../editor.ts";
import { useMe, useReply } from "../hooks.ts";
import { AttachmentList } from "./attachment-list.tsx";

/** Writes a reply, with files and a word count; students are held to the discussion's minimum. */
export function ReplyBox({
  id,
  parentId,
  minWords,
  label,
  onDone,
}: {
  id: string;
  /** Set for a reply to a reply. */
  parentId?: string;
  minWords: number;
  label: string;
  onDone?: () => void;
}) {
  const { t } = useTranslation();
  const labels = useEditorLabels();
  const me = useMe();
  const reply = useReply();
  const labelId = useId();
  const countId = useId();
  const [body, setBody] = useState<RichText>(EMPTY);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [round, setRound] = useState(0);
  const [tried, setTried] = useState(false);
  const words = wordCount(body);
  // Only students are held to the minimum; a teacher's reply can be any length.
  const isStudent = hasRole(me.data?.person, "student");
  const short = isStudent && words < minWords;
  const empty = words === 0 && files.length === 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (reply.isPending) return;
    setTried(true);
    if (short || empty) return;

    reply.mutate(
      { id, ...(parentId && { parentId }), body, attachments: files },
      {
        onSuccess: () => {
          onDone?.();
          setBody(EMPTY);
          setFiles([]);
          setTried(false);
          setRound((n) => n + 1); // a fresh editor
        },
      },
    );
  };

  const met = minWords > 0 && words >= minWords;

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-2">
      <h3 id={labelId} className={parentId ? "text-sm font-medium" : "font-medium"}>
        {label}
      </h3>
      <RichTextEditor
        key={round}
        labels={labels}
        placeholder={t("discussions.replyPlaceholder")}
        aria-labelledby={labelId}
        aria-describedby={countId}
        aria-invalid={tried && (short || empty)}
        onChange={setBody}
        onAttach={(picked) =>
          setFiles((list) =>
            [
              ...list,
              ...picked.map((f) => ({
                name: f.name,
                size: f.size,
                mimeType: f.type || "application/octet-stream",
              })),
            ].slice(0, 10),
          )
        }
      />
      <AttachmentList
        files={files}
        onRemove={(i) => setFiles((l) => l.filter((_, j) => j !== i))}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p id={countId} className="flex items-center gap-1 text-sm text-muted-foreground">
          {met && <CheckIcon className="size-4 text-success" aria-hidden />}
          {minWords > 0
            ? t(isStudent ? "discussions.countOf" : "discussions.countTeacher", {
                count: words,
                min: minWords,
              })
            : t("discussions.count", { count: words })}
        </p>
        <Button type="submit" disabled={reply.isPending}>
          {t("discussions.post")}
        </Button>
      </div>
      {tried && short && (
        <p role="alert" className="text-sm text-destructive">
          {t("discussions.tooShort", { count: minWords - words })}
        </p>
      )}
      {tried && empty && !short && (
        <p role="alert" className="text-sm text-destructive">
          {t("discussions.empty")}
        </p>
      )}
      {reply.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t("discussions.failed")}
        </p>
      )}
    </form>
  );
}
