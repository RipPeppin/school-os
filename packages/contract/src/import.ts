import { hasRole, PersonId, type Family, type Person } from "./schemas.ts";

// The CSV import rules (issue 22), used by the server.

/** A value the algorithm guarantees is there (an index in range, a row it just grouped). */
function got<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Import rules: a value that must exist is missing.");
  return value;
}

/**
 * The first item for each key, as `find` would return it. An import looks something up for every row,
 * and a `find` per row kept the server busy for seconds on a big file.
 */
export function firstBy<T>(items: Iterable<T>, key: (item: T) => string | undefined) {
  const first = new Map<string, T>();
  for (const item of items) {
    const k = key(item);
    if (k !== undefined && !first.has(k)) first.set(k, item);
  }
  return first;
}

/** Columns of the students-and-families CSV template (issue 22). */
export const IMPORT_COLUMNS = [
  "student_given_name",
  "student_family_name",
  "grade_level",
  "guardian_given_name",
  "guardian_family_name",
  "guardian_email",
  "guardian_phone",
] as const;

/** Optional columns: the school's own student number, so a re-run updates instead of adding again. */
export const IMPORT_OPTIONAL_COLUMNS = ["student_id"] as const;

/** Why a file or a row can't import. Each has its text in the app's `import.problem`. */
export const IMPORT_PROBLEMS = [
  "empty",
  "missingColumns",
  "noStudentName",
  "badGrade",
  "badEmail",
  "badPhone",
  "noContact",
  "decidedSkip",
  "required",
  "badDays",
  "badTime",
  "unknownTeacher",
  "noTeacherRole",
  "unknownSection",
  "unknownStudent",
  "noCategory",
  "badPoints",
  "badDate",
  "outsideYear",
  "readOnly",
  "editedHere",
  "badScore",
  "emailTaken",
  "ungraded",
  "categorySkipped",
] as const;
export type ImportProblem = (typeof IMPORT_PROBLEMS)[number];

/** Why a run leaves a record as it is. Each has its text in the app's `import.reason`. */
export const IMPORT_REASONS = [
  "unchanged",
  "editedHere",
  "alreadyHere",
  "alreadyEnrolled",
  "notInSchool",
  "askOffice",
  "matched",
  "joinsFamily",
  "becomesParent",
] as const;
export type ImportReason = (typeof IMPORT_REASONS)[number];

/** Where an imported record came from (#22): a re-run finds the record by its source and source ID. */
export type ImportRef = {
  kind: "person" | "section" | "lineItem";
  source: string;
  sourceId: string;
  recordId: string;
};

/** What a run will do, or did, to one record: the preview's lists and counts. */
export type ImportChange = {
  line: number;
  /** A `link` gives a parent access to a child who is already here. */
  record: "student" | "guardian" | "family" | "link";
  action: "create" | "update" | "skip";
  name: string;
  /** For a link: the child. `name` is the parent. */
  child?: string | undefined;
  /** For a student whose details change: the grade that will be saved. */
  gradeLevel?: number | undefined;
  reason?: ImportReason | undefined;
  flag?: ImportFlag | undefined;
};

/** Why the preview points a change out (#22): the person was edited in school-os since their last import, the grade is in a closed grading period, whose averages it moves, or a parent gets access to a child already here. */
export type ImportFlag = "editedSinceImport" | "closedPeriod" | "newLink";

/** A file row that can't import, with its problem code or "decidedSkip". */
export type SkippedRow = { line: number; code: ImportProblem; detail?: string | undefined };

export type ImportRow = {
  line: number;
  student: {
    givenName: string;
    familyName: string;
    gradeLevel: number;
    sourceId?: string | undefined;
  };
  guardian: {
    givenName: string;
    familyName: string;
    email?: string | undefined;
    phone?: string | undefined;
  };
};

export type RowProblem = {
  line: number;
  level: "error" | "warning";
  code: ImportProblem;
  detail?: string | undefined;
};

export type ProposedFamily = {
  key: string;
  rowLines: number[];
  /** Why these rows are one family: the shared contact. */
  matchedBy: string[];
};

export type Uncertain = {
  id: string;
  kind:
    | "sameSurnameNoContact"
    | "sharedPhoneDifferentSurnames"
    | "possibleDuplicate"
    | "sameIdDifferentDetails"
    | "sameNameNoId"
    | "guardianOtherChildren";
  lines: number[];
  /** For family questions: the proposed families involved. */
  familyKeys: string[];
  detail: string;
};

/** The office's answers to an uncertain case; "same" makes the rows one student, the one already here for a possible duplicate. */
export const DECISIONS = ["join", "separate", "skip", "add", "same"] as const;
export type Decision = (typeof DECISIONS)[number];

