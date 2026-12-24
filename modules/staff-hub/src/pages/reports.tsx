import { useId, useState } from "react";
import { Button } from "@school-os/ui/components/button";
import { Field, FieldLabel } from "@school-os/ui/components/field";
import { Textarea } from "@school-os/ui/components/textarea";
import { toast } from "@school-os/ui/components/toast";
import { useInspect, useReports, useReview } from "../hooks.ts";
import { Choice, Failure, Loading, Modal, useHub } from "./parts.tsx";

type Report = NonNullable<ReturnType<typeof useReports>["data"]>["items"][number];

function Review({ report: r, close }: { report: Report; close: () => void }) {
  const { t, d, name, dateOf, time } = useHub();
  const [reason, write] = useState("");
  const [decision, choose] = useState<"redact" | "dismiss" | "hold" | "release" | null>(null);
  const inspect = useInspect();
  const review = useReview();
  const id = useId();
  const open = (purpose: "review" | "export") =>
    inspect.mutate(
      { messageId: r.messageId, reportId: r.id, reason, purpose },
      {
        onSuccess: (record) => {
          if (purpose === "export") {
            const data = JSON.stringify(
              { report: r.id, messageId: r.messageId, ...record },
              null,
              2,
            );
            const url = URL.createObjectURL(new Blob([data], { type: "application/json" }));
            const link = document.createElement("a");
            link.href = url;
            link.download = "message-" + r.id + ".json";
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            inspect.reset();
          }
          write("");
        },
      },
    );
  const data = inspect.data;
  const disabled = reason.trim().length < 3 || inspect.isPending || review.isPending;
  const options = [
    ...(!r.reviewed ? ["dismiss" as const] : []),
    ...(!r.reviewed && d.canRedact ? ["redact" as const] : []),
    ...(d.canConfigure && (!r.reviewed || r.held)
      ? [r.held ? ("release" as const) : ("hold" as const)]
      : []),
  ];
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <p>
        {t("caseId", { id: r.id.slice(0, 8) })} · {dateOf(r.reportedAt)} {time(r.reportedAt)}
      </p>
      {r.held && <p className="font-semibold">{t("held")}</p>}
      {r.reviewed && !r.held && <p>{t("reviewedInfo")}</p>}
      {!data ? (
        <p className="text-muted-foreground">{t("reviewReason")}</p>
      ) : (
        <>
          {data.concern && (
            <>
              <h3 className="font-medium">{t("concern")}</h3>
              <p dir="auto" className="wrap-anywhere">
                {data.concern}
              </p>
            </>
          )}
          <h3 className="font-medium">
            {name(data.authorId)} · {dateOf(data.sentAt)} {time(data.sentAt)}
          </h3>
          {data.body && (
            <p className="rounded-md bg-muted p-3 whitespace-pre-wrap wrap-anywhere" dir="auto">
              {data.body}
            </p>
          )}
          {data.poll && (
            <p dir="auto" className="wrap-anywhere">
              {data.poll.question} · {data.poll.options.join(" · ")}
            </p>
          )}
          {data.files.map((file, index) => (
            <p key={index} className="wrap-anywhere">
              <bdi>{file.name}</bdi> <bdi>{file.caption}</bdi>
            </p>
          ))}
          {!!data.reactions.length && (
            <details>
              <summary className="cursor-pointer">{t("reportReactions")}</summary>
              {data.reactions.map(({ personId, emoji }) => (
                <p key={personId + emoji}>
                  <bdi>{name(personId)}</bdi> {emoji}
                </p>
              ))}
            </details>
          )}
          {data.revisions.length > 0 && (
            <details>
              <summary className="cursor-pointer">{t("earlierVersions")}</summary>
              {data.revisions.map((v, i) => (
                <div className="my-2" key={i}>
                  <time className="text-xs text-muted-foreground">
                    {dateOf(v.at)} {time(v.at)}
                  </time>
                  <p dir="auto" className="whitespace-pre-wrap wrap-anywhere">
                    {v.body}
                  </p>
                </div>
              ))}
            </details>
          )}
          {options.length > 0 && (
            <Choice
              label={t("outcome")}
              value={decision ?? ""}
              set={(next) => choose(next || null)}
              options={[
                { value: "" as const, label: t("choose") },
                ...options.map((value) => ({ value, label: t(value) })),
              ]}
            />
          )}
        </>
      )}
      <Field>
        <FieldLabel htmlFor={id}>{t("reason")}</FieldLabel>
        <Textarea
          id={id}
          dir="auto"
          value={reason}
          maxLength={500}
          onChange={(e) => write(e.target.value)}
        />
      </Field>
      <Failure error={inspect.error ?? review.error} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={close}>
          {t("back")}
        </Button>
        {d.canExport && (
          <Button variant="outline" disabled={disabled} onClick={() => open("export")}>
            {t("export")}
          </Button>
        )}
        {!data && (!r.reviewed || r.held) && (
          <Button disabled={disabled} onClick={() => open("review")}>
            {t("inspect")}
          </Button>
        )}
        {data && options.length > 0 && (
          <Button
            variant={decision === "redact" ? "danger" : "default"}
            disabled={disabled || !decision}
            onClick={() => {
              if (decision)
                review.mutate(
                  { reportId: r.id, decision, reason },
                  {
                    onSuccess: () => {
                      toast.add({ title: t("done"), type: "success" });
                      close();
                    },
                  },
                );
            }}
          >
            {t("applyDecision")}
          </Button>
        )}
      </div>
    </div>
  );
}

export function Reports({ close }: { close: () => void }) {
  const { t, dateOf, time } = useHub();
  const [selected, pick] = useState<string | null>(null);
  const [pages, change] = useState<Report[]>([]);
  const q = useReports(pages.at(-1));
  const last = q.data?.items.at(-1);
  const found = q.data?.items.find((r) => r.id === selected);
  return (
    <Modal title={t("review")} close={close}>
      {q.isPending ? (
        <Loading />
      ) : !q.data ? (
        <Failure error={q.error} retry={q.refetch} />
      ) : found ? (
        <Review report={found} close={() => pick(null)} />
      ) : !q.data.items.length ? (
        <p>{t("noReports")}</p>
      ) : (
        <ul className="divide-y">
          {q.data.items.map((r) => (
            <li key={r.id}>
              <Button
                variant="ghost"
                className="h-auto w-full flex-col items-start gap-1 py-3 text-start whitespace-normal"
                onClick={() => pick(r.id)}
              >
                <span>
                  {r.reviewed ? t("reviewed") : t("waitingReview")} · {dateOf(r.reportedAt)}{" "}
                  {time(r.reportedAt)} {r.held && t("held")}
                </span>
                <span className="text-muted-foreground">
                  {t("caseId", { id: r.id.slice(0, 8) })}
                </span>
              </Button>
            </li>
          ))}
        </ul>
      )}
      {!found && pages.length > 0 && (
        <Button variant="outline" onClick={() => change(pages.slice(0, -1))}>
          {t("latestCases")}
        </Button>
      )}
      {!found && q.data?.more && last && (
        <Button variant="outline" onClick={() => change([...pages, last])}>
          {t("earlierCases")}
        </Button>
      )}
    </Modal>
  );
}
