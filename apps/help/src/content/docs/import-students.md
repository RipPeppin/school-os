---
title: "How do I import students and families?"
---

Open **Import** in the menu. Only the office and the principal can import, and only the principal can import grades.

1. Choose what to import: **Students and families**, **Staff**, **Classes**, **Class lists** or **Grades**. Import them in that order, because each file refers to the ones before it.
2. Tap **Download the template** and copy your records into it. Keep each record's ID from your old system (student number, staff number, class code). Importing the same file again then updates records instead of adding them twice.
3. Save it as **CSV UTF-8** (in Excel: **Save As**, then **CSV UTF-8**), so Arabic names come out right. Files up to 20 MB.
4. Choose the file. If its columns have other names, match each field to a column. School-os remembers your choice for next time.
5. For students and families, answer **Needs your decision**: families school-os is not sure about. Nothing is joined unless you say so.
6. Tap **Check what will happen** (students) or read the summary (other files): how many records are added, updated or left as they are. Nothing is saved yet.
7. Tap **Import**. If anything fails, nothing from that file is saved.
8. **Download the rows left out**, fix them in the spreadsheet, and import that file again.

Importing sends no messages. Families are invited later, when you choose. School-os doesn't keep your file after it reads it.

## Classes that group students by proficiency

In **Import → Classes**, choose **Download proficiency classes template** for Arabic, Quran and Tafseer. It has a separate row for each level from Novice Low through Advanced High in grades 6–7 and 8–12. Keep the rows you need and fill in their rooms, days and times. Assign a teacher with `teacher_email` if the teacher already has the teacher role.

You can use a different `grade_band`, such as `K-2`. Keep the class's required `grade_level` within that band. Give each class its own `section_id`, then use **Import → Class lists** with that ID and each student's ID to place them in a level. The student keeps their academic grade. A class list row is skipped if the student is outside the class's grade band.
