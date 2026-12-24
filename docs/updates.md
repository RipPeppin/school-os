# What’s new

The public timeline and the app recap share [getUpdates()](../scripts/updates/feed.ts). A build reads the files in this checkout and its local Git history. Opening the app requires no GitHub access. There is no remote generator, school database query or paid service.

## Include a change in the next build

Once your draft PR has a number, add `scripts/updates/notes/<number>.json` to that PR. For example, a change that lets a teacher print a register could use this note.

```json
{
  "date": "2026-12-23",
  "kind": "new",
  "en": {
    "title": "Print a class register",
    "detail": "Teachers can print the attendance list for one class."
  },
  "ar": {
    "title": "طباعة سجل الصف",
    "detail": "يمكن للمعلم طباعة قائمة الحضور لصف واحد."
  }
}
```

- Use the day you wrote the note. A build with history uses the merge day when available. Keep the file in the repository after release. To correct the wording, edit that same file.
- Choose `new` for a new capability, `improved` for a change to an existing task, `fixed` for a correction and `faster` for a measured speedup. Say who can now do what. Check both languages against the actual behavior, including permissions. Never include names, school records, private messages, implementation details or issue text.
- For timing evidence, include a `benchmark` object with nonempty arrays of measured milliseconds (`before`, `after`), `unit` set to `ms`, and `en` and `ar` describing exactly what was timed and under which conditions. Link `source` to `/how-its-built/#performance` or a Markdown file under `https://github.com/Today20092/school-os/blob/main/docs/` (a full commit hash also works). Never infer a time from a PR title.
- For internal work, use a matching title such as `test:` or `refactor:`. To exclude a `feat:`, `fix:` or `perf:` change from both lists, omit its note and include `[skip updates]` in the title that reaches Git. Checked-in notes take precedence.
- Run `pnpm exec vitest run scripts/updates/feed.test.ts` and build the affected consumer. Invalid notes or duplicate source numbers fail the build. The PR number identifies a single note. A grouped highlight carries all its source numbers, so links can use the oldest source even when the wording changes.

## What each build includes

**Activity** counts distinct merged app PRs per day. The build walks the first-parent history of the checkout and compares each merge with its first parent. It recognizes GitHub merge subjects and squashes ending in `(#number)`. The day comes from the committer timestamp in its recorded offset, so the build machine’s timezone cannot shift a late merge. It says when development landed. A school may install that version later.

Automatic inclusion requires a conventional `feat`, `fix` or `perf` title, optionally scoped, and application source in the web app, server, modules, contract or UI library. Standalone commits, test-only changes, CI, tools, docs and the public site do not qualify. A reviewed source also counts, including older untyped merges and in-app help. A grouped highlight may span days. Each source contributes only to its own day.

**Highlights** describe school tasks. The reviewed array in `scripts/updates/highlights.json` covers history through `f2ecef49` (#939). It can group several PRs in one entry with a `prs` array. For subsequent merges without a note, [the automatic summaries](../scripts/updates/summary.ts) use the title and app paths to select bilingual wording for a known task and action. The build groups matching summaries on the same day. Unrecognized work still contributes to activity. It never prints Git text, invents numbers or treats performance work alone as proof of a speedup.

Automatic wording requires one clear school task. For example, “student surveys” describes surveys, and “grade 5” identifies an audience. When a title omits the task, all the app files must point to one module and the title must name a supported action there. Add a note for changes that cross several areas or need more precise wording.

The site and demo deployments fetch full history. A shallow checkout, a source archive or a Docker build without Git uses only the checked-in highlights and notes. Its activity covers those sources on their recorded note dates. To ship precise new wording there, commit the JSON note with the feature and rebuild the image from that revision. No generated file or Git directory needs copying. If neither history nor notes exist, both lists are empty.
