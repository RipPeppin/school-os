import { AlertTemplate, SMS_COST_PER_SEGMENT, smsSegments, type Alert } from "@school-os/contract";
import { errorKind, holds } from "@school-os/contract";
import { Link, useBlocker } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Alert as Callout, AlertDescription, AlertTitle } from "@school-os/ui/components/alert";
import { Button, buttonVariants } from "@school-os/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@school-os/ui/components/field";
import { Page, PageHeader, PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { Textarea } from "@school-os/ui/components/textarea";
import { toast } from "@school-os/ui/components/toast";
import { Badge } from "@school-os/ui/components/badge";
import { ToggleGroup, ToggleGroupItem } from "@school-os/ui/components/toggle-group";
import { messageIcon, statusIcon } from "@school-os/ui/lib/icons";

import { useFormat } from "../format.ts";
import { alertStartedAt, forgetAlerts, useUnansweredAlerts } from "../alert-marker.ts";
import {
  surelyNotSent,
  useAlertAudience,
  useAlertBeingSent,
  useMe,
  useSendAlert,
} from "../hooks.ts";

type Lang = "en" | "ar";

/**
 * Emergency texts to every family (#23). Write, check who it reaches and what it
 * costs, send, then see who it didn't reach so the office can phone them.
 */
export function EmergencyAlertsPage(search: { template?: AlertTemplate | undefined }) {
  const { t, i18n } = useTranslation();
  const { shortDate, time } = useFormat();
  const me = useMe();
  const allowed = holds(me.person, "sendAlerts");
  const audience = useAlertAudience(allowed);
  const send = useSendAlert();
  const beingSent = useAlertBeingSent(me.person.id);
  const [template, setTemplate] = useState<AlertTemplate>(search.template ?? "closure");
  const [lang, setLang] = useState<Lang>(i18n.language === "ar" ? "ar" : "en");
  const textFor = (tpl: AlertTemplate, l: Lang) =>
    tpl === "custom" ? "" : t(`alerts.text.${tpl}`, { lng: l, school: me.school.shortName });
  const [message, setMessage] = useState(() => textFor(template, lang));
  const [step, setStep] = useState<"write" | "confirm" | "sent">("write");
  const [sent, setSent] = useState<Alert>();
  // Every alert to families without a definite answer is warned about until the person has checked,
  // except the one this page is waiting for. `send` still knows a lost one that another tab removed.
  const waiting = send.isPending && !send.variables.test;
  const own = send.context;
  const unanswered = useUnansweredAlerts(me.school.id).filter((entry) => entry !== own);
  if (own && send.isError && !surelyNotSent(send.error)) unanswered.push(own);
  const latest = unanswered.toSorted().at(-1);
  const startedAt = latest && alertStartedAt(me.school.id, latest);
  // One was hidden and the next is shown: said in words, as both may have started in the same minute.
  const [another, setAnother] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const warningBox = useRef<HTMLDivElement>(null);
  // isPending lags a render, so a double-click would text every family twice; this flag doesn't.
  const sending = useRef(false);
  // The browser asks before a reload or a closed tab loses the answer; other screens stay open to visit.
  useBlocker({
    shouldBlockFn: () => false,
    enableBeforeUnload: true,
    disabled: beingSent !== "alert",
  });

  if (!allowed)
    return (
      <Page width="narrow">
        <PageHeader title={t("alerts.title")} />
        <p className="text-muted-foreground">{t("alerts.notAllowed")}</p>
      </Page>
    );

  const choose = (tpl: AlertTemplate, l: Lang) => {
    setTemplate(tpl);
    setLang(l);
    setMessage(textFor(tpl, l));
  };
  const sms = smsSegments(message);
  const phones = audience.data?.phones ?? 0;
  const sendable = phones - (audience.data?.optedOut ?? 0);
  const cost = (sendable * sms.segments * SMS_COST_PER_SEGMENT).toLocaleString(i18n.language, {
    style: "currency",
    currency: "USD",
  });

  const refusal = (error: unknown) =>
    t(errorKind(error) === "smsNotSetUp" ? "errors.smsNotSetUp" : "alerts.failed");
  const onSettled = () => {
    sending.current = false;
  };
  const sendTest = () => {
    if (sending.current) return;
    sending.current = true;
    send.mutate(
      { template, message, test: true },
      {
        onSuccess: () => toast.add({ title: t("alerts.testSent") }),
        onError: (error) =>
          toast.add({
            title: !surelyNotSent(error)
              ? t("alerts.testUnsure")
              : startedAt
                ? t("alerts.testNotSent")
                : refusal(error),
            type: "error",
          }),
        onSettled,
      },
    );
  };
  const sendAll = () => {
    if (sending.current) return;
    sending.current = true;
    send.mutate(
      { template, message, test: false },
      {
        onSuccess: (alert) => {
          setSent(alert);
          setStep("sent");
        },
        onSettled,
      },
    );
  };

  // Not a failed test's error, which its toast told.
  const refused = send.isError && !send.variables.test && surelyNotSent(send.error);
  const warning = startedAt && (
    <div ref={warningBox} tabIndex={-1} className="flex flex-col items-start gap-3 outline-none">
      {/* A new element for each alert, so screen readers announce the next one. */}
      <ErrorText key={latest}>
        {another && `${t("alerts.another")} `}
        {refused && `${t("alerts.tryNotSent")} `}
        {t("alerts.unsure", { date: shortDate(startedAt), time: time(startedAt) })}
      </ErrorText>
      {/* Not while an alert this page can't hear from is still going out. */}
      {(waiting || beingSent !== "alert") && (
        <Button
          // A press begun on one alert's button can't end on the next one's.
          key={`hide-${latest}`}
          variant="outline"
          onClick={(event) => {
            if (event.detail > 1) return; // A double-click would hide the next one unread.
            const more = unanswered.length > 1;
            forgetAlerts(me.person.id, [latest]);
            if (latest === own) send.reset();
            setAnother(more);
            // Off the button, so a held Enter key doesn't hide the next one; it goes with the last.
            (more ? warningBox : body).current?.focus();
          }}
        >
          {t("alerts.checked")}
        </Button>
      )}
    </div>
  );
  const progress = <output className="empty:sr-only">{waiting && t("alerts.stillSending")}</output>;

  if (step === "sent" && sent)
    return (
      <Page ref={body} tabIndex={-1} width="narrow" className="outline-none">
        <PageHeader
          title={t("alerts.reportTitle")}
          description={t("alerts.sentAt", { time: time(sent.sentAt) })}
        />
        {warning}
        <Report alert={sent} />
        {sent.template !== "allClear" && (
          <Callout>
            <AlertTitle>{t("alerts.allClearReminder")}</AlertTitle>
            <AlertDescription>
              <p>{t("alerts.allClearHelp")}</p>
              <Button
                className="mt-3"
                variant="outline"
                onClick={() => {
                  choose("allClear", lang);
                  send.reset();
                  setStep("write");
                }}
              >
                {t("alerts.writeAllClear")}
              </Button>
            </AlertDescription>
          </Callout>
        )}
      </Page>
    );

  if (step === "confirm")
    return (
      <Page width="narrow">
        <PageHeader title={t("alerts.confirmTitle")} />
        <div ref={body} tabIndex={-1} className="flex flex-col gap-6 outline-none">
          <p className="text-xl font-semibold">
            {t("alerts.confirmReach", {
              phones: sendable,
              families: audience.data?.families ?? 0,
            })}
          </p>
          {audience.data && (
            <p>{t(audience.data.staff ? "alerts.staffSee" : "alerts.staffDont")}</p>
          )}
          <blockquote
            className="rounded-xl border bg-card p-4 whitespace-pre-wrap"
            dir={lang === "ar" ? "rtl" : "ltr"}
            lang={lang}
          >
            {message}
          </blockquote>
          <ul className="flex flex-col gap-1 text-sm">
            <li>{t("alerts.segments", { count: sms.segments })}</li>
            <li>{t("alerts.cost", { cost })}</li>
            <li>{t("alerts.noMobile", { count: audience.data?.noMobile ?? 0 })}</li>
            <li>{t("alerts.optedOut", { count: audience.data?.optedOut ?? 0 })}</li>
          </ul>
          <p className="text-sm text-muted-foreground">{t("alerts.cantRecall")}</p>
          {progress}
          {warning || (refused && <ErrorText>{refusal(send.error)}</ErrorText>)}
          <div className="flex flex-wrap gap-3">
            <Button variant="danger" onClick={sendAll} disabled={!!beingSent}>
              <messageIcon.urgent data-icon="inline-start" />
              {beingSent ? t("alerts.sending") : t("alerts.sendNow", { count: sendable })}
            </Button>
            <Button variant="ghost" onClick={() => setStep("write")} disabled={!!beingSent}>
              {t("alerts.backToEdit")}
            </Button>
          </div>
        </div>
      </Page>
    );

  return (
    <Page width="narrow">
      <PageHeader title={t("alerts.title")} description={t("alerts.description")} />
      <div ref={body} tabIndex={-1} className="flex flex-col gap-6 outline-none">
        <PageSection title={t("alerts.whatHappened")}>
          <ToggleGroup
            aria-label={t("alerts.whatHappened")}
            value={[template]}
            onValueChange={(v: string[]) => {
              const tpl = AlertTemplate.safeParse(v[0]).data;
              if (tpl) choose(tpl, lang);
            }}
            variant="outline"
            className="flex-wrap"
          >
            {AlertTemplate.options.map((tpl) => (
              <ToggleGroupItem key={tpl} value={tpl}>
                {t(`alerts.template.${tpl}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </PageSection>

        <Field>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <FieldLabel htmlFor="alert-message">{t("alerts.message")}</FieldLabel>
            <ToggleGroup
              aria-label={t("alerts.textLanguage")}
              value={[lang]}
              onValueChange={(v: string[]) => {
                const l = v[0];
                if (l === "en" || l === "ar") choose(template, l);
              }}
              variant="outline"
              size="sm"
            >
              <ToggleGroupItem value="en">English</ToggleGroupItem>
              <ToggleGroupItem value="ar">العربية</ToggleGroupItem>
            </ToggleGroup>
          </div>
          <Textarea
            id="alert-message"
            rows={5}
            dir={lang === "ar" ? "rtl" : "ltr"}
            lang={lang}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            aria-describedby="alert-length"
          />
          <FieldDescription id="alert-length" aria-live="polite">
            {t("alerts.length", { length: sms.length, single: sms.single })}{" "}
            {sms.segments > 1 && (
              <Badge variant="warning">{t("alerts.multiPart", { count: sms.segments })}</Badge>
            )}
          </FieldDescription>
        </Field>

        {/* Without the audience the Review button can't open: say why and offer a retry. */}
        {audience.isLoadingError && (
          <QueryError kind={errorKind(audience.error)} onRetry={audience.refetch} />
        )}
        {progress}
        {warning}
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="destructive"
            disabled={!message.trim() || !audience.data}

            onClick={() => setStep("confirm")}
          >
            {t("alerts.review")}
          </Button>
          <Button variant="outline" disabled={!message.trim() || !!beingSent} onClick={sendTest}>
            {t("alerts.sendTest")}
          </Button>
        </div>
      </div>
    </Page>
  );
}

function Report({ alert }: { alert: Alert }) {
  const { t } = useTranslation();
  const r = alert.report;
  const allClear = alert.template === "allClear";
  const stats = [
    ["sent", r.sent],
    ["delivered", r.delivered],
    ["failedCount", r.failed],
    ["optedOutCount", r.optedOut],
    ["noMobileCount", r.noMobile],
  ] as const;
  return (
    <div className="flex flex-col gap-6">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {stats.map(([key, n]) => (
          <div key={key} className="rounded-xl border bg-card p-3">
            <dt className="text-sm text-muted-foreground">{t(`alerts.stat.${key}`)}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{n}</dd>
          </div>
        ))}
      </dl>
      {r.recordFailed && (
        <Callout variant="destructive">
          <statusIcon.destructive aria-hidden />
          <AlertTitle>{t("alerts.notSaved")}</AlertTitle>
          <AlertDescription>
            {t(
              r.delivered === 0
                ? "alerts.noTexts"
                : allClear
                  ? "alerts.textsOutAllClear"
                  : "alerts.textsOut",
            )}{" "}
            {t(allClear ? "alerts.notSavedAllClear" : "alerts.notSavedHelp")}
          </AlertDescription>
        </Callout>
      )}
      {r.noticeFailed ? (
        <Callout variant="destructive">
          <statusIcon.destructive aria-hidden />
          <AlertTitle>{t("alerts.notInApp")}</AlertTitle>
          <AlertDescription>
            {t(r.inApp === "families" ? "alerts.notInAppFamilies" : "alerts.notInAppStaff")}
          </AlertDescription>
        </Callout>
      ) : (
        r.inApp && (
          <p>{t(r.inApp === "familiesAndStaff" ? "alerts.staffSee" : "alerts.staffDont")}</p>
        )
      )}
      <PageSection
        title={t("alerts.notReached", { count: r.notReached.length })}
        description={r.notReached.length ? t("alerts.notReachedHelp") : undefined}
      >
        {r.notReached.length > 0 && (
          <ul className="flex flex-col divide-y rounded-xl border bg-card">
            {r.notReached.map((f) => (
              <li key={f.familyId} className="flex items-center justify-between gap-3 p-3">
                <span>{f.name}</span>
                <span className="text-sm text-muted-foreground">
                  {t(`alerts.reason.${f.reason}`)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </PageSection>
      <Link
        to="/"
        className={buttonVariants({
          variant: "outline",
          className: "self-start",
        })}
      >
        {t("alerts.backHome")}
      </Link>
    </div>
  );
}