/**
 * RFC 4180-style CSV: quoted fields, doubled quotes, commas and newlines inside quotes. Blank rows are
 * left out unless `keepBlank`, which keeps a row's place the same as in the spreadsheet. `onBadQuote` hears
 * the row of each quote that doesn't wrap a whole cell, or never closes: it can swallow the rows after it.
 */
export function parseCsv(
  text: string,
  keepBlank = false,
  onBadQuote?: (row: number) => void,
): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  // The row a quoted cell opened on, until the comma or line break that ends the cell.
  let opened: number | undefined;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = got(src[i]);
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') {
      if (opened !== undefined || field.trim()) onBadQuote?.(rows.length + 1);
      quoted = true;
      opened = rows.length + 1;
    } else if (c === ",") {
      row.push(field);
      field = "";
      opened = undefined;
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      if (keepBlank || row.some((f) => f.trim() !== "")) rows.push(row);
      row = [];
      field = "";
      opened = undefined;
    } else {
      if (opened !== undefined && c.trim()) onBadQuote?.(opened);
      field += c;
    }
  }
  if (quoted) onBadQuote?.(rows.length + 1);
  row.push(field);
  if (row.some((f) => f.trim() !== "")) rows.push(row);
  return rows;
}

type Cell = string | number | null | undefined;

// A text cell starting with one of these runs as a formula in Excel and Sheets (CSV injection).
const formula = /^[=+\-@\t\r]/;

/** Rows as CSV: every cell quoted, text that a spreadsheet would run as a formula prefixed with '. */
export function toCsv(rows: Cell[][]) {
  const cell = (v: Cell) => {
    const text = typeof v === "string" && formula.test(v) ? `'${v}` : String(v ?? "");
    return `"${text.replaceAll('"', '""')}"`;
  };
  return rows.map((row) => row.map(cell).join(",")).join("\r\n");
}

/** An import file's header and the rows under it that hold anything, each with its row number in the spreadsheet. */
export function csvTable(text: string) {
  const [header, ...body] = parseCsv(text, true)
    .map((cells, i) => ({ line: i + 1, cells }))
    .filter((row) => row.cells.some((c) => c.trim() !== ""));
  return { header: header?.cells, body };
}

export const normalizeEmail = (v?: string) => v?.trim().toLowerCase() || undefined;
/** US numbers to their last 10 digits, so "(813) 555-0101" and "813.555.0101" match. */
export const normalizePhone = (v?: string) => {
  const digits = v?.replace(/\D/g, "") ?? "";
  return digits.length >= 10 ? digits.slice(-10) : undefined;
};

/** Which file column holds each template field, for files that don't use the template's names. */
export type ColumnMapping = Partial<Record<string, string>>;

/** Reads the CSV into rows, reporting each problem with its line number in plain words. */
export function readRows(
  text: string,
  mapping: ColumnMapping = {},
): {
  rows: ImportRow[];
  problems: RowProblem[];
} {
  const { header, body } = csvTable(text);
  const problems: RowProblem[] = [];
  if (!header) return { rows: [], problems: [{ line: 1, level: "error", code: "empty" }] };
  const headers = Object.fromEntries(header.map((h, i) => [h.trim().toLowerCase(), i]));
  const at = (field: string): number | undefined =>
    headers[(mapping[field] ?? field).trim().toLowerCase()];
  const missing = IMPORT_COLUMNS.filter((c) => at(c) === undefined);
  if (missing.length)
    return {
      rows: [],
      problems: [
        {
          line: 1,
          level: "error",
          code: "missingColumns",
          detail: missing.join(", "),
        },
      ],
    };

  const rows: ImportRow[] = [];
  body.forEach(({ cells, line }) => {
    const get = (c: (typeof IMPORT_COLUMNS)[number] | (typeof IMPORT_OPTIONAL_COLUMNS)[number]) => {
      const col = at(c);
      return col === undefined ? "" : (cells[col] ?? "").trim();
    };
    const grade = get("grade_level").toUpperCase();
    const gradeLevel = grade === "K" ? 0 : Number(grade);
    if (!get("student_given_name") || !get("student_family_name")) {
      problems.push({ line, level: "error", code: "noStudentName" });
      return;
    }
    if (!Number.isInteger(gradeLevel) || gradeLevel < 0 || gradeLevel > 12) {
      problems.push({
        line,
        level: "error",
        code: "badGrade",
        detail: get("grade_level") || undefined,
      });
      return;
    }
    const email = normalizeEmail(get("guardian_email"));
    const phone = normalizePhone(get("guardian_phone"));
    if (get("guardian_email") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email ?? "")) {
      problems.push({
        line,
        level: "warning",
        code: "badEmail",
        detail: get("guardian_email"),
      });
    }
    if (get("guardian_phone") && !phone)
      problems.push({
        line,
        level: "warning",
        code: "badPhone",
        detail: get("guardian_phone"),
      });
    if (!email && !phone) problems.push({ line, level: "warning", code: "noContact" });
    rows.push({
      line,
      student: {
        givenName: get("student_given_name"),
        familyName: get("student_family_name"),
        gradeLevel,
        ...(get("student_id") ? { sourceId: get("student_id") } : {}),
      },
      guardian: {
        givenName: get("guardian_given_name"),
        familyName: get("guardian_family_name"),
        email,
        phone,
      },
    });
  });
  return { rows, problems };
}

