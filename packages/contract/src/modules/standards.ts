import * as z from "zod";
import { api, id, postRead } from "../procedure.ts";
import { Id, IsoDateTime, NoNul, SchoolScoped } from "../record.ts";
import { SectionId } from "../schemas.ts";
import { toCsv } from "../import.ts";

/** Columns of a school-written standards spreadsheet (issue 606), in the order the template has them. */
export const STANDARD_COLUMNS = ["id", "code", "text", "subject", "grade", "parent_code"] as const;
/** The largest standards file, in UTF-8 bytes: room above the largest state subject (about 12 MB), and less time blocking the server. */
export const MAX_STANDARDS_BYTES = 15 * 1024 * 1024;
/** The most standards one set may hold: Florida's largest subject has about 1,700. */
export const MAX_STANDARDS = 20_000;
/** The most standards a preview lists by name for each kind of change; the counts cover all of them. */
export const PREVIEW_LISTED = 50;

/** One curriculum standard, or a heading above some, such as a strand. */
export const Standard = SchoolScoped.extend({
  setId: Id,
  /** The permanent ID a re-import matches on: the CASE GUID, or the spreadsheet row's own. Unique in its set. */
  sourceId: z.string(),
  code: z.string().nullable(),
  /** The wording as the source has it; a CASE package may write Markdown and line breaks. */
  text: z.string(),
  /** As the source writes it, such as "Mathematics (B.E.S.T.)". */
  subject: z.string().nullable(),
  /** 0 is kindergarten. Empty when the source names none that school-os has. */
  grades: z.array(z.number().int()),
  /** What the source calls it, such as "Strand". */
  type: z.string().nullable(),
  parentId: Id.nullable(),
  /** Its place in the set, with every heading before what is under it. */
  position: z.number().int(),
  /** Gone from the source's latest file. Kept, never deleted. */
  retired: z.boolean(),
});
export type Standard = z.infer<typeof Standard>;

/** A set as the spreadsheet the school downloads, with every row's permanent ID filled in. */
export function standardsCsv(
  standards: Pick<
    Standard,
    "id" | "sourceId" | "code" | "text" | "subject" | "grades" | "parentId"
  >[],
) {
  const codes = new Map(standards.map((s) => [s.id, s.code]));
  return toCsv([
    [...STANDARD_COLUMNS],
    ...standards.map((s) => [
      s.sourceId,
      s.code,
      s.text,
      s.subject,
      s.grades.map((g) => (g === 0 ? "K" : g)).join("; "),
      s.parentId && codes.get(s.parentId),
    ]),
  ]);
}

/** A set of curriculum standards, such as one subject of Florida's (issue 606). */
export const StandardSet = SchoolScoped.extend({
  title: z.string(),
  source: z.enum(["case", "csv"]),
  /** The CASE link it came from; null for a file. */
  url: z.string().nullable(),
  /** The source's licence or copyright notice. */
  notice: z.string().nullable(),
  /** Only sets that are on show where people pick standards. */
  active: z.boolean(),
  importedAt: IsoDateTime,
});
export type StandardSet = z.infer<typeof StandardSet>;
export const StandardSetSummary = StandardSet.extend({
  current: z.number().int(),
  retired: z.number().int(),
});
export type StandardSetSummary = z.infer<typeof StandardSetSummary>;

const file = z
  .string()
  .max(MAX_STANDARDS_BYTES)
  .refine((s) => new TextEncoder().encode(s).length <= MAX_STANDARDS_BYTES, "Over 15 MB.");
/** Where an import's standards come from: a CASE 1.1 package by link or file, or a school's spreadsheet. */
export const StandardsSource = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("link"), url: z.url({ protocol: /^https?$/ }).max(2000) }),
  z.object({ kind: z.literal("case"), file }),
  z.object({
    kind: z.literal("csv"),
    file,
    title: z.string().trim().min(1).max(200),
    notice: z.string().trim().max(5000).optional(),
  }),
]);
export type StandardsSource = z.infer<typeof StandardsSource>;
const ImportInput = z.object({
  source: StandardsSource,
  /** The set to update. A CASE package finds its own set, so there it only guards against the wrong file. */
  setId: id.optional(),
});

