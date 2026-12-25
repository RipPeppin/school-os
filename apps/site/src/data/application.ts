// The founding school application: its rules run in the form and again in the Worker (worker/applications.ts).
export const planChoices = {
  hosted: "You host it for us",
  self: "We run it ourselves",
  unsure: "Not sure yet",
} as const;

export const limits = { school: 120, name: 120, role: 120, email: 254, note: 1000 } as const;
export const maxStudents = 20_000;

/** A field people can't see. Only a program that fills in every field puts something in it. */
export const trapField = "website";

export interface Application {
  school: string;
  name: string;
  role: string;
  email: string;
  students: number;
  plan: keyof typeof planChoices;
  note: string;
}
type Field = keyof Application;
export type FieldErrors = Partial<Record<Field, string>>;

// Control characters, and the marks that reorder text on screen.
const hidden = /[\p{Cc}\u202A-\u202E\u2066-\u2069]/gu;
const oneLine = (value: string) => value.replace(hidden, " ").replace(/\s+/g, " ").trim();
const lines = (value: string) =>
  value
    .split(/\r\n|\r|\n/)
    .map(oneLine)
    .join("\n")
    .trim();
const emailShape = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\.]+$/;

const isPlan = (value: string): value is Application["plan"] => Object.hasOwn(planChoices, value);

/** Checks and cleans what the form sent. Numbers may arrive as text, as a form gives them. */
export function parseApplication(
  input: unknown,
): { ok: true; value: Application } | { ok: false; errors: FieldErrors } {
  const sent = new Map<string, unknown>(
    typeof input === "object" && input !== null ? Object.entries(input) : [],
  );
  const text = (field: Field) => {
    const value = sent.get(field);
    return typeof value === "string" ? value : "";
  };
  const errors: FieldErrors = {};
  const required = (field: "school" | "name" | "role" | "email", missing: string) => {
    const value = oneLine(text(field));
    if (!value) errors[field] = missing;
    else if (value.length > limits[field])
      errors[field] = `Use ${limits[field]} characters or fewer.`;
    return value;
  };

  const school = required("school", "Enter your school's name.");
  const name = required("name", "Enter your name.");
  const role = required("role", "Enter your role at the school.");
  const email = required("email", "Enter your email address.");
  if (!errors.email && !emailShape.test(email)) {
    errors.email = "Enter a full email address, such as name@school.org.";
  }
  const digits = text("students").trim();
  const students = /^\d{1,6}$/.test(digits) ? Number(digits) : 0;
  if (students < 1 || students > maxStudents) {
    errors.students = `Enter a whole number from 1 to ${maxStudents.toLocaleString("en-US")}.`;
  }
  const plan = text("plan");
  if (!isPlan(plan)) errors.plan = "Choose a plan, or “Not sure yet”.";
  const note = lines(text("note"));
  if (note.length > limits.note) errors.note = `Use ${limits.note} characters or fewer.`;

  return Object.keys(errors).length === 0 && isPlan(plan)
    ? { ok: true, value: { school, name, role, email, students, plan, note } }
    : { ok: false, errors };
}