/**
 * Groups rows into proposed families: rows that share a guardian email or phone
 * join one family (the owner's rule, #22). Then lists what a person must confirm,
 * because nothing merges silently.
 */
export function proposeFamilies(
  rows: ImportRow[],
  existing: Person[],
  refs: ImportRef[] = [],
  knownFamilies: FamilyLinks[] = [],
) {
  // Union-find over rows, joined by shared contact.
  const parent = rows.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(got(parent[i]))));
  const byContact = new Map<string, number>();
  const via = new Map<number, Set<string>>();
  rows.forEach((row, i) => {
    for (const contact of [row.guardian.email, row.guardian.phone]) {
      if (!contact) continue;
      const seen = byContact.get(contact);
      if (seen === undefined) byContact.set(contact, i);
      else {
        parent[find(i)] = find(seen);
        for (const k of [i, seen]) via.set(k, (via.get(k) ?? new Set()).add(contact));
      }
    }
  });
  const groups = new Map<number, number[]>();
  rows.forEach((_, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), i]));
  const families: ProposedFamily[] = [...groups.values()].map((members) => ({
    key: `fam-${got(rows[got(members[0])]).line}`,
    rowLines: members.map((m) => got(rows[m]).line),
    matchedBy: [...new Set(members.flatMap((m) => [...(via.get(m) ?? [])]))],
  }));
  const here = peopleHere(existing, refs);
  const rowAt = firstBy(rows, (r) => String(r.line));
  const bySurname = firstBy(rows, (r) => r.guardian.familyName.toLowerCase());
  const rowsOf = (f: ProposedFamily) => f.rowLines.map((l) => got(rowAt.get(String(l))));
  const familyAt = firstBy(
    families.flatMap((f) => f.rowLines.map((line) => ({ line, key: f.key }))),
    (l) => String(l.line),
  );
  const familyKeyOf = (line: number) => got(familyAt.get(String(line))).key;
  const surnames = new Map(
    families.map((f) => [f, new Set(rowsOf(f).map((r) => r.guardian.familyName.toLowerCase()))]),
  );
  // A family whose students were all imported before was settled then; a re-run doesn't ask again.
  const settled = new Set(families.filter((f) => rowsOf(f).every((r) => here.knownStudent(r))));
  const uncertain: Uncertain[] = [];
  // Two families with the same surname and no shared contact may be one family with old details.
  for (let a = 0; a < families.length; a++) {
    for (let b = a + 1; b < families.length; b++) {
      const fa = got(families[a]);
      const fb = got(families[b]);
      const theirs = got(surnames.get(fb));
      const shared = [...got(surnames.get(fa))].find((s) => s && theirs.has(s));
      if (shared && !(settled.has(fa) && settled.has(fb))) {
        uncertain.push({
          id: `surname-${fa.key}-${fb.key}`,
          kind: "sameSurnameNoContact",
          lines: [...fa.rowLines, ...fb.rowLines],
          familyKeys: [fa.key, fb.key],
          // Show the surname as the file wrote it, not lowercased.
          detail: got(bySurname.get(shared)).guardian.familyName,
        });
      }
    }
  }
  // One phone shared by guardians with different surnames: a grandparent, a carpool, or a typo.
  for (const f of families.filter((x) => !settled.has(x))) {
    const phones = new Map<string, Set<string>>();
    for (const r of rowsOf(f)) {
      if (r.guardian.phone)
        phones.set(
          r.guardian.phone,
          (phones.get(r.guardian.phone) ?? new Set()).add(r.guardian.familyName.toLowerCase()),
        );
    }
    for (const [phone, names] of phones) {
      if (names.size > 1)
        uncertain.push({
          id: `phone-${f.key}-${phone}`,
          kind: "sharedPhoneDifferentSurnames",
          lines: f.rowLines,
          familyKeys: [f.key],
          detail: phone,
        });
    }
  }
  // A student who may already be in school-os: same name and grade. One found by source ID is no question.
  // Rows with the same source ID are one student, so they are one question.
  const newRows = rows.filter((r) => !here.knownStudent(r));
  const byId = new Map<string, ImportRow[]>();
  const byName = new Map<string, ImportRow[]>();
  const add = (to: Map<string, ImportRow[]>, key: string, r: ImportRow) => {
    const same = to.get(key);
    if (same) same.push(r);
    else to.set(key, [r]);
  };
  // A row with no ID is the child its own family lists by that name with one.
  const inFamily = (r: ImportRow) => keyOf(familyKeyOf(r.line), rowKey(r.student));
  const withId = new Set(newRows.filter((r) => r.student.sourceId).map(inFamily));
  for (const r of newRows) {
    if (r.student.sourceId) add(byId, r.student.sourceId, r);
    else if (!withId.has(inFamily(r)) && !here.sameStudents(r.student).length)
      add(byName, rowKey(r.student), r);
  }
  const familyKeysOf = (some: ImportRow[]) => [...new Set(some.map((r) => familyKeyOf(r.line)))];
  const asked = new Set<string>();
  for (const r of newRows) {
    const { sourceId } = r.student;
    const [match] = here.sameStudents(r.student);
    if (!match || (sourceId && asked.has(sourceId))) continue;
    if (sourceId) asked.add(sourceId);
    // The matching row first: the question names its student.
    const same = [...new Set([r, ...((sourceId && byId.get(sourceId)) || [])])];
    uncertain.push({
      id: `dup-${r.line}`,
      kind: "possibleDuplicate",
      lines: same.map((o) => o.line),
      familyKeys: familyKeysOf(same),
      detail: match.id,
    });
  }
  // A new student's ID on rows with another name or grade: one student, or a wrong ID in the file.
  for (const [sourceId, same] of byId)
    if (new Set(same.map((r) => rowKey(r.student))).size > 1)
      uncertain.push({
        id: `id-${sourceId}`,
        kind: "sameIdDifferentDetails",
        lines: same.map((r) => r.line),
        familyKeys: familyKeysOf(same),
        detail: sourceId,
      });
  // New rows with one name and grade, no ID and no shared contact: one child with two homes, or two children.
  for (const same of byName.values()) {
    const familyKeys = familyKeysOf(same);
    const { line, student } = got(same[0]);
    if (familyKeys.length > 1)
      uncertain.push({
        id: `name-${line}`,
        kind: "sameNameNoId",
        lines: same.map((r) => r.line),
        familyKeys,
        detail: `${student.givenName} ${student.familyName}`,
      });
  }
  // A guardian here listed only with children they don't already have: perhaps another person with
  // the same contact, or a second household. Asked once per guardian; a new sibling beside a known child isn't.
  const byGuardian = new Map<PersonId, ImportRow[]>();
  for (const r of rows) {
    const id = here.guardian(r.guardian)?.id;
    if (id) byGuardian.set(id, [...(byGuardian.get(id) ?? []), r]);
  }
  for (const [id, mine] of byGuardian) {
    const theirs = new Set(
      knownFamilies.filter((f) => f.guardianIds.includes(id)).flatMap((f) => f.studentIds),
    );
    if (!theirs.size) continue;
    // Their own child: found as the rest of the import finds students, or by name and grade among theirs.
    const theirChild = (r: ImportRow) => {
      const childId = here.knownStudent(r)?.id;
      return childId
        ? theirs.has(childId)
        : here.sameStudents(r.student).some((p) => theirs.has(p.id));
    };
    if (mine.some(theirChild)) continue;
    const first = got(mine[0]);
    uncertain.push({
      id: `guardian-${id}`,
      kind: "guardianOtherChildren",
      lines: mine.map((r) => r.line),
      familyKeys: familyKeysOf(mine),
      detail: `${first.guardian.givenName} ${first.guardian.familyName}`.trim(),
    });
  }
  return { families, uncertain };
}

