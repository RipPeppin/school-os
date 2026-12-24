// The notices the server writes itself, in English and Arabic (ADR 0011). Each recipient gets the one
// for their language. A notice says who or what, never private details: messages stay behind sign-in.
import type { NewNotice } from "./notifications.ts";

type Text = { title: string; body: string };
type Named = {
  givenName: string;
  familyName: string;
  arabicGivenName?: string | null;
  arabicName?: string | null;
};

const both = (en: Text, ar: Text) =>
  ({ ...en, translations: { ar } }) satisfies Pick<NewNotice, "title" | "body" | "translations">;
const arGiven = (p: Named) => p.arabicGivenName || p.givenName;
const arFull = (p: Named) => p.arabicName || `${p.givenName} ${p.familyName}`;

/** The start of `threadPath`, by which a notice of a message is known. */
export const THREAD_PATH = "/inbox?c=";
/** The app page that opens one conversation. */
export const threadPath = (threadId: string) => THREAD_PATH + encodeURIComponent(threadId);

export const noticeText = {
  // Never the subject: it can quote private words onto a locked phone (issue 790).
  newMessage: (author: Named) =>
    both(
      {
        title: `New message from ${author.givenName} ${author.familyName}`,
        body: "Sign in to read and reply.",
      },
      {
        title: `رسالة جديدة من ${arFull(author)}`,
        body: "سجّل الدخول لقراءتها والرد عليها.",
      },
    ),
  absent: (student: Named, date: string) =>
    both(
      {
        title: `${student.givenName} was marked absent on ${date}`,
        body: `${student.givenName} ${student.familyName} is marked absent on ${date}. Please tell the office the reason.`,
      },
      {
        title: `سُجّل غياب ${arGiven(student)} يوم ${date}`,
        body: `سُجّل غياب ${arFull(student)} يوم ${date}. يُرجى إبلاغ المكتب بالسبب.`,
      },
    ),
  late: (student: Named, date: string) =>
    both(
      {
        title: `${student.givenName} was marked late on ${date}`,
        body: `${student.givenName} ${student.familyName} arrived late on ${date}.`,
      },
      {
        title: `سُجّل تأخر ${arGiven(student)} يوم ${date}`,
        body: `سُجّل تأخر ${arFull(student)} عن الحضور يوم ${date}.`,
      },
    ),
  newSurvey: (title: string, closesOn: string, named: boolean) =>
    both(
      {
        title: `New survey: ${title}`,
        body: named
          ? `Please answer by ${closesOn}. This survey is not anonymous: staff who read the results see your name with your answers.`
          : `Please answer by ${closesOn}. Your answers are anonymous: staff see totals and written answers, never your name.`,
      },
      {
        title: `استبيان جديد: ${title}`,
        body: named
          ? `يُرجى الإجابة قبل نهاية ${closesOn}. هذا الاستبيان ليس مجهول الهوية: يرى الموظفون الذين يقرؤون النتائج اسمك مع إجاباتك.`
          : `يُرجى الإجابة قبل نهاية ${closesOn}. إجاباتك مجهولة الهوية: يرى الموظفون المجاميع والإجابات المكتوبة، ولا يرون اسمك أبدًا.`,
      },
    ),
};
