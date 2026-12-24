// The notices the server writes itself, in English and Arabic (ADR 0011). Each recipient gets the one
// for their language. A notice says who or what, never private details: messages stay behind sign-in.
import type { GroupSchedule } from "@school-os/contract";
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

const onDay = (startsAt: string, locale: string) =>
  new Date(`${startsAt}Z`).toLocaleDateString(locale, {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });

/** The start of `threadPath`, by which a notice of a message is known. */
export const THREAD_PATH = "/inbox?c=";
/** The app page that opens one conversation. */
export const threadPath = (threadId: string) => THREAD_PATH + encodeURIComponent(threadId);

/** "Mondays and Wednesdays, 3:30 PM to 4:30 PM, Gym": a group's weekly times, or that it has none. */
function weekly(s: GroupSchedule | null, locale: "en-US" | "ar-u-nu-latn") {
  const ar = locale !== "en-US";
  if (!s) return ar ? "لم تُحدَّد أوقات بعد." : "No set times yet.";
  const list = new Intl.ListFormat(locale, { type: "conjunction" });
  // 2024-01-01 was a Monday, so day n of the week is January n.
  const days = list.format(
    s.days.map((d) =>
      new Date(Date.UTC(2024, 0, d)).toLocaleDateString(locale, {
        weekday: "long",
        timeZone: "UTC",
      }),
    ),
  );
  const time = (minutes: number) =>
    new Date(Date.UTC(2024, 0, 1, 0, minutes)).toLocaleTimeString(locale, {
      hour: "numeric",
      minute: "2-digit",
      timeZone: "UTC",
    });
  const hours = ar
    ? `من ${time(s.startsAt)} إلى ${time(s.endsAt)}`
    : `${time(s.startsAt)} to ${time(s.endsAt)}`;
  return `${[days, hours, s.room].filter(Boolean).join(ar ? "، " : ", ")}.`;
}

export const noticeText = {
  // To the family of a student new to a group (issue 963). No student's name. A private kind's group
  // is named inside the app only, so email and a locked phone give nothing away.
  addedToGroup: (name: string, schedule: GroupSchedule | null, isPrivate: boolean) => {
    const notice = both(
      {
        title: `Your child is now in ${name}`,
        body: `${name} meets: ${weekly(schedule, "en-US")}`,
      },
      {
        title: `انضم طفلك إلى ${name}`,
        body: `مواعيد ${name}: ${weekly(schedule, "ar-u-nu-latn")}`,
      },
    );
    if (!isPrivate) return notice;
    return {
      ...notice,
      outside: { title: "News from your school", body: "Sign in to read it." },
      translations: {
        ar: {
          ...notice.translations.ar,
          outside: { title: "خبر من مدرستك", body: "سجّل الدخول لقراءته." },
        },
      },
    };
  },

  // To the teacher only (issue 948). The last day, never the reason.
  conferenceCancelledByLeaving: (student: Named, startsAt: string, lastDay: string) =>
    both(
      {
        title: `Conference cancelled: ${student.givenName} ${student.familyName}, ${onDay(startsAt, "en-US")} at ${startsAt.slice(11, 16)}`,
        body: `${student.givenName}'s last day is ${onDay(`${lastDay}T00:00:00`, "en-US")}. The time is open again.`,
      },
      {
        title: `أُلغي لقاء ${arFull(student)} يوم ${onDay(startsAt, "ar-u-nu-latn")} الساعة ${startsAt.slice(11, 16)}`,
        body: `آخر يوم لـ${arGiven(student)} هو ${onDay(`${lastDay}T00:00:00`, "ar-u-nu-latn")}. أصبح الوقت متاحًا من جديد.`,
      },
    ),
  conferenceBackOn: (student: Named, startsAt: string) =>
    both(
      {
        title: `Conference back on: ${student.givenName} ${student.familyName}, ${onDay(startsAt, "en-US")} at ${startsAt.slice(11, 16)}`,
        body: "The booking the office cancelled is back.",
      },
      {
        title: `عاد لقاء ${arFull(student)} يوم ${onDay(startsAt, "ar-u-nu-latn")} الساعة ${startsAt.slice(11, 16)}`,
        body: "عاد الحجز الذي ألغاه المكتب.",
      },
    ),

  // To the family, from the school: no child's name on a locked phone, and never why.
  familyConference: (teacher: Named, startsAt: string, back: boolean) => {
    const time = startsAt.slice(11, 16);
    const en = `${onDay(startsAt, "en-US")} at ${time}`;
    const ar = `يوم ${onDay(startsAt, "ar-u-nu-latn")} الساعة ${time}`;
    const name = `${teacher.givenName} ${teacher.familyName}`;
    return both(
      {
        title: `Conference ${back ? "back on" : "cancelled"}: ${en}`,
        body: `Your conference with ${name} on ${en} is ${back ? "back on" : "cancelled"}.`,
      },
      {
        title: `${back ? "عاد اللقاء" : "أُلغي اللقاء"} ${ar}`,
        body: back
          ? `عاد لقاؤك مع ${arFull(teacher)} ${ar}.`
          : `أُلغي لقاؤك مع ${arFull(teacher)} ${ar}.`,
      },
    );
  },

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
