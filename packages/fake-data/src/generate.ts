// Generated people only. Never load real student, parent or staff data (AGENTS.md).
import type { Family, Person, School } from "@school-os/contract";

import { boys, familyNames, fathers, girls, mothers } from "./names.ts";
import { createRandom } from "./random.ts";

export const SCHOOL_ID = "school-cedar-hill";
/** The day the fake school is "on": a Wednesday in quarter 2. */
export const TODAY = "2026-12-09";

/** Fixed IDs the "view as" switch and the tests rely on. */
export const DEMO = {
  parent: "guardian-demo-1",
  studentK5: "student-demo-k5",
  student612: "student-demo-7",
  studentHigh: "student-demo-10",
  teacher: "staff-math",
  homeroomTeacher: "staff-homeroom-2",
  principal: "staff-principal",
  office: "staff-office",
  billing: "staff-billing",
} as const;

const Q2 = {
  id: "q2",
  name: "Quarter 2",
  startsOn: "2026-10-26",
  endsOn: "2027-01-15",
};

const school: School = {
  id: SCHOOL_ID,
  name: "Cedar Hill Academy",
  shortName: "Cedar Hill",
  accentHue: 165,
  timeZone: "America/New_York",
  scoreScale: [
    { label: "A", min: 90 },
    { label: "B", min: 80 },
    { label: "C", min: 70 },
    { label: "D", min: 60 },
    { label: "F", min: 0 },
  ],
  gradingPeriods: [
    {
      id: "q1",
      name: "Quarter 1",
      startsOn: "2026-08-12",
      endsOn: "2026-10-23",
    },
    Q2,
  ],
};

type StaffSpec = [
  id: string,
  given: string,
  family: string,
  title: string,
  permissions?: Person["permissions"],
];
const staffSpecs: StaffSpec[] = [
  ["staff-homeroom-0", "Hana", "Saleh", "Kindergarten teacher"],
  ["staff-homeroom-1", "Grace", "Okafor", "1st grade teacher"],
  [DEMO.homeroomTeacher, "Leila", "Barakat", "2nd grade teacher"],
  ["staff-homeroom-3", "Asma", "Qureshi", "3rd grade teacher"],
  ["staff-homeroom-4", "Daniel", "Toure", "4th grade teacher"],
  ["staff-homeroom-5", "Rania", "Hamdan", "5th grade teacher"],
  ["staff-islamic", "Ustadh Bilal", "Rashid", "Islamic Studies teacher"],
  ["staff-arabic", "Ustadha Mona", "Fadel", "Arabic teacher"],
  ["staff-quran", "Sheikh Idris", "Diallo", "Qur'an teacher"],
  [DEMO.teacher, "Sara", "Mansour", "Math teacher"],
  ["staff-science", "Imran", "Siddiqui", "Science teacher"],
  ["staff-english", "Elif", "Yilmaz", "English teacher"],
  ["staff-social", "James", "Whitaker", "Social Studies teacher"],
  [DEMO.principal, "Khadija", "Abdullah-Rahman", "Principal", ["principal"]],
  [DEMO.office, "Dina", "Kamal", "Office manager", ["office"]],
  [DEMO.billing, "Samir", "Latif", "Bookkeeper", ["billing"]],
];

/** The new-model school (WIP port): who is in it. Later ports add sections, grades and the rest. */
export type Dataset = { school: School; people: Person[]; families: Family[]; today: string };

