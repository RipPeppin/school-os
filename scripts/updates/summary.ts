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
    "preparing the weekly memo",
    "إعداد المذكرة الأسبوعية",
  ],
  [
    /\bstaff[ -]?hub\b/,
    "Staff Hub",
    "ملتقى الموظفين",
    "following a conversation with colleagues",
    "متابعة محادثة مع الزملاء",
  ],
  [
    /\bannouncements?\b/,
    "Announcements",
    "الإعلانات",
    "sharing news with a class or the school",
    "مشاركة الأخبار مع الصف أو المدرسة",
  ],
  [
    /\b(?:gradebook|grades|grading|student scores?|grade categories)\b/,
    "Grades",
    "الدرجات",
    "working with student grades",
    "التعامل مع درجات الطلاب",
  ],
  [
    /\b(?:assignments?|homework)\b/,
    "Assignments",
    "الواجبات",
    "managing class assignments",
    "إدارة واجبات الصف",
  ],
  [
    /\bquiz(?:zes)?\b/,
    "Quizzes",
    "الاختبارات",
    "working with class quizzes",
    "التعامل مع اختبارات الصف",
  ],
  [
    /\b(?:(?:class|direct|private|school) messages?|messages? (?:to|from) (?:families|parents|students|teachers)|chats?)\b/,
    "Messages",
    "الرسائل",
    "exchanging messages at school",
    "تبادل الرسائل في المدرسة",
  ],
  [
    /\breport cards?\b/,
    "Report cards",
    "الشهادات",
    "reviewing a student’s report card",
    "مراجعة شهادة الطالب",
  ],
  [
    /\b(?:student (?:records?|profiles?|directory|list)|page for each student)\b/,
    "Students",
    "الطلاب",
    "finding student records",
    "البحث عن سجلات الطلاب",
  ],
  [
    /\b(?:lunch(?:es)?|cafeteria)\b/,
    "Lunch",
    "الغداء",
    "managing school lunches",
    "إدارة وجبات المدرسة",
  ],
  [
    /\bconferences?\b/,
    "Family meetings",
    "لقاءات الأسر",
    "planning meetings with families",
    "تنظيم اللقاءات مع الأسر",
  ],
  [
    /\bcalendars?\b/,
    "Calendar",
    "التقويم",
    "checking upcoming school events",
    "متابعة الفعاليات المدرسية القادمة",
  ],
  [
    /\bdiscussions?\b/,
    "Discussions",
    "المناقشات",
    "taking part in a class discussion",
    "المشاركة في نقاش الصف",
  ],
  [
    /\bsurveys?\b/,
    "Surveys",
    "الاستبيانات",
    "collecting feedback in a survey",
    "جمع الآراء عبر استبيان",
  ],
  [
    /\b(?:projects|project board|(?:staff|school) project)\b/,
    "Projects",
    "المشاريع",
    "tracking school projects with colleagues",
    "متابعة مشاريع المدرسة مع الزملاء",
  ],
  [
    /\brubrics?\b/,
    "Rubrics",
    "سلالم التقدير",
    "assessing work with a rubric",
    "تقييم العمل باستخدام سلم تقدير",
  ],
  [
    /\b(?:curriculum standards?|standards picker|standard sets?)\b/,
    "Standards",
    "المعايير",
    "tracking curriculum standards",
    "متابعة معايير المنهج",
  ],
  [
    /\b(?:lesson units?|units? of study|unit plans?)\b/,
    "Units",
    "الوحدات",
    "organizing lessons into units",
    "تنظيم الدروس في وحدات",
  ],
  [
    /\b(?:emergency alerts?|school notifications?)\b/,
    "School notices",
    "إشعارات المدرسة",
    "receiving school notices",
    "تلقي إشعارات المدرسة",
  ],
  [
    /\b(?:sign(?:ing)?[ -]in|signin|log(?:ging)?[ -]in|login)\b/,
    "Sign in",
    "تسجيل الدخول",
    "signing in to a school account",
    "تسجيل الدخول إلى حساب المدرسة",
  ],
  [
    /\bhome (?:screen|page|dashboard)\b/,
    "Home",
    "الرئيسية",
    "checking the school day on Home",
    "متابعة اليوم الدراسي في الصفحة الرئيسية",
  ],
  [
    /\bschool[ -]?settings\b/,
    "School settings",
    "إعدادات المدرسة",
    "setting school preferences",
    "ضبط تفضيلات المدرسة",
  ],
];

const actions: [string, RegExp, string, string][] = [
  ["Attendance", /\bsav(?:e|ing)\b/, "saving attendance", "حفظ الحضور"],
  [
    "Attendance",
    /\b(?:export(?:ing)? attendance|attendance export)\b/,
    "exporting attendance",
    "تصدير الحضور",
  ],
  ["Attendance", /\bload(?:ing)? attendance\b/, "loading attendance", "تحميل سجل الحضور"],
  ["Grades", /\bsav(?:e|ing)\b/, "saving grades", "حفظ الدرجات"],
  ["Grades", /\b(?:export(?:ing)? grades|grades export)\b/, "exporting grades", "تصدير الدرجات"],
  ["Grades", /\b(?:import(?:ing)? grades|grades import)\b/, "importing grades", "استيراد الدرجات"],
  [
    "Staff Hub",
    /\bsend(?:ing)? (?:a reply|replies)\b/,
    "sending replies in Staff Hub",
    "إرسال الردود في ملتقى الموظفين",
  ],
  ["Surveys", /\bsurvey results\b/, "viewing survey results", "عرض نتائج الاستبيان"],
  ["Surveys", /\bstudent surveys?\b/, "collecting feedback from students", "جمع آراء الطلاب"],
];

export function summarize(type: string, title: string, files: string[]) {
  const words = title.toLowerCase();
  if (
    /\b(?:workers?|change[ -]?logs?|passwords?|tokens?|database|migrations?|schema|caches?|unit tests?)\b/.test(
      words,
    )
  )
    return undefined;
  const subject = words
    .replace(/\b(?:error|success|status|validation|warning|system|toast) messages?\b/g, "")
    .replace(/\bgrades?[ -](?:levels?|\d+|k)\b/g, "");
  const matches = tasks.filter(([match]) => match.test(subject));
  if (matches.length > 1) return undefined;
  // A path alone is weak evidence. Require one module and an action we know it supports.
  let task = matches[0];
  if (!task) {
    if (subject !== words) return undefined;
    const module = /^modules\/([^/]+)\/src\//.exec(files[0] ?? "")?.[1];
    if (!module || !files.every((file) => file.startsWith("modules/" + module + "/src/")))
      return undefined;
    task = tasks.find(([match]) => match.test(module));
  }
  if (!task) return undefined;
  const [, en, ar, activity, activityAr] = task;
  const action = actions.find(([area, match]) => area === en && match.test(subject));
  if (!matches.length && !action) return undefined;
  const offline = /\boffline\b/.test(words);
  const taskEn = action?.[2] ?? activity;
  const what = taskEn + (offline ? " without an internet connection" : "");
  const whatAr = (action?.[3] ?? activityAr) + (offline ? " دون اتصال بالإنترنت" : "");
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
