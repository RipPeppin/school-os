// Reading a standards file (issue 606): a CASE 1.1 package or the school's own spreadsheet, into one
// shape, and comparing it with the set the school has. No database and no network here.
import {
  MAX_STANDARDS,
  NoNul,
  parseCsv,
  type Standard,
  STANDARD_COLUMNS,
  type StandardsProblem,
} from "@school-os/contract";
import * as z from "zod";

/** One standard as the file has it. */
export type FileStandard = Pick<Standard, "code" | "text" | "subject" | "grades" | "type"> & {
  /** Null for a spreadsheet row with no ID yet. */
  sourceId: string | null;
  /** Its parent's place in the same list, always an earlier one. */
  parent: number | null;
  row?: number;
};
export type StandardsFile = {
  /** The CASE document's GUID; null for a spreadsheet. */
  sourceId: string | null;
  title: string;
  notice: string | null;
  standards: FileStandard[];
  repeatedCodes: string[];
};
type Read<T> = { ok: true; value: T } | { ok: false; problem: StandardsProblem };
const no = (problem: StandardsProblem): Read<never> => ({ ok: false, problem });

const text = (max: number) => NoNul.max(max);
const short = text(500).nullish();
const Ref = z.object({ identifier: text(200) });
const CfPackage = z.object({
  CFDocument: z.object({
    identifier: text(200).min(1),
    title: text(500).trim().min(1),
    subject: z.array(text(500)).nullish(),
    licenseURI: Ref.extend({ title: short }).nullish(),
  }),
  // Each item and link is parsed on its own below, so a message can name the one that is wrong.
  CFItems: z.array(z.unknown()),
  CFAssociations: z.array(z.unknown()).nullish(),
  CFDefinitions: z
    .object({
      CFLicenses: z
        .array(Ref.extend({ title: short, licenseText: text(5000).nullish() }))
        .nullish(),
    })
    .nullish(),
});
const CfItem = z.object({
  identifier: text(200).min(1),
  fullStatement: text(20_000).trim().min(1),
  humanCodingScheme: short,
  educationLevel: z.array(text(50)).nullish(),
  subject: z.array(text(500)).nullish(),
  CFItemType: short,
  CFItemTypeURI: z.object({ title: short }).nullish(),
});
const CfLink = z.object({ associationType: z.string() });
const CfChildOf = z.object({
  originNodeURI: Ref,
  destinationNodeURI: Ref,
  sequenceNumber: z.number().nullish(),
});
/** What names an item in a message when the rest of it can't be read. */
const CfLabel = z.object({ humanCodingScheme: z.string().min(1).max(500) });
const CfId = z.object({ identifier: z.string().min(1).max(200) });
const labelOf = (item: unknown, place: number) =>
  CfLabel.safeParse(item).data?.humanCodingScheme ??
  CfId.safeParse(item).data?.identifier ??
  `#${place + 1}`;
const fieldOf = (error: z.ZodError) => error.issues[0]?.path.join(".") ?? "";

/** The values that come more than once, each one time. */
function repeated(values: readonly string[]) {
  const seen = new Set<string>();
  return [...new Set(values.filter((v) => seen.size === seen.add(v).size))];
}

/**
 * Orders nodes with every parent before its children, and says which one is in a loop if some are.
 * Children keep the order of `sequence`, then the file's.
 */
function treeOrder(nodes: { parent: number | null; sequence: number }[]) {
  const children = new Map<number | null, number[]>();
  nodes.forEach((n, i) => {
    const siblings = children.get(n.parent);
    if (siblings) siblings.push(i);
    else children.set(n.parent, [i]);
  });
  const sequence = (i: number) => nodes[i]?.sequence ?? 0;
  for (const siblings of children.values()) siblings.sort((a, b) => sequence(a) - sequence(b));
  const order: number[] = [];
  // A stack, not recursion: a file can be one chain thousands deep.
  const waiting = (children.get(null) ?? []).toReversed();
  for (let i = waiting.pop(); i !== undefined; i = waiting.pop()) {
    order.push(i);
    waiting.push(...(children.get(i) ?? []).toReversed());
  }
  if (order.length === nodes.length) return { order, loop: null };
  // Whatever the walk missed is in a loop or under one: going up from it ends in the loop itself.
  const reached = new Set(order);
  let at = nodes.findIndex((_, i) => !reached.has(i));
  const passed = new Set<number>();
  while (!passed.has(at)) {
    passed.add(at);
    at = nodes[at]?.parent ?? at;
  }
  return { order, loop: at };
}