export function generateDataset(seed = 20261209): Dataset {
  const rnd = createRandom(seed);
  const people: Person[] = [];
  const families: Family[] = [];

  for (const [id, givenName, familyName, title, permissions = []] of staffSpecs) {
    const isAdmin = permissions.length > 0;
    people.push({
      id,
      schoolId: SCHOOL_ID,
      givenName,
      familyName,
      email: `${givenName.split(" ").at(-1)!.toLowerCase()}.${familyName.toLowerCase()}@cedarhill.example`,
      role: isAdmin ? "admin" : "teacher",
      permissions,
      title,
    });
  }

  // Families first, then the children in them, so siblings share a surname.
  const surnames = [...familyNames];
  const takeSurname = () => surnames.splice(rnd.int(0, surnames.length - 1), 1)[0]!;
  const familyPlans: { grades: number[]; id?: string; guardianId?: string }[] = [
    { grades: [2, 7, 10], id: "family-demo", guardianId: DEMO.parent },
    { grades: [0, 4, 8, 11] },
    { grades: [1, 3, 6] },
    { grades: [5, 9, 12] },
  ];
  const perGrade = [5, 5, 4, 5, 5, 4, 5, 5, 4, 4, 4, 4, 3];
  const remaining = perGrade.map(
    (n, g) => n - familyPlans.filter((f) => f.grades.includes(g)).length,
  );
  const pool = remaining.flatMap((n, g) => Array.from({ length: Math.max(0, n) }, () => g));
  while (pool.length > 0) {
    const size = pool.length >= 2 && rnd.chance(0.35) ? 2 : 1;
    const grades = Array.from(
      { length: size },
      () => pool.splice(rnd.int(0, pool.length - 1), 1)[0]!,
    );
    familyPlans.push({ grades });
  }

  let studentCount = 0;
  let guardianCount = 0;
  const demoStudentIds = [DEMO.studentK5, DEMO.student612, DEMO.studentHigh];
  familyPlans.forEach((plan, fi) => {
    const [familyName, familyArabic] =
      fi === 0 ? (["Haddad-Al-Rashidi", "حداد الراشدي"] as const) : takeSurname();
    const familyId = plan.id ?? `family-${fi}`;
    const guardianIds: string[] = [];
    const twoParents = fi === 0 || rnd.chance(0.75);
    const mother = rnd.pick(mothers);
    guardianIds.push(plan.guardianId ?? `guardian-${++guardianCount}`);
    people.push({
      id: guardianIds[0]!,
      schoolId: SCHOOL_ID,
      givenName: fi === 0 ? "Nadia" : mother,
      familyName,
      email: `${(fi === 0 ? "nadia" : mother).toLowerCase()}.${familyName.toLowerCase()}@example.com`,
      phone: `(813) 555-01${String(guardianCount % 100).padStart(2, "0")}`,
      role: "parent",
      permissions: [],
    });
    if (twoParents) {
      const father = fi === 0 ? "Samir" : rnd.pick(fathers);
      const id = `guardian-${++guardianCount}`;
      guardianIds.push(id);
      people.push({
        id,
        schoolId: SCHOOL_ID,
        givenName: father,
        familyName,
        email: `${father.toLowerCase()}.${familyName.toLowerCase()}@example.com`,
        phone: `(813) 555-01${String(guardianCount % 100).padStart(2, "0")}`,
        role: "parent",
        permissions: [],
      });
    }
    const studentIds = plan.grades.map((gradeLevel, i) => {
      const girl = rnd.chance(0.5);
      const [givenName, arabicGiven] =
        fi === 0
          ? (
              [
                ["Maryam", "مريم"],
                ["Abdur-Rahman", "عبد الرحمن"],
                ["Layla", "ليلى"],
              ] as const
            )[i]!
          : rnd.pick(girl ? girls : boys);
      const id = fi === 0 ? demoStudentIds[i]! : `student-${++studentCount}`;
      people.push({
        id,
        schoolId: SCHOOL_ID,
        givenName,
        familyName,
        arabicName: `${arabicGiven} ${familyArabic}`,
        arabicGivenName: arabicGiven,
        email:
          gradeLevel >= 3
            ? `${givenName.toLowerCase()}.${familyName.toLowerCase()}@students.cedarhill.example`
            : undefined,
        role: "student",
        gradeLevel,
        permissions: [],
      });
      return id;
    });
    families.push({
      id: familyId,
      schoolId: SCHOOL_ID,
      name: `${familyName} family`,
      guardianIds,
      studentIds,
    });
  });

  // A child whose parents live apart: a second family record with the other parent.
  const shared = families[5]!;
  const otherParent: Person = {
    id: `guardian-${++guardianCount}`,
    schoolId: SCHOOL_ID,
    givenName: "Waleed",
    familyName: "Nasser",
    email: "waleed.nasser@example.com",
    phone: "(813) 555-0199",
    role: "parent",
    permissions: [],
  };
  people.push(otherParent);
  families.push({
    id: "family-second-home",
    schoolId: SCHOOL_ID,
    name: "Nasser family",
    guardianIds: [otherParent.id],
    studentIds: [shared.studentIds[0]!],
  });

  return { school, people, families, today: TODAY };
}
