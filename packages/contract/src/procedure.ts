import { oc } from "@orpc/contract";
import * as z from "zod";
import { apiErrors } from "./errors.ts";
import { PersonId, SectionId } from "./schemas.ts";

// Every procedure can be refused for no session or too many requests (errors.ts).
export const api = oc.errors({
  UNAUTHORIZED: apiErrors.UNAUTHORIZED,
  TOO_MANY_REQUESTS: apiErrors.TOO_MANY_REQUESTS,
});

// Every record carries schoolId, so exports, audits and multi-school accounts never lose track of the school.
export const id = z.string().min(1);

export const ByStudent = z.object({ studentId: PersonId });
export const BySection = z.object({ sectionId: SectionId });
