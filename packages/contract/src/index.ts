import { oc } from "@orpc/contract";
import type { ContractRouterClient } from "@orpc/contract";
import * as z from "zod";

// Every record carries schoolId, so exports, audits and multi-school accounts never lose track of the school.
const id = z.string().min(1);

export const School = z.object({
  schoolId: id,
  name: z.string().min(1),
});

export const Person = z.object({
  id,
  schoolId: id,
  givenName: z.string().min(1),
  familyName: z.string().min(1),
  kind: z.enum(["student", "staff", "guardian"]),
});

export const Class = z.object({
  id,
  schoolId: id,
  name: z.string().min(1),
  subject: z.string().min(1),
  room: z.string().min(1),
});

export const Enrolment = z.object({
  id,
  schoolId: id,
  classId: id,
  personId: id,
  role: z.enum(["student", "teacher"]),
});

export const RosterEntry = z.object({
  enrolment: Enrolment,
  person: Person,
});

export type School = z.infer<typeof School>;
export type Person = z.infer<typeof Person>;
export type Class = z.infer<typeof Class>;
export type Enrolment = z.infer<typeof Enrolment>;
export type RosterEntry = z.infer<typeof RosterEntry>;

export const contract = {
  school: {
    current: oc
      .route({ method: "GET", path: "/school", summary: "The school this server runs" })
      .output(School),
  },
  people: {
    me: oc.route({ method: "GET", path: "/me", summary: "The signed-in person" }).output(Person),
  },
  classes: {
    mine: oc
      .route({
        method: "GET",
        path: "/me/classes",
        summary: "Classes the signed-in person teaches",
      })
      .output(z.array(Class)),
    roster: oc
      .route({ method: "GET", path: "/classes/{classId}/roster", summary: "Students in a class" })
      .errors({ NOT_FOUND: {} })
      .input(z.object({ classId: id }))
      .output(z.object({ class: Class, students: z.array(RosterEntry) })),
  },
};

export type Contract = typeof contract;
export type ApiClient = ContractRouterClient<Contract>;
export type { ModuleManifest } from "./module.ts";
