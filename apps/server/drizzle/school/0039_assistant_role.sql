-- Seeing a class's assignments is now separate from seeing students' work and grades (issue 383):
-- roles with the second keep the first.
UPDATE "staff_role" SET "abilities" = array_append("abilities", 'viewAssignments')
WHERE 'viewWork' = ANY("abilities") AND NOT 'viewAssignments' = ANY("abilities");--> statement-breakpoint
-- A school that already named a role "Teaching assistant" keeps its own.
INSERT INTO "staff_role" ("id", "school_id", "name", "abilities", "full")
SELECT 'role-assistant', s.id, 'Teaching assistant', '{viewStudents,takeAttendance,viewAssignments}'::text[], false
FROM "school" s
ON CONFLICT DO NOTHING;