const lower = (v: string) => v.trim().toLowerCase();
/** Several values as one map key. */
const keyOf = (...parts: (string | number | undefined)[]) => JSON.stringify(parts);

/** Of the items found in a list, the one that comes first in it. */
function earliestIn<T>(items: readonly T[]) {
  const position = new Map(items.map((item, i) => [item, i]));
  return (found: (T | undefined)[]) => {
    let first: T | undefined;
    for (const item of found)
      if (item && (!first || got(position.get(item)) < got(position.get(first)))) first = item;
    return first;
  };
}

/** Finds the people already here that a file's rows name, from indexes built once for the whole file. */
function peopleHere(people: Person[], refs: ImportRef[]) {
  const personRefs = refs.filter((r) => r.kind === "person");
  const refAt = firstBy(personRefs, (r) => keyOf(r.source, r.sourceId));
  const byId = firstBy(people, (p) => p.id);
  const byEmail = firstBy(people, (p) => {
    const email = normalizeEmail(p.email);
    return email && keyOf(email, lower(p.givenName));
  });
  const byPhone = firstBy(people, (p) => {
    const phone = normalizePhone(p.phone);
    return phone && keyOf(phone, lower(p.givenName), lower(p.familyName));
  });
  const nameAndGrade = (s: Pick<Person, "givenName" | "familyName" | "gradeLevel">) =>
    keyOf(lower(s.givenName), lower(s.familyName), s.gradeLevel);
  const students = new Map<string, Person[]>();
  for (const p of people) {
    if (!hasRole(p, "student")) continue;
    const k = nameAndGrade(p);
    const same = students.get(k);
    if (same) same.push(p);
    else students.set(k, [p]);
  }
  const firstPerson = earliestIn(people);
  const firstRef = earliestIn(personRefs);
  const personOf = (ref: ImportRef | undefined) => ref && byId.get(ref.recordId);
  /** The students here with a file row's name and grade. */
  const sameStudents = (s: ImportRow["student"]) => students.get(nameAndGrade(s)) ?? [];
  return {
    byId,
    sameStudents,
    /** Whether a run already stored this ref, so the next one keeps it as it is. */
    hasRef: (r: ImportRef) => refAt.has(keyOf(r.source, r.sourceId)),
    /** The student a row was imported as, if they're still here: by its source ID, or else by its row key. */
    knownStudent({ student: s, guardian }: ImportRow) {
      if (s.sourceId) return personOf(refAt.get(keyOf("csv", s.sourceId)));
      // Two students here with the row's name and grade: the key can't tell them apart. The parent
      // an import stored for one of them can; otherwise ask.
      const same = sameStudents(s);
      if (same.length > 1) {
        const theirs = same.filter((p) =>
          refAt.has(keyOf(GUARDIAN_SOURCE, guardianKey(p.id, guardian))),
        );
        return guardian.givenName && theirs.length === 1 ? theirs[0] : undefined;
      }
      return personOf(refAt.get(keyOf(ROW_SOURCE, rowKey(s))));
    },
    /**
     * Someone already here a file's guardian is: their email with the same given name (couples share
     * family addresses), or their phone with the same full name (families share phones).
     */
    guardian: (g: ImportRow["guardian"]) =>
      firstPerson([
        g.email ? byEmail.get(keyOf(g.email, lower(g.givenName))) : undefined,
        g.phone ? byPhone.get(keyOf(g.phone, lower(g.givenName), lower(g.familyName))) : undefined,
      ]),
    /** A guardian imported before for one of these children, found by the key the commit stored. */
    guardianByChild: (childIds: PersonId[], g: ImportRow["guardian"]) =>
      personOf(
        firstRef(childIds.map((id) => refAt.get(keyOf(GUARDIAN_SOURCE, guardianKey(id, g))))),
      ),
  };
}