/** Why an import can't go ahead. Each has its text in the app's `standards.problem`. */
export const STANDARDS_PROBLEMS = [
  "linkPrivate",
  "linkFailed",
  "linkStatus",
  "linkTooBig",
  "linkLogin",
  "linkNotUtf8",
  "notJson",
  "notPackage",
  "badFile",
  "badItem",
  "empty",
  "tooMany",
  "notCommas",
  "missingColumns",
  "badQuotes",
  "extraCells",
  "missingValue",
  "badValue",
  "badGrade",
  "duplicateId",
  "duplicateCode",
  "missingParent",
  "missingItem",
  "twoParents",
  "cycle",
  "codeNeedsId",
  "idInOtherSet",
  "otherSet",
  "titleTaken",
  "tooBigWithIds",
] as const;
export const StandardsProblem = z.object({
  code: z.enum(STANDARDS_PROBLEMS),
  /** The spreadsheet row, counted as the spreadsheet does; absent for CASE. */
  row: z.number().int().optional(),
  /** The CASE item: its code, or else its ID or place in the file. */
  item: z.string().optional(),
  detail: z.string().optional(),
});
export type StandardsProblem = z.infer<typeof StandardsProblem>;
const Problem = z.object({ kind: z.literal("problem"), problem: StandardsProblem });

const Listed = Standard.pick({
  code: true,
  text: true,
  subject: true,
  grades: true,
  type: true,
}).extend({
  /** Its parent's code, or its text when it has none; null at the top. */
  parent: z.string().nullable(),
});
/** What an import saves on the set itself, besides the day. */
const SetFields = StandardSet.pick({ title: true, notice: true, url: true });
/** `before` holds the old value of each field that changes, and no other. */
const Revised = Listed.extend({ before: Listed.partial() });
export type StandardsListed = z.infer<typeof Listed> &
  Partial<Pick<z.infer<typeof Revised>, "before">>;
const changes = <T extends z.ZodType>(item: T) =>
  z.object({ count: z.number().int(), first: z.array(item).max(PREVIEW_LISTED) });
export const StandardsPreview = SetFields.extend({
  kind: z.literal("ready"),
  /** The set's old value of each of its own fields that changes. */
  before: SetFields.partial(),
  /** The set this updates, by its title today; null for a new set. */
  updates: z.string().nullable(),
  added: changes(Listed),
  changed: changes(Revised),
  /** Retired standards the file has again. */
  returned: changes(Revised),
  retired: changes(Listed),
  unchanged: z.number().int(),
  /** The order of the standards changes. */
  moved: z.boolean(),
  /** Codes two or more items share: allowed in CASE, where the ID tells them apart. */
  repeatedCodes: z.array(z.string()),
  /** Saving would change nothing. */
  upToDate: z.boolean(),
  /** What the preview was made from. Saving sends it back, and refuses if the file or the set has changed. */
  fingerprint: z.string(),
});
export type StandardsPreview = z.infer<typeof StandardsPreview>;

/** A standard on a unit or an assignment (issue 607), in its current wording. */
export const TaggedStandard = Standard.pick({
  id: true,
  code: true,
  text: true,
  retired: true,
}).extend({
  /** New work may still be tagged with it: current, in a set that is on, and not a heading. */
  pickable: z.boolean(),
  /** Its set's licence or copyright notice, shown wherever the standard is. */
  notice: StandardSet.shape.notice,
});
export type TaggedStandard = z.infer<typeof TaggedStandard>;

/** The standards an editor saves on a unit or an assignment, all of them. Left out, they stay as they are. */
export const StandardIds = z.array(NoNul.min(1)).max(500).optional();
/** An edit that lists the standards replaces them, so it says which version it replaces. */
export const saysVersion = (draft: {
  id?: string | undefined;
  standardIds?: string[] | undefined;
  version?: string | undefined;
}) => !draft.id || !draft.standardIds || draft.version !== undefined;

/** How many standards the picker loads at a time. */
export const STANDARDS_PAGE = 25;
const Named = Standard.pick({ id: true, code: true, text: true });
/** A standard as the picker lists it, with where it sits in its set. */
export const StandardChoice = Named.extend({
  setTitle: z.string(),
  notice: StandardSet.shape.notice,
  /** The headings it is under, the widest first. */
  headings: z.array(Named),
});
export type StandardChoice = z.infer<typeof StandardChoice>;

