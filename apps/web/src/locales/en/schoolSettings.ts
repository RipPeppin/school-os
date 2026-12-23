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
  memo: {
    title: "Weekly memo",
    changeWait: "Wait before a notice about a new day",
    changeWaitHelp:
      "When the day or time of an item changes after the memo went out, the people it is for get one notice, once nothing more has changed for this long. For something on today, never longer than 10 minutes.",
    minutes_zero: "No wait",
    minutes_one: "{{count}} minute",
    minutes_other: "{{count}} minutes",
    auto: "Goes out by itself",
    autoHelp:
      "At the day and time you set, with only the checked items. When this is off, someone who checks the memo sends it.",
    goesOut: "Goes out",
    passed: "This week’s time has passed. Its items go in the memo for the week of {{date}}.",
    goesOutHelp: "On the school’s clock.",
    addBy: "Last time to add an item",
    addByHelp: "An item added after this goes in the next memo.",
    day: "Day",
    time: "Time",
    skipNoSchool: "Skip a week with no school",
    skipNoSchoolHelp:
      "When the calendar has a holiday on every school day of a week, no memo goes out and its items wait for the next one.",
    check: "Items are checked first",
    checkHelp:
      "An item goes out only after someone who checks the memo puts it in. When this is off, items from people whose role has “Add items to the weekly memo”, and from those who check, go out as written. An item from anyone else still waits to be checked.",
    allStaff: "All staff can add items",
    allStaffHelp:
      "Their items are always checked before they go out. When this is off, or items aren’t checked first, only those who check the memo and people whose role has “Add items to the weekly memo” can add.",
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
