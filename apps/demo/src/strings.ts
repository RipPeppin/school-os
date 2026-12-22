// The demo bar's words. The bar is not part of the app a school installs, so they stay out of the
// app's translations; `satisfies` makes a missing Arabic one a type error.
const en = {
  demo: "Demo",
  frame: "The school-os app",
  day: "Wednesday, December 9",
  nothingSent: "Nothing is really sent",
  draft: "",
  viewAs: "View as",
  someoneElse: "Someone else",
  roles: {
    teacher: "Teacher",
    parent: "Parent",
    student: "Student",
    principal: "Principal",
  },
  startOver: "Start over",
  startOverTitle: "Start over with a fresh school?",
  startOverBody: "Everything you changed in this demo is deleted.",
  cancel: "Cancel",
  contact: "Talk to us",
  loading: "Setting up your own demo school",
  loadingBody: "It runs in your browser. The first visit takes a little longer.",
  failed: "The demo couldn't start",
  failedBody:
    "Check your connection and try again, or open it in an up-to-date Chrome, Edge, Firefox or Safari.",
  tryAgain: "Try again",
  seeScreens: "See the screens instead",
  uploadsOff: "Uploads are off in the demo.",
  dismiss: "OK",
};

const ar = {
  demo: "عرض تجريبي",
  frame: "تطبيق school-os",
  day: "الأربعاء 9 ديسمبر",
  nothingSent: "لا يُرسَل أي شيء فعليًا",
  draft: "ترجمة أولية",
  viewAs: "العرض بصفة",
  someoneElse: "شخص آخر",
  roles: {
    teacher: "معلّم",
    parent: "وليّ أمر",
    student: "طالب",
    principal: "مدير المدرسة",
  },
  startOver: "البدء من جديد",
  startOverTitle: "هل تريد البدء بمدرسة جديدة؟",
  startOverBody: "سيُحذف كل ما غيّرته في هذا العرض التجريبي.",
  cancel: "إلغاء",
  contact: "تواصل معنا",
  loading: "نُجهّز مدرستك التجريبية",
  loadingBody: "تعمل داخل متصفحك. تستغرق الزيارة الأولى وقتًا أطول قليلًا.",
  failed: "تعذّر بدء العرض التجريبي",
  failedBody:
    "تحقّق من اتصالك وحاول مرة أخرى، أو افتحه في إصدار حديث من Chrome أو Edge أو Firefox أو Safari.",
  tryAgain: "حاول مرة أخرى",
  seeScreens: "شاهد الشاشات بدلًا من ذلك",
  uploadsOff: "رفع الملفات متوقف في العرض التجريبي.",
  dismiss: "حسنًا",
} satisfies typeof en;

export const strings = (language: string) => (language === "ar" ? ar : en);