/** Puts standards in tree order, with `parent` pointing into the new list. */
function inOrder(standards: FileStandard[], order: number[]): FileStandard[] {
  const place = new Map(order.map((from, to) => [from, to]));
  return order.flatMap((from) => {
    const s = standards[from];
    return s ? [{ ...s, parent: s.parent === null ? null : (place.get(s.parent) ?? null) }] : [];
  });
}

/** "K", "KG" or "1" to "12"; other levels, such as "PK", have no grade in school-os. */
const gradeOf = (level: string) => {
  if (/^kg?$/i.test(level.trim())) return 0;
  const n = /^\d{1,2}$/.test(level.trim()) ? Number(level) : NaN;
  return n >= 1 && n <= 12 ? n : undefined;
};
const tidyGrades = (grades: number[]) => [...new Set(grades)].toSorted((a, b) => a - b);

/** Reads a CASE 1.1 CFPackage: one framework's document, items and `isChildOf` links. */
export function readCase(file: string): Read<StandardsFile> {
  let raw: unknown;
  try {
    raw = JSON.parse(file);
  } catch {
    return no({ code: "notJson" });
  }
  const parsed = CfPackage.safeParse(raw);
  if (!parsed.success) {
    // No list of items at all: a link to one item, to the list of subjects, or another file.
    const whole = z.object({ CFDocument: z.unknown(), CFItems: z.array(z.unknown()) });
    return whole.safeParse(raw).success
      ? no({ code: "badFile", detail: fieldOf(parsed.error) })
      : no({ code: "notPackage" });
  }
  const { CFDocument: doc, CFItems, CFAssociations, CFDefinitions } = parsed.data;
  if (CFItems.length === 0) return no({ code: "empty" });
  if (CFItems.length > MAX_STANDARDS)
    return no({ code: "tooMany", detail: String(CFItems.length) });

  const items: z.infer<typeof CfItem>[] = [];
  const places = new Map<string, number>();
  for (const [i, value] of CFItems.entries()) {
    const item = CfItem.safeParse(value);
    if (!item.success)
      return no({ code: "badItem", item: labelOf(value, i), detail: fieldOf(item.error) });
    if (places.has(item.data.identifier))
      return no({
        code: "duplicateId",
        item: labelOf(value, i),
        detail: item.data.identifier,
      });
    places.set(item.data.identifier, i);
    items.push(item.data);
  }

  const label = (i: number) => labelOf(items[i], i);
  const links = new Map<number, { parent: number | null; sequence: number }>();
  for (const [i, value] of (CFAssociations ?? []).entries()) {
    const link = CfLink.safeParse(value);
    if (!link.success)
      return no({ code: "badFile", detail: `CFAssociations.${i}.${fieldOf(link.error)}` });
    if (link.data.associationType !== "isChildOf") continue;
    const child = CfChildOf.safeParse(value);
    if (!child.success)
      return no({ code: "badFile", detail: `CFAssociations.${i}.${fieldOf(child.error)}` });
    const { originNodeURI: from, destinationNodeURI: to, sequenceNumber } = child.data;
    const origin = places.get(from.identifier);
    if (origin === undefined) return no({ code: "missingItem", detail: from.identifier });
    const parent = to.identifier === doc.identifier ? null : places.get(to.identifier);
    if (parent === undefined)
      return no({ code: "missingParent", item: label(origin), detail: to.identifier });
    const known = links.get(origin);
    if (known && known.parent !== parent) return no({ code: "twoParents", item: label(origin) });
    links.set(origin, { parent, sequence: sequenceNumber ?? Number.MAX_SAFE_INTEGER });
  }

  const nodes = items.map(
    (_, i) => links.get(i) ?? { parent: null, sequence: Number.MAX_SAFE_INTEGER },
  );
  const { order, loop } = treeOrder(nodes);
  if (loop !== null) return no({ code: "cycle", item: label(loop) });
  const standards = items.map((item, i) => ({
    sourceId: item.identifier,
    code: item.humanCodingScheme?.trim() || null,
    text: item.fullStatement,
    subject: item.subject?.[0] ?? doc.subject?.[0] ?? null,
    grades: tidyGrades((item.educationLevel ?? []).flatMap((level) => gradeOf(level) ?? [])),
    type: item.CFItemTypeURI?.title ?? item.CFItemType ?? null,
    parent: nodes[i]?.parent ?? null,
  }));
  const licence = CFDefinitions?.CFLicenses?.find(
    (l) => l.identifier === doc.licenseURI?.identifier,
  );
  return {
    ok: true,
    value: {
      sourceId: doc.identifier,
      title: doc.title,
      notice: licence?.licenseText?.trim() || licence?.title || doc.licenseURI?.title || null,
      standards: inOrder(standards, order),
      repeatedCodes: repeated(standards.flatMap((s) => s.code ?? [])),
    },
  };
}

