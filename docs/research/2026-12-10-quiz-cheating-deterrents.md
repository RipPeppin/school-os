# How far should quizzes go to stop cheating?

Question from [#99](https://github.com/Today20092/school-os/issues/99). Checked 2026-12-10.

## Not verified

- Google's locked mode for quizzes (Google Forms in Classroom) and which devices it needs. Its help page (`support.google.com/edu/classroom/answer/10155163`) returned 404.
- What the Canvas quiz log records. The Instructure guide link now opens an unrelated article.
- The prices and current terms of Respondus, Honorlock and Proctorio. Not read.

## Findings

- **A web page cannot lock the computer.** A page can only notice that it was hidden or left full screen, through the Page Visibility API (`visibilitychange`) and the Fullscreen API (`fullscreenchange`). Blocking other apps or screen recording needs a separate app.
- **Safe Exam Browser does not list ChromeOS.** Its overview says it works "on all three platforms Windows, macOS and iOS" ([SEB overview](https://safeexambrowser.org/about_overview_en.html)). Its download page lists the same three, with Windows 10 (1803 or newer) and Windows 11 ([SEB downloads](https://safeexambrowser.org/download_en.html)). Neither page mentions ChromeOS or Chromebooks. This is an absence, not a statement, so a ChromeOS test is still needed before anyone builds Locked mode.
- **Commercial proctoring arrives through LTI.** Respondus, Honorlock and Proctorio link into Canvas over LTI, so in school-os they belong to the LTI platform ([#37](https://github.com/Today20092/school-os/issues/37)), not to the quizzes module.

## Decision (owner, 2026-12-10)

1. **Built into `quizzes` (level 1):** a time limit, shuffled questions and answers, one question at a time, an access code, and a log when the student leaves the tab or full screen. The log only informs the teacher; the attempt is never flagged or ended.
2. **Locked mode (Safe Exam Browser):** later. The pilot school's students use Chromebooks, so it needs a ChromeOS check, or Google's locked mode through Forms, first.
3. **Commercial proctoring:** through LTI (#37), off by default. Webcam proctoring records minors at home, which runs into the [privacy rules](../privacy.md).

## How level 1 works in school-os

- The quiz's settings (`timeLimit` in minutes, `shuffle`, `oneAtATime`, `accessCode`) live on `Quiz` and `QuizDraft` in `packages/contract/src/quizzes.ts`.
- `quizzes.start` begins an attempt. It needs the access code, picks the attempt's order, and starts the clock on the server. The questions stay hidden until then, so the code protects them.
- Leaving the page doesn't stop the clock, and the page hands in when time runs out. A hand-in after the limit (only possible from a tampered page) still counts, and the teacher sees the start and hand-in times.
- The leave-the-tab log comes with the hand-in and shows only to the class's staff.
