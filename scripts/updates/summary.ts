// Only these public words can reach a reader. Titles and paths select a task, never supply copy.
const tasks: [RegExp, string, string, string, string][] = [
  [
    /attendance|absen|register/,
    "Attendance",
    "الحضور",
    "recording who is in class",
    "تسجيل حضور الطلاب",
  ],
  [
    /\bmemos?\b/,
    "Weekly memo",
    "المذكرة الأسبوعية",
    "preparing the weekly memo for families",
    "إعداد المذكرة الأسبوعية للأسر",
  ],
  [
    /staff[ -]?hub/,
    "Staff Hub",
    "ملتقى الموظفين",
    "following a conversation with colleagues",
    "متابعة محادثة مع الزملاء",
  ],
  [
    /announc/,
    "Announcements",
    "الإعلانات",
    "sharing news with a class or the school",
    "مشاركة الأخبار مع الصف أو المدرسة",
  ],
  [
    /\bgradebook|\bgrades?\b|\bscores?\b/,
    "Grades",
    "الدرجات",
    "working with student grades",
    "التعامل مع درجات الطلاب",
  ],
  [
    /assignments?|homework/,
    "Assignments",
    "الواجبات",
    "managing class assignments",
    "إدارة واجبات الصف",
  ],
  [/quiz/, "Quizzes", "الاختبارات", "working with class quizzes", "التعامل مع اختبارات الصف"],
  [
    /messages?|chat/,
    "Messages",
    "الرسائل",
    "exchanging messages at school",
    "تبادل الرسائل في المدرسة",
  ],
  [
    /report card/,
    "Report cards",
    "الشهادات",
    "reviewing a student’s report card",
    "مراجعة شهادة الطالب",
  ],
  [/students?|roster/, "Students", "الطلاب", "finding student records", "البحث عن سجلات الطلاب"],
  [/lunch|cafeteria/, "Lunch", "الغداء", "managing school lunches", "إدارة وجبات المدرسة"],
  [
    /conferences?/,
    "Family meetings",
    "لقاءات الأسر",
    "planning meetings with families",
    "تنظيم اللقاءات مع الأسر",
  ],
  [
    /calendar/,
    "Calendar",
    "التقويم",
    "checking upcoming school events",
    "متابعة الفعاليات المدرسية القادمة",
  ],
  [
    /discussions?/,
    "Discussions",
    "المناقشات",
    "taking part in a class discussion",
    "المشاركة في نقاش الصف",
  ],
  [/surveys?/, "Surveys", "الاستبيانات", "collecting feedback in a survey", "جمع الآراء عبر استبيان"],
  [/projects?/, "Projects", "المشاريع", "working on class projects", "العمل على مشاريع الصف"],
  [
    /rubrics?/,
    "Rubrics",
    "سلالم التقدير",
    "assessing work with a rubric",
    "تقييم العمل باستخدام سلم تقدير",
  ],
  [/standards?/, "Standards", "المعايير", "tracking curriculum standards", "متابعة معايير المنهج"],
  [/\bunits?\b/, "Units", "الوحدات", "organizing lessons into units", "تنظيم الدروس في وحدات"],
  [
    /alerts?|notifications?/,
    "School notices",
    "إشعارات المدرسة",
    "receiving school notices",
    "تلقي إشعارات المدرسة",
  ],
  [
    /sign[ -]?in|login/,
    "Sign in",
    "تسجيل الدخول",
    "signing in to a school account",
    "تسجيل الدخول إلى حساب المدرسة",
  ],
  [
    /home\b/,
    "Home",
    "الرئيسية",
    "checking the school day on Home",
    "متابعة اليوم الدراسي في الصفحة الرئيسية",
  ],
  [
    /school[ -]?settings/,
    "School settings",
    "إعدادات المدرسة",
    "setting school preferences",
    "ضبط تفضيلات المدرسة",
  ],
];

const actions: [RegExp, string, string][] = [
  [/\bexport/, "exporting", "تصدير"],
  [/\bimport(?:ing|s)?\b/, "importing", "استيراد"],
  [/\bprint/, "printing", "طباعة"],
  [/\bsearch/, "searching", "البحث في"],
  [/\bfilter/, "filtering", "تصفية"],
  [/\bsav(?:e|ing)/, "saving", "حفظ"],
  [/\bedit/, "editing", "تعديل"],
  [/\bsend/, "sending", "إرسال"],
  [/\bload/, "loading", "تحميل"],
  [/\bview/, "viewing", "عرض"],
];

export function summarize(type: string, title: string, files: string[]) {
  const words = title.toLowerCase();
  const paths = files.join(" ").toLowerCase();
  const task =
    tasks.find(([match]) => match.test(words)) ?? tasks.find(([match]) => match.test(paths));
  if (!task) return undefined;
  const [, en, ar, activity, activityAr] = task;
  const action = actions.find(([match]) => match.test(words));
  const what = action ? action[1] + " " + en.toLowerCase() : activity;
  const whatAr = action ? action[2] + " " + ar : activityAr;
  const note = (kind: "fixed" | "improved" | "new", detail: string, detailAr: string) => ({
    kind,
    en: { title: en, detail },
    ar: { title: ar, detail: detailAr },
  });
  if (type === "fix" && /show teacher announcements on home/.test(words))
    return note(
      "fixed",
      "Announcements from teachers now appear on Home.",
      "تظهر إعلانات المعلمين الآن في الصفحة الرئيسية.",
    );
  if (
    type === "feat" &&
    !/\b(no|not|never|disable|prevent|stop|without|restrict|remove access)\b/.test(words)
  ) {
    if (/page for each student|add student profiles/.test(words))
      return note("new", "Each student has a page of their own.", "لكل طالب الآن صفحة خاصة به.");
    if (/memo/.test(words) && /(?:remove|take out).*(?:restore|put back).*sent item/.test(words))
      return note(
        "improved",
        "A sent memo item can be taken out and put back.",
        "يمكن حذف بند من المذكرة بعد إرسالها وإعادته.",
      );
    if (/\b(?:add|enable|allow|support)\b/.test(words) && action) {
      return note(
        "new",
        "There’s a new option for " + what + ".",
        "يتوفر خيار جديد يتيح " + whatAr + ".",
      );
    }
  }
  const offline = /\boffline\b/.test(words);
  const context = offline ? " without an internet connection" : "";
  const contextAr = offline ? " دون اتصال بالإنترنت" : "";
  if (type === "fix")
    return note(
      "fixed",
      "Fixed a problem with " + what + context + ".",
      "أُصلحت مشكلة في " + whatAr + contextAr + ".",
    );
  if (type === "perf")
    return note(
      "improved",
      "This change focuses on the time spent " + what + ".",
      "يركز هذا التغيير على الوقت المستغرق في " + whatAr + ".",
    );
  return note(
    "improved",
    "This update affects " + what + context + ".",
    "يتعلق هذا التحديث بطريقة " + whatAr + contextAr + ".",
  );
}