type Column = (typeof STANDARD_COLUMNS)[number];
const CsvRow = z.object({
  id: text(200),
  code: text(200).min(1),
  text: text(20_000).min(1),
  subject: text(500),
  grade: text(200),
  parent_code: text(200),
} satisfies Record<Column, z.ZodType>);

/** "5", "K; 1; 2" or "9-12" as grades; blank is no grade in particular; undefined when it is neither. */
function csvGrades(cell: string): number[] | undefined {
  const grades: number[] = [];
  const parts = cell.replace(/\s*[-–]\s*/g, "-").split(/[;,\s]+/);
  for (const part of parts.filter(Boolean)) {
    const [from, to, ...more] = part.split("-").map(gradeOf);
    const last = part.includes("-") ? to : from;
    if (from === undefined || last === undefined || last < from || more.length) return undefined;
    for (let g = from; g <= last; g++) grades.push(g);
  }
  return tidyGrades(grades);
}

const columnName = (cell: string) =>
  cell
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

/** Whether the header is one of ours with semicolons or tabs between the columns, as some programs save. */
function notCommas(csv: string) {
  const [first = ""] = csv.replace(/^\uFEFF/, "").split(/[\r\n]/, 1);
  const cells = first.split(/[;\t]/).map((c) => columnName(c.replaceAll('"', "")));
  return STANDARD_COLUMNS.filter((c) => cells.includes(c)).length > 1;
}

