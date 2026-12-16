-- Office adds and changes shared calendar events by default (issue 360), as a new school's Office does.
UPDATE "staff_role" SET "abilities" = array_append("abilities", 'manageCalendar')
WHERE "id" = 'role-office' AND NOT 'manageCalendar' = ANY("abilities");
