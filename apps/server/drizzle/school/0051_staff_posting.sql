-- Posting to all staff is its own ability now (issue 566): every role that posted to staff through
-- "send announcements" keeps doing so, until the school takes it away.
UPDATE "staff_role" SET "abilities" = array_append("abilities", 'postAllStaff')
WHERE 'sendAnnouncements' = ANY("abilities") AND NOT 'postAllStaff' = ANY("abilities");--> statement-breakpoint
-- The starter role for a department head, held by nobody until the school gives it. A school that
-- already named a role "Department head" keeps its own.
INSERT INTO "staff_role" ("id", "school_id", "name", "abilities", "full")
SELECT 'role-head', s.id, 'Department head', '{postStaffChannel}'::text[], false
FROM "school" s
ON CONFLICT DO NOTHING;
