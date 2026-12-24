// Only these public words can reach a reader. Titles and paths select a task, never supply copy.
const tasks: [RegExp, string, string, string, string][] = [
  [
    /\b(?:attendance|absences?|absent|class registers?)\b/,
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
  [
    /\b(?:projects|project board|(?:staff|school) project)\b/,
    "Projects",
    "المشاريع",
    "tracking school projects with colleagues",
    "متابعة مشاريع المدرسة مع الزملاء",
  ],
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
  const offline = /\boffline\b/.test(words);
  const taskEn = action ? action[1] + " " + en.toLowerCase() : activity;
  const what = taskEn + (offline ? " without an internet connection" : "");
  const whatAr =
    (action ? action[2] + " " + ar : activityAr) + (offline ? " دون اتصال بالإنترنت" : "");
  const note = (kind: "fixed" | "improved" | "new", detail: string, detailAr: string) => ({
    kind,
    en: { title: en, detail },
    ar: { title: ar, detail: detailAr },
  });
  // Only a complete match can assert a capability. Extra words may negate or qualify it.
  if (words === "fix: show teacher announcements on home")
    return note(
      "fixed",
      "Announcements from teachers now appear on Home.",
      "تظهر إعلانات المعلمين الآن في الصفحة الرئيسية.",
    );
  if (type === "feat") {
    if (
      words === "feat: a page for each student" ||
      words === "feat: add student profiles" ||
      words === "feat: a list of everyone at school, and a page for each student"
    )
      return note("new", "Each student has a page of their own.", "لكل طالب الآن صفحة خاصة به.");
    if (
      words === "feat: take out or put back a sent item in the memo" ||
      words ===
        "feat: a new memo notice only when the day changes, and take out or put back a sent item"
    )
      return note(
        "improved",
        "A sent memo item can be taken out and put back.",
        "يمكن حذف بند من المذكرة بعد إرسالها وإعادته.",
      );
    const feature = words.replace(/ offline$/, "");
    if (
      action &&
      (feature === "feat: add " + en.toLowerCase() + " export" ||
        ["support", "enable", "allow", "add"].some(
          (verb) => feature === "feat: " + verb + " " + taskEn,
        ))
    ) {
      return note(
        "new",
        "There’s a new option for " + what + ".",
        "يتوفر خيار جديد يتيح " + whatAr + ".",
      );
    }
  }
  if (type === "fix")
    return note("fixed", "Fixed a problem with " + what + ".", "أُصلحت مشكلة في " + whatAr + ".");
  if (type === "perf")
    return note(
      "improved",
      "This change focuses on the time spent " + what + ".",
      "يركز هذا التغيير على الوقت المستغرق في " + whatAr + ".",
    );
  return note(
    "improved",
    "This update affects " + what + ".",
    "يتعلق هذا التحديث بطريقة " + whatAr + ".",
  );
}
