# Usability checks

What each main task should achieve, what has been checked, and what still needs a real person to try it. Update a row when you change a flow or watch someone use it.

**No real user has tried any of these flows yet.** Every "checked" below is an agent walking through the fake school in a browser, at desktop width and at 320 px, in English and Arabic. That finds broken steps and unclear labels. It can't tell us what a parent, teacher or office manager expects, so each flow lists the test still needed.

| Task | Who | Done when | Checked | Still needs |
| --- | --- | --- | --- | --- |
| Add school dates to my calendar (#36) | Parent, student, teacher | Due dates and events appear in the calendar app they already use | Not checked since the WIP port | A parent importing the file into Google Calendar on a computer and Apple Calendar on a phone: do the steps make sense? Do edits arrive (needs the live link)? |
| Track a school project (#31) | Staff | Each project has a stage, an owner and a next step; nothing stalls unnoticed | Not checked since the WIP port | Whether staff want this at all (not decided). If yes: do they keep next steps current? Is a list or a board their default on a computer? |
| Use the app in my language (#25) | Everyone | The language they chose is there on every device | Walkthrough: switching people loads each person's saved language (Arabic for one, English for another); a server test keeps the choice | A family member who shares a tablet with another: is "the account wins over the device" what they expect? |
| Read and reply to messages | Parent, teacher | Reply sent; unread count drops | Walkthrough | A parent replying from a phone notification link |

Rows for the other tasks (role homes, attendance, grades, imports, alerts, exports, permissions) come back with each screen's port.

## Automated checks that run

- `pnpm check`: format, lint, types, unit tests (fake server rules, menus by role, board moves, calendar dates), translation key parity, colour tokens and contrast, logical left/right classes.
- axe-core: not run since the port; run it on each ported screen in light and dark mode.
- No screen-reader test has been done (VoiceOver, TalkBack or NVDA).
