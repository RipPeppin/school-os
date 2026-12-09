// Every piece of text on screen comes from here (docs/features.md, "Translation-ready from day one").
// Plurals use i18next suffixes: _one and _other in English; Arabic also has _zero, _two, _few and _many.
// Screens not yet ported keep their English in place; each area's port moves it here (ADR 0011).

export const en = {
  common: {
    skipToContent: "Skip to content",
    menu: "Menu",
    kindergarten: "Kindergarten",
    grade: "Grade {{level}}",
  },
  nav: {
    home: "Home",
    classes: "Classes",
    messages: "Messages",
    calendar: "Calendar",
    projects: "Projects",
    unread_one: "{{count}} unread",
    unread_other: "{{count}} unread",
  },
  roles: {
    parent: "Parent",
    student: "Student",
    teacher: "Teacher",
    principal: "Principal",
    office: "Office",
    billing: "Billing",
  },
  theme: {
    group: "Colour theme",
    system: "System",
    light: "Light",
    dark: "Dark",
  },
  language: { choose: "Language" },
  help: { button: "Help" },
  account: { viewAs: "View as (development only)" },
  feedback: {
    button: "Feedback",
    title: "Send feedback",
    description: "Tell us what is confusing, broken or missing. We read every note.",
    label: "Your note",
    pageNote: "We'll include the page you're on: {{page}}",
    send: "Send feedback",
    thanks: "Thank you",
    thanksDetail: "Your note was sent.",
  },
  placeholder: {
    notBuilt: "Not built yet. This page is a placeholder.",
    help: {
      title: "Help",
      purpose: "Guides for each screen. Until then, use Feedback to ask a question.",
    },
    classHome: {
      title: "Class home",
      purpose: "The class front page: recent announcements and what is due next.",
    },
    announcements: { title: "Announcements", purpose: "Posts to everyone in this class." },
    assignments: {
      title: "Assignments",
      purpose: "Work set for this class, with due dates and submissions.",
    },
    grades: { title: "Grades", purpose: "The gradebook for this class." },
  },
};