/**
 * Applies the office's decisions. Returns the final families (joined where asked)
 * and the rows to skip. Throws if any uncertain case has no decision.
 */
export function applyDecisions(
  families: ProposedFamily[],
  uncertain: Uncertain[],
  decisions: Record<string, Decision>,
) {
  const undecided = uncertain.filter((u) => !decisions[u.id]);
  if (undecided.length) throw new Error(`Undecided: ${undecided.map((u) => u.id).join(", ")}`);
  let result = families.map((f) => ({ ...f, rowLines: [...f.rowLines] }));
  const skipLines = new Set<number>();
  /** Rows the office said are a student already here, by line: that student's ID. */
  const sameAs = new Map<number, PersonId>();
  /** Rows the office was asked about with one name and no ID, by line: equal for one student. */
  const childOf = new Map<number, string>();
  const familyAt = new Map(families.flatMap((f) => f.rowLines.map((l) => [l, f.key] as const)));
  for (const u of uncertain) {
    const d = decisions[u.id];
    if (u.kind === "sameNameNoId")
      u.lines.forEach((l) => childOf.set(l, d === "same" ? u.id : (familyAt.get(l) ?? u.id)));
    if (u.kind === "possibleDuplicate" && d === "same")
      u.lines.forEach((l) => sameAs.set(l, PersonId.parse(u.detail)));
    // A shared phone across surnames is either one family or a mistake to fix in the file and re-import;
    // a possible duplicate or a guardian with other children is added, linked, or left out.
    if (u.kind !== "sameSurnameNoContact" && d === "skip") u.lines.forEach((l) => skipLines.add(l));
    if (u.kind === "sameSurnameNoContact" && d === "join") {
      const [a, b] = u.familyKeys.map((k) =>
        got(
          result.find(
            (f) =>
              f.key === k ||
              f.rowLines.some((l) => families.find((x) => x.key === k)?.rowLines.includes(l)),
          ),
        ),
      );
      if (a && b && a !== b) {
        a.rowLines.push(...b.rowLines);
        a.matchedBy.push(`confirmed: ${u.detail}`);
        result = result.filter((f) => f !== b);
      }
    }
  }
  return { families: result, skipLines, sameAs, childOf };
}

/**
 * Students' import refs for rows with no student ID: keyed by the row's name and grade, so a re-run finds
 * the student a past run added or the office called the same student.
 * shortcut: the key holds the grade, so next year's file asks once more; add the template's own key if it gets one.
 */
const ROW_SOURCE = "csv-row";
const rowKey = (s: ImportRow["student"]) =>
  `${lower(s.givenName)} ${lower(s.familyName)}/${s.gradeLevel}`;