/** How far a class is with a standard (issue 608), the furthest first. A standard shows only the furthest. */
export const COVERAGE_STATES = ["assessed", "taught", "planned", "notCovered"] as const;
export const CoverageState = z.enum(COVERAGE_STATES);
export type CoverageState = z.infer<typeof CoverageState>;
/** How many standards the coverage view loads at a time. Most classes have fewer. */
export const COVERAGE_PAGE = 100;
/** A unit or an assignment tagged with a standard. */
export const TaggedWork = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("unit"),
    id: Id,
    title: z.string(),
    hidden: z.boolean(),
  }),
  z.object({ kind: z.literal("assignment"), id: Id, title: z.string() }),
]);
export type TaggedWork = z.infer<typeof TaggedWork>;
export const CoveredStandard = StandardChoice.extend({
  retired: Standard.shape.retired,
  /** Its set is on. */
  active: StandardSet.shape.active,
  state: CoverageState,
  work: z.array(TaggedWork),
});
export type CoveredStandard = z.infer<typeof CoveredStandard>;

/** Curriculum standard sets (issue 606). Staff whose role allows `manageStandards`. */
export const standardsProcedures = {
  sets: api
    .route({
      method: "GET",
      path: "/standards/sets",
      summary: "The school's standard sets, with how many standards each has",
    })
    .errors({ FORBIDDEN: {} })
    .output(z.array(StandardSetSummary)),
  list: api
    .route({
      method: "GET",
      path: "/standards/sets/{setId}",
      summary: "One set's current standards, each heading before what is under it",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ setId: id }))
    .output(z.array(Standard)),
  preview: postRead
    .route({
      method: "POST",
      path: "/standards/imports/preview",
      summary:
        "What importing this link or file would change. Saves nothing. A link must be on the public internet",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(ImportInput)
    .output(z.discriminatedUnion("kind", [Problem, StandardsPreview])),
  import: api
    .route({
      method: "POST",
      path: "/standards/imports",
      summary:
        "Save a previewed import. Answers `stale` and saves nothing when the file or the set changed since the preview",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(ImportInput.extend({ fingerprint: z.string().max(100) }))
    .output(
      z.discriminatedUnion("kind", [
        Problem,
        z.object({ kind: z.literal("stale") }),
        z.object({ kind: z.literal("saved"), set: StandardSetSummary }),
      ]),
    ),
  setActive: api
    .route({
      method: "PATCH",
      path: "/standards/sets/{setId}",
      summary: "Turn a set on or off. Off hides it from pickers and changes nothing else",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ setId: id, active: z.boolean() }))
    .output(z.object({ ok: z.literal(true) })),
  choices: api
    .route({
      method: "GET",
      path: "/sections/{sectionId}/standards",
      summary:
        "Standards the class's teachers can tag its work with, a page at a time: the ones for its subject and grade, or a search of every set that is on",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(
      z.object({
        sectionId: SectionId,
        /** Every word must be in the standard's code or text, or in a heading above it. */
        query: NoNul.max(200).optional(),
        offset: z.coerce.number().int().min(0).max(1_000_000).optional(),
      }),
    )
    .output(
      z.object({
        choices: z.array(StandardChoice).max(STANDARDS_PAGE),
        total: z.number().int(),
        /** Without a search: these match the class. False when none do, so these are all the school's. */
        forClass: z.boolean(),
        /** Of the sets that are on: pages with different versions, or totals, don't make one list. Empty when the page is. */
        version: z.string(),
      }),
    ),
  coverage: api
    .route({
      method: "GET",
      path: "/sections/{sectionId}/standards/coverage",
      summary:
        "Which standards a class has assessed, taught, planned or not covered, worked out from the standards on its units and assignments, a page at a time",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(
      z.object({
        sectionId: SectionId,
        offset: z.coerce.number().int().min(0).max(1_000_000).optional(),
      }),
    )
    .output(
      z.object({
        /** The current standards of the sets that are on for its subject and grade, and any other its work has. */
        standards: z.array(CoveredStandard).max(COVERAGE_PAGE),
        /** Over all pages. */
        counts: z.record(CoverageState, z.number().int()),
        /** A set that is on has standards for the class's subject and grade. Without one, nothing is "not covered". */
        forClass: z.boolean(),
      }),
    ),
};
