// A few of Florida's public B.E.S.T. mathematics standards (their terms allow copying) and a made-up set of
// the school's own. Never load a real school's standards here (AGENTS.md).
import type { Standard, StandardSet, Unit } from "@school-os/contract";
import { SCHOOL_ID, TODAY, addDays } from "./base.ts";

type Row = [
  code: string,
  text: string,
  type: string | null,
  parent?: string | undefined,
  grades?: number[],
];

function set(
  fields: Omit<StandardSet, "schoolId" | "importedAt"> & { sourceId: string | null },
  subject: string,
  grades: number[],
  rows: Row[],
) {
  const id = (code: string) => `${fields.id}-${code}`;
  return {
    set: { ...fields, schoolId: SCHOOL_ID, importedAt: `${addDays(TODAY, -60)}T09:00:00Z` },
    standards: rows.map(([code, text, type, parent, own], position): Standard => ({
      id: id(code),
      schoolId: SCHOOL_ID,
      setId: fields.id,
      sourceId: id(code),
      code,
      text,
      subject,
      grades: own ?? grades,
      type,
      parentId: parent ? id(parent) : null,
      position,
      retired: false,
    })),
  };
}

const HIGH = [9, 10, 11, 12];

/** The school's standard sets (issue 606): one from a CASE file, and one it wrote, turned off. */
export const buildStandards = () => [
  set(
    {
      id: "standards-math",
      title: "Mathematics (B.E.S.T.), sample",
      source: "case",
      sourceId: "demo-math-document",
      url: null,
      notice:
        "CPALMS standards and course descriptions may be duplicated and reproduced in accordance with Florida's public records laws. © Florida State University.",
      active: true,
    },
    "Mathematics (B.E.S.T.)",
    [5],
    [
      ["MA.5.NSO", "Number Sense and Operations", "Strand"],
      [
        "MA.5.NSO.1",
        "Understand the place value of multi-digit numbers with decimals to the thousandths.",
        "Cluster",
        "MA.5.NSO",
      ],
      [
        "MA.5.NSO.1.1",
        "Express how the value of a digit in a multi-digit number with decimals to the thousandths changes if the digit moves one or more places to the left or right.",
        "Standard",
        "MA.5.NSO.1",
      ],
      ["MA.912.GR", "Geometric Reasoning", "Strand", undefined, HIGH],
      [
        "MA.912.GR.1",
        "Prove and apply geometric theorems to solve problems.",
        "Cluster",
        "MA.912.GR",
        HIGH,
      ],
      [
        "MA.912.GR.1.1",
        "Prove relationships and theorems about lines and angles. Solve mathematical and real-world problems involving postulates, relationships and theorems of lines and angles.",
        "Standard",
        "MA.912.GR.1",
        HIGH,
      ],
      [
        "MA.912.GR.1.2",
        "Prove triangle congruence or similarity using Side-Side-Side, Side-Angle-Side, Angle-Side-Angle, Angle-Angle-Side, Angle-Angle and Hypotenuse-Leg.",
        "Standard",
        "MA.912.GR.1",
        HIGH,
      ],
      [
        "MA.912.GR.1.3",
        "Prove relationships and theorems about triangles. Solve mathematical and real-world problems involving postulates, relationships and theorems of triangles.",
        "Standard",
        "MA.912.GR.1",
        HIGH,
      ],
    ],
  ),
  set(
    {
      id: "standards-islamic",
      title: "Islamic Studies, grade 5",
      source: "csv",
      sourceId: null,
      url: null,
      notice: null,
      active: false,
    },
    "Islamic Studies",
    [5],
    [
      ["IS.5.A", "Worship", null],
      ["IS.5.A.1", "Explain when and how to make up a missed prayer.", null, "IS.5.A"],
      ["IS.5.A.2", "Name the people who may receive zakat.", null, "IS.5.A"],
    ],
  ),
];

/** The demo teacher's first Geometry unit and the assignment in it, tagged with standards (issue 607). */
export function buildStandardTags(units: Unit[]) {
  const unit = units.find((u) => u.title.startsWith("Unit 4: Triangles"));
  if (!unit) return [];
  const work = unit.items.find((i) => i.kind === "assignment");
  const tag = (code: string, on: { unitId: string } | { lineItemId: string }) => ({
    schoolId: SCHOOL_ID,
    standardId: `standards-math-${code}`,
    ...on,
  });
  return [
    tag("MA.912.GR.1.2", { unitId: unit.id }),
    tag("MA.912.GR.1.3", { unitId: unit.id }),
    ...(work ? [tag("MA.912.GR.1.2", { lineItemId: work.assignmentId })] : []),
  ];
}