/** Guardians' import refs: the source that keys a guardian by a child, so one with no email or phone is found again. */
const GUARDIAN_SOURCE = "csv-guardian";
const guardianKey = (studentId: string, g: { givenName: string; familyName: string }) =>
  `${studentId}/${g.givenName.trim().toLowerCase()} ${g.familyName.trim().toLowerCase()}`;

/**
 * The refs a commit stores for one planned family, once its people have IDs (in plan order): each
 * student's source ID or row key, and each guardian keyed by every child of the family, so a re-run finds them all.
 */
export function importRefsFor(
  fam: ImportPlan["families"][number],
  studentIds: readonly PersonId[],
  guardianIds: readonly PersonId[],
): ImportRef[] {
  const students = fam.students.flatMap((s, i) => {
    const id = studentIds[i];
    return id ? [{ ...s, id }] : [];
  });
  return [
    ...students.map((s) => ({
      kind: "person" as const,
      ...(s.sourceId
        ? { source: "csv", sourceId: s.sourceId }
        : { source: ROW_SOURCE, sourceId: rowKey(s) }),
      recordId: s.id,
    })),
    ...fam.guardians.flatMap((g, i) => {
      const recordId = guardianIds[i];
      return recordId
        ? students.map((s) => ({
            kind: "person" as const,
            source: GUARDIAN_SOURCE,
            sourceId: guardianKey(s.id, g),
            recordId,
          }))
        : [];
    }),
  ];
}

export type FamilyLinks = Pick<Family, "id" | "studentIds" | "guardianIds">;

/** What is already here besides the people: a run lists and writes only what these don't have. */
export type KnownRecords = {
  refs?: ImportRef[];
  families?: FamilyLinks[];
  /** Which parent is linked to which child. */
  links?: readonly { guardianId: PersonId; studentId: PersonId }[];
  /** People edited in school-os since their last import: their updates are flagged. */
  edited?: readonly string[];
};

export type ImportPlan = {
  families: {
    name: string;
    /** A re-run adds to the family the known students are already in. */
    existingFamilyId?: string | undefined;
    /**
     * `existingId`: found by source ID, so updated instead of added. A child with two homes is in two
     * families with the same `key`: one person.
     */
    students: (ImportRow["student"] & {
      line: number;
      key: string;
      existingId?: PersonId | undefined;
    })[];
    /** One per person: rows repeating a guardian's name with the same email or phone are one guardian. */
    guardians: (ImportRow["guardian"] & {
      line: number;
      /** Someone already in school-os (a parent of an older child, a teacher who is a parent): reuse them. */
      existingId?: PersonId | undefined;
    })[];
  }[];
  /** Students here whose details change, once each, with the values to save. */
  updates: (Pick<ImportRow["student"], "givenName" | "familyName" | "gradeLevel"> & {
    id: PersonId;
  })[];
  /** People here who gain the parent role. */
  newParents: PersonId[];
  rowsSkipped: SkippedRow[];
  changes: ImportChange[];
};

type Named = { givenName: string; familyName: string; existingId?: PersonId | undefined };
/** A change while the plan is made: who it is about, named once every row's updates are known. */
type Draft = Omit<ImportChange, "name" | "child"> & { name: string | Named; child?: Named };

/** How much a row does to a student: their details, only their stored ID, or nothing. */
const weight = (c: Draft) => (c.action === "skip" ? 0 : c.reason === "matched" ? 1 : 2);

