export const schoolSettings = {
  title: "School settings",
  description: "Settings for the whole school. Each change saves at once.",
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
    auto: "Goes out by itself",
    autoHelp:
      "At the day and time you set, with only the checked items. When this is off, someone who checks the memo sends it.",
    goesOut: "Goes out",
    passed: "This week’s time has passed. Its items go in the memo of {{date}}.",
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
      "An item goes out only after someone who checks the memo approves it. When this is off, items go out as written.",
  },
  alerts: {
    title: "Emergency alerts",
    staff: "Show emergency alerts to staff",
    staffHelp:
      "Each alert and its “All clear” show at the top of Home for every staff member. When this is off, only families get them, and staff who may read every notice, such as the office, still find them under Announcements. A change counts from the next alert.",
  },
};
