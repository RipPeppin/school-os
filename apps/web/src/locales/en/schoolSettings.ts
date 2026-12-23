export const schoolSettings = {
  title: "School settings",
  description:
    "Settings for the whole school. Each change saves at once, except where you see a Save button.",
  notAllowed: "Only staff who may change school settings can open this page.",
  saved: "Saved",
  failed: "That wasn't saved. Please try again.",
  paper: { letter: "Letter", a4: "A4" },
  print: {
    title: "Printouts",
    paperSize: "Paper size",
    confidentialLine: "Mark printouts that show student details as confidential",
    confidentialHelp:
      'Lunch lists and other printouts with names say "Confidential: contains student information" at the top, and in Chrome and Edge at the foot of each page.',
  },
  alerts: {
    title: "Emergency alerts",
    staff: "Show emergency alerts to staff",
    staffHelp:
      "Each alert and its “All clear” show at the top of Home for every staff member. When this is off, only families get them, and staff who may read every notice, such as the office, still find them under Announcements. A change counts from the next alert.",
  },
  categories: {
    title: "Grade categories",
    teachers: "Let teachers change the categories of their own classes",
    teachersHelp:
      "They can add, rename, reweigh and remove them under Grading rules in the gradebook. When this is off, only the principal and staff who may change grades can.",
    help: "Every new class starts with a copy of this list. A change counts only for classes made after it: classes you already have keep their categories, weights and grades.",
    save: "Save categories",
  },
};
