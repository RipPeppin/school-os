import * as z from "zod";

// The target domain model (the WIP port). Every record carries a school ID (docs/features.md, "Many schools on one install").
export const Id = z.string();
export const SchoolScoped = z.object({ id: Id, schoolId: Id });
export const IsoDate = z.string().describe("YYYY-MM-DD");
export const IsoDateTime = z.string().describe("ISO 8601 date and time");