/** What a commit adds, from the rows and the decided families. Storage-free, so every server adds the same. */
export function planImport(
  rows: ImportRow[],
  families: ProposedFamily[],
  skipLines: Set<number>,
  existing: Person[] = [],
  known: KnownRecords = {},
  sameAs: ReadonlyMap<number, PersonId> = new Map(),
  childOf: ReadonlyMap<number, string> = new Map(),
): ImportPlan {
  const changes: Draft[] = [];
  // One person per email address (sign-in finds people by it): a new guardian whose address someone
  // already has is added without it, keeping their phone.
  const taken = new Set(existing.flatMap((p) => normalizeEmail(p.email) ?? []));
  const here = peopleHere(existing, known.refs ?? []);
  const edited = new Set(known.edited);
  const links = new Set(known.links?.map((l) => keyOf(l.guardianId, l.studentId)));
  /** Already sees the child: the link is there, and so is the parent role it needs. */
  const linked = (guardianId: PersonId, studentId: PersonId) => {
    const guardian = here.byId.get(guardianId);
    return !!guardian && hasRole(guardian, "parent") && links.has(keyOf(guardianId, studentId));
  };
  // Where each person here is in `changes`: they may be on several rows, and are listed once.
  const studentAt = new Map<string, number>();
  const guardianAt = new Map<PersonId, number>();
  const updates = new Map<PersonId, ImportPlan["updates"][number]>();
  /** Someone here goes by their account's name as the import leaves it, never by the file's. */
  const nameOf = (p: Named) => {
    const { givenName, familyName } =
      (p.existingId && (updates.get(p.existingId) ?? here.byId.get(p.existingId))) || p;
    return `${givenName} ${familyName}`.trim();
  };
  const linking = new Set<string>();
  const linkedParents = new Set<PersonId>();
  const joining = new Set<string>();
  const rowsAt = new Map<number, number[]>();
  rows.forEach((r, i) => rowsAt.set(r.line, [...(rowsAt.get(r.line) ?? []), i]));
  const firstFamily = earliestIn(known.families ?? []);
  const familiesWith = new Map<PersonId, FamilyLinks[]>();
  for (const f of known.families ?? [])
    for (const id of f.studentIds) familiesWith.set(id, [...(familiesWith.get(id) ?? []), f]);
  // Rows with one ID that disagree: the last one's name and grade, so the same file saves the same again.
  const lastWithId = new Map(
    rows.flatMap(({ line, student }) =>
      student.sourceId && !skipLines.has(line) ? [[student.sourceId, student] as const] : [],
    ),
  );
  const planned: ImportPlan["families"] = [];
  for (const fam of families) {
    // In file order, whatever order the families were joined in.
    const famRows = [...new Set(fam.rowLines)]
      .filter((line) => !skipLines.has(line))
      .flatMap((line) => rowsAt.get(line) ?? [])
      .sort((a, b) => a - b)
      .map((i) => got(rows[i]));
    if (!famRows.length) continue;
    // A child listed once per guardian is one child: the same source ID, or else the same name and grade.
    const students = famRows
      .map((r) => {
        const { sourceId } = r.student;
        const existingId = here.knownStudent(r)?.id ?? sameAs.get(r.line);
        const child = childOf.get(r.line) ?? `line ${r.line}`;
        return {
          ...((sourceId && lastWithId.get(sourceId)) || r.student),
          line: r.line,
          existingId,
          key: existingId ?? (sourceId ? keyOf("csv", sourceId) : keyOf(child, rowKey(r.student))),
        };
      })
      // Rows with an ID first, so a child on rows with and without one keeps it.
      .sort((a, b) => Number(!a.sourceId) - Number(!b.sourceId))
      .filter(
        (st, i, all) =>
          all.findIndex((o) =>
            o.sourceId && st.sourceId
              ? o.sourceId === st.sourceId
              : rowKey(o) === rowKey(st) && childOf.get(o.line) === childOf.get(st.line),
          ) === i,
      );
    const childIds = students.flatMap((s) => s.existingId ?? []);
    const guardians = famRows
      .filter((r) => {
        const g = r.guardian;
        const same = famRows.find(
          (o) =>
            o.line < r.line &&
            ((g.email && o.guardian.email === g.email) ||
              (g.phone && o.guardian.phone === g.phone)) &&
            o.guardian.givenName === g.givenName,
        );
        return g.givenName && !same;
      })
      .map((r) => ({
        ...r.guardian,
        line: r.line,
        existingId: (here.guardian(r.guardian) ?? here.guardianByChild(childIds, r.guardian))?.id,
      }))
      .filter(
        (g, i, all) => !g.existingId || all.findIndex((o) => o.existingId === g.existingId) === i,
      )
      .map((g) => {
        if (g.existingId || !g.email) return g;
        if (taken.has(g.email)) return { ...g, email: undefined };
        taken.add(g.email);
        return g;
      });
    // A child with two homes is in two families: these rows are the one with their parent.
    const theirFamilies = childIds.flatMap((id) => familiesWith.get(id) ?? []);
    const family =
      firstFamily(
        theirFamilies.filter((f) =>
          guardians.some((g) => g.existingId && f.guardianIds.includes(g.existingId)),
        ),
      ) ?? firstFamily(theirFamilies);
    const existingFamilyId = family?.id;
    const name = `${got(famRows[0]).guardian.familyName || got(famRows[0]).student.familyName} family`;
    if (!existingFamilyId)
      changes.push({ line: got(famRows[0]).line, record: "family", action: "create", name });
    for (const s of students) {
      const before = s.existingId && here.byId.get(s.existingId);
      const same =
        before &&
        before.givenName === s.givenName &&
        before.familyName === s.familyName &&
        before.gradeLevel === s.gradeLevel;
      // New IDs from the file to store, so the next run finds this child and their parents without asking.
      const theirs = guardians.flatMap((g) =>
        before && g.existingId && linked(g.existingId, before.id) ? [{ g, id: g.existingId }] : [],
      );
      const matched =
        before &&
        importRefsFor(
          { name, students: [s], guardians: theirs.map(({ g }) => g) },
          [before.id],
          theirs.map(({ id }) => id),
        ).some((r) => !here.hasRef(r));
      const change: Draft = {
        line: s.line,
        record: "student",
        action: !before ? "create" : same && !matched ? "skip" : "update",
        name: s,
        ...(same ? { reason: matched ? "matched" : "unchanged" } : {}),
        ...(before && !same ? { gradeLevel: s.gradeLevel } : {}),
        ...(before && !same && edited.has(before.id) ? { flag: "editedSinceImport" as const } : {}),
      };
      const at = studentAt.get(s.key);
      const shown = at === undefined ? undefined : changes[at];
      if (at !== undefined && shown) {
        // On several rows: listed once, at the last one that does the most.
        const more = weight(change) - weight(shown);
        if (more < 0 || (more === 0 && change.line < shown.line)) continue;
        changes[at] = change;
      } else {
        studentAt.set(s.key, changes.length);
        changes.push(change);
      }
      if (before && !same)
        updates.set(before.id, {
          id: before.id,
          givenName: s.givenName,
          familyName: s.familyName,
          gradeLevel: s.gradeLevel,
        });
    }
    for (const g of guardians) {
      if (g.existingId) {
        if (guardianAt.has(g.existingId)) continue;
        guardianAt.set(g.existingId, changes.length);
      }
      changes.push({
        line: g.line,
        record: "guardian",
        action: g.existingId ? "skip" : "create",
        name: g,
        ...(g.existingId ? { reason: "alreadyHere" } : {}),
      });
    }
    for (const s of students)
      for (const g of guardians) {
        // A child the run adds comes with their parents, so only a child already here is listed.
        if (!s.existingId || (g.existingId && linked(g.existingId, s.existingId))) continue;
        joining.add(keyOf(family?.id, s.existingId));
        if (g.existingId) {
          joining.add(keyOf(family?.id, g.existingId));
          linkedParents.add(g.existingId);
        }
        const pair = keyOf(g.existingId ?? `line ${g.line}`, s.existingId);
        if (linking.has(pair)) continue;
        linking.add(pair);
        changes.push({
          line: Math.max(g.line, s.line),
          record: "link",
          action: "create",
          name: g,
          child: s,
          flag: "newLink",
        });
      }
    // Someone here who joins the family without a new link, which would already say so.
    for (const p of family ? [...students, ...guardians] : []) {
      const id = p.existingId;
      if (!id || joining.has(keyOf(family?.id, id))) continue;
      if (family?.studentIds.includes(id) || family?.guardianIds.includes(id)) continue;
      joining.add(keyOf(family?.id, id));
      changes.push({
        line: p.line,
        record: "family",
        action: "update",
        name: p,
        reason: "joinsFamily",
      });
    }
    planned.push({ name, existingFamilyId, students, guardians });
  }
  const newParents = [
    ...new Set(planned.flatMap((f) => f.guardians.flatMap((g) => g.existingId ?? []))),
  ].filter((id) => !hasRole(got(here.byId.get(id)), "parent"));
  for (const id of newParents) {
    const at = got(guardianAt.get(id));
    if (!linkedParents.has(id))
      changes[at] = { ...got(changes[at]), action: "update", reason: "becomesParent" };
  }
  const rowsSkipped = [...skipLines]
    .sort((a, b) => a - b)
    .map((line) => ({ line, code: "decidedSkip" as const }));
  return {
    families: planned,
    updates: [...updates.values()],
    newParents,
    rowsSkipped,
    changes: changes.map(({ child, name, ...c }) => ({
      ...c,
      name: typeof name === "string" ? name : nameOf(name),
      ...(child && { child: nameOf(child) }),
    })),
  };
}

