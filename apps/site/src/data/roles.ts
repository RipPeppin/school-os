import parentDark from "../../../../docs/images/screenshots/parent-grades-dark.webp";
import parentPhone from "../../../../docs/images/screenshots/parent-grades-phone.webp";
import parentLight from "../../../../docs/images/screenshots/parent-grades.webp";
import principalDark from "../../../../docs/images/screenshots/principal-home-dark.webp";
import principalPhone from "../../../../docs/images/screenshots/principal-home-phone.webp";
import principalLight from "../../../../docs/images/screenshots/principal-home.webp";
import studentDark from "../../../../docs/images/screenshots/student-home-dark.webp";
import studentPhone from "../../../../docs/images/screenshots/student-home-phone.webp";
import studentLight from "../../../../docs/images/screenshots/student-home.webp";
import teacherDark from "../../../../docs/images/screenshots/teacher-gradebook-dark.webp";
import teacherPhone from "../../../../docs/images/screenshots/teacher-gradebook-phone.webp";
import teacherLight from "../../../../docs/images/screenshots/teacher-gradebook.webp";

// The four people a school-os screen is built for. Screenshots come from `pnpm screenshots`
// (the fake school); the alt text matches the README's.
export const roles = [
  {
    id: "teacher",
    name: "Teacher",
    demoPerson: "staff-math",
    line: "Type a score and press Enter. It saves and moves to the next student.",
    shot: { light: teacherLight, dark: teacherDark, phone: teacherPhone },
    alt: "A Math 7 gradebook: one row per student with their average, final grade and scores, and missing work marked in red.",
  },
  {
    id: "parent",
    name: "Parent",
    demoPerson: "guardian-demo-1",
    line: "See how each child is doing, and what would raise a grade.",
    shot: { light: parentLight, dark: parentDark, phone: parentPhone },
    alt: "A parent's grades page with a button for each of three children, a grade for every class, a chart of one grade over time, and the work due next.",
  },
  {
    id: "student",
    name: "Student",
    demoPerson: "student-demo-7",
    line: "See what is missing, what is due next and recent grades.",
    shot: { light: studentLight, dark: studentDark, phone: studentPhone },
    alt: "A grade 7 student's home screen: a to-do list with missing work first, then work by due date, beside recent grades and announcements.",
  },
  {
    id: "principal",
    name: "Principal",
    demoPerson: "staff-principal",
    line: "See today's absences, post announcements and export the register.",
    shot: { light: principalLight, dark: principalDark, phone: principalPhone },
    alt: "A principal's home screen: today's absences (everyone is here) with an Export register button, a Send emergency alert button, announcements with a New announcement button, and upcoming events.",
  },
] as const;