/** Reads the school's own spreadsheet, saved as CSV. */
export function readStandardsCsv(
  csv: string,
  { title, notice }: { title: string; notice?: string | undefined },
): Read<StandardsFile> {
  if (notCommas(csv)) return no({ code: "notCommas" });
  let badQuote: number | undefined;
  const [header = [], ...body] = parseCsv(csv, true, (row) => (badQuote ??= row));
  if (badQuote !== undefined) return no({ code: "badQuotes", row: badQuote });
  const names = header.map(columnName);
  const missing = STANDARD_COLUMNS.filter((c) => c !== "id" && !names.includes(c));
  if (missing.length) return no({ code: "missingColumns", detail: missing.join(", ") });
  const width = names.findLastIndex(Boolean) + 1;

  const standards: (FileStandard & { code: string; row: number; parentCode: string })[] = [];
  const byCode = new Map<string, number>();
  const ids = new Set<string>();
  for (const [i, cells] of body.entries()) {
    if (cells.every((c) => !c.trim())) continue;
    const row = i + 2;
    // A comma in an unquoted cell moves the rest along, even when only an empty cell sticks out. A sheet with
    // empty columns at its end has them in the header too. Fewer cells is normal: Excel leaves out the last
    // commas of 16 rows at a time when those columns are empty (Microsoft KB 77295).
    const extra = cells.slice(width);
    if (extra.length && (cells.length !== header.length || extra.some((c) => c.trim())))
      return no({ code: "extraCells", row });
    const cell = (c: Column) =>
      // Our own download marks text such as "-5" with a quote, so a spreadsheet doesn't run it.
      (cells[names.indexOf(c)] ?? "").trim().replace(/^'(?=[=+\-@])/, "");
    const parsed = CsvRow.safeParse(Object.fromEntries(STANDARD_COLUMNS.map((c) => [c, cell(c)])));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return no({
        code: issue?.code === "too_small" ? "missingValue" : "badValue",
        row,
        detail: fieldOf(parsed.error),
      });
    }
    const { id, code, text: wording, subject, grade, parent_code: parentCode } = parsed.data;
    const grades = csvGrades(grade);
    if (!grades) return no({ code: "badGrade", row, detail: grade });
    if (byCode.has(code)) return no({ code: "duplicateCode", row, detail: code });
    if (id && ids.has(id)) return no({ code: "duplicateId", row, detail: id });
    if (id) ids.add(id);
    byCode.set(code, standards.length);
    if (standards.length === MAX_STANDARDS) return no({ code: "tooMany" });
    standards.push({
      sourceId: id || null,
      code,
      text: wording,
      subject: subject || null,
      grades,
      type: null,
      parent: null,
      row,
      parentCode,
    });
  }
  if (standards.length === 0) return no({ code: "empty" });
  for (const s of standards) {
    if (!s.parentCode) continue;
    const parent = byCode.get(s.parentCode);
    if (parent === undefined)
      return no({ code: "missingParent", row: s.row, detail: s.parentCode });
    s.parent = parent;
  }
  const { order, loop } = treeOrder(standards.map((s) => ({ parent: s.parent, sequence: 0 })));
  if (loop !== null) {
    const at = standards[loop];
    return no({ code: "cycle", ...(at ? { row: at.row, detail: at.code } : {}) });
  }
  return {
    ok: true,
    value: {
      sourceId: null,
      title,
      notice: notice || null,
      standards: inOrder(
        standards.map(({ parentCode: _parentCode, ...s }) => s),
        order,
      ),
      repeatedCodes: [],
    },
  };
}

/** A row to save: the file's standard under the ID it has, or a new one. */
export type StandardRow = Omit<Standard, "schoolId" | "setId">;

/** What a file changes in the set the school has (`existing` is empty for a new set). */
export function compare(existing: StandardRow[], file: FileStandard[], newId: () => string) {
  const known = new Map(existing.map((s) => [s.sourceId, s]));
  const inFile = new Set(file.map((s) => s.sourceId));
  // A row without an ID can't say which standard it is. If the set has its code, adding it would leave
  // the old one retired and work tagged with it stranded, so ask for the ID.
  const codes = new Map(
    existing.flatMap((s) => (s.code && !s.retired && !inFile.has(s.sourceId) ? [[s.code, s]] : [])),
  );
  for (const s of file)
    if (s.sourceId === null && s.code !== null && codes.has(s.code))
      return no({ code: "codeNeedsId", ...(s.row ? { row: s.row } : {}), detail: s.code });

  const added: StandardRow[] = [];
  const changed: { row: StandardRow; before: StandardRow }[] = [];
  const returned: typeof changed = [];
  // Two standards the set has change places. A new or retired one shifts the rest, but that is no news.
  let moved = false;
  let last = -1;
  const rows: StandardRow[] = [];
  for (const [position, s] of file.entries()) {
    const before = s.sourceId === null ? undefined : known.get(s.sourceId);
    const { code, text: wording, subject, grades, type } = s;
    const row: StandardRow = {
      id: before?.id ?? newId(),
      sourceId: s.sourceId ?? crypto.randomUUID(),
      code,
      text: wording,
      subject,
      grades,
      type,
      // Parents come first, so theirs is already in the list.
      parentId: s.parent === null ? null : (rows[s.parent]?.id ?? null),
      position,
      retired: false,
    };
    rows.push(row);
    const same =
      before &&
      (["code", "text", "subject", "type", "parentId"] as const).every(
        (k) => before[k] === row[k],
      ) &&
      before.grades.join() === grades.join();
    if (!before) added.push(row);
    else if (before.retired) returned.push({ row, before });
    else {
      if (!same) changed.push({ row, before });
      if (before.position < last) moved = true;
      last = before.position;
    }
  }
  const retired = existing.filter((s) => !s.retired && !inFile.has(s.sourceId));
  return { ok: true as const, value: { rows, added, changed, returned, retired, moved } };
}