/** The whole commit decision: read the file, propose families, apply the office's decisions. */
export function importPlanFor(
  csv: string,
  existing: Person[],
  decisions: Record<string, Decision>,
  known: KnownRecords = {},
  mapping: ColumnMapping = {},
): ImportPlan & { undecided: number } {
  const { rows, problems } = readRows(csv, mapping);
  const proposal = proposeFamilies(rows, existing, known.refs, known.families);
  const undecided = proposal.uncertain.filter((u) => !decisions[u.id]).length;
  // applyDecisions needs every decision; with any missing, there is nothing to add yet.
  if (undecided)
    return {
      families: [],
      updates: [],
      newParents: [],
      rowsSkipped: [],
      changes: [],
      undecided,
    };
  const { families, skipLines, sameAs, childOf } = applyDecisions(
    proposal.families,
    proposal.uncertain,
    decisions,
  );
  const plan = planImport(rows, families, skipLines, existing, known, sameAs, childOf);
  const unreadable = problems
    .filter((p) => p.level === "error")
    .map(({ line, code, detail }) => ({ line, code, ...(detail ? { detail } : {}) }));
  const rowsSkipped = [...unreadable, ...plan.rowsSkipped].sort((a, b) => a.line - b.line);
  return { ...plan, rowsSkipped, undecided };
}
