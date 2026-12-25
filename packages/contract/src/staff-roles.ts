import * as z from "zod";
import { Ability } from "./abilities.ts";
import { PersonId, SectionId } from "./schemas.ts";

/** A named list of abilities a school gives its staff (issue 380). */
export const StaffRole = z.object({
  id: z.string().describe("Staff role identifier."),
  name: z.string().trim().min(1).max(60).describe("School name for the role."),
  abilities: z.array(Ability).describe("Abilities granted by the role."),
  /** Always allows everything, including abilities added later. A school has exactly one such role. */
  full: z.boolean().describe("Grants all current and future abilities."),
});

/** Where a role counts. */
export const RoleScope = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("school") }),
  z.object({
    kind: z.literal("grades"),
    gradeLevels: z.array(z.number().int().min(0).max(12)).min(1),
  }),
  z.object({ kind: z.literal("classes"), sectionIds: z.array(SectionId).min(1) }),
]);

/** One person holding one role. */
export const RoleGrant = z.object({ roleId: z.string(), personId: PersonId, scope: RoleScope });

const GradeLevels = RoleScope.options[1].shape.gradeLevels;

/** Who is in a group: people picked by hand, or staff the school's records put there (issue 382). */
export const GroupMembers = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("people"), personIds: z.array(PersonId) }),
  z.object({ kind: z.literal("teachers") }),
  /** Whoever teaches a class in these grades today. */
  z.object({ kind: z.literal("gradeTeachers"), gradeLevels: GradeLevels }),
]);

/** Staff who get the same roles together. Someone who joins or leaves gains or loses them at once. */
export const StaffGroup = z.object({
  id: z.string().describe("Staff group identifier."),
  name: z.string().trim().min(1).max(60).describe("School name for this staff group."),
  members: GroupMembers.describe("People or teacher selection rule defining membership."),
  roles: z
    .array(RoleGrant.pick({ roleId: true, scope: true }))
    .describe("Staff roles and scopes granted to each member."),
});

export type GroupMembers = z.infer<typeof GroupMembers>;
export type StaffGroup = z.infer<typeof StaffGroup>;
export type StaffRole = z.infer<typeof StaffRole>;
export type RoleScope = z.infer<typeof RoleScope>;
export type RoleGrant = z.infer<typeof RoleGrant>;
