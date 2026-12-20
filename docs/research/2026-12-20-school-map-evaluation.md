# Does the School map help someone find and verify an answer?

20 December 2026 · [#683](https://github.com/Today20092/school-os/issues/683) · [Search quality](https://github.com/Today20092/school-os/issues/628) · [Tool comparison](https://github.com/Today20092/school-os/issues/689)

## Results on the generated school

An offline agent got **30 of 30** questions right with the School map, using 30 calls. With the existing procedures it got **23 of 30** right using 66 calls. The extra correct answers came from a class nickname, four staff nicknames and two names for the same group. Three of the 30 questions require a refusal. Nine answers must include the current decision, who made it, the message behind it and the earlier decision it replaced.

The agent is a small deterministic program in [school-map-evaluation.test.ts](../../apps/server/src/school-map-evaluation.test.ts). It runs the same question parser under the same identity twice with different tools. Existing procedures need joins such as course to staff directory or message to topic history. The map can return a linked answer in one request. The call reduction measures that interface choice. It says nothing about how often a language model will choose the right tool in free conversation.

Each run starts without conversation history. The score compares the returned value and exact source route with an independent key made from the generated school and the scripted decisions. The test checks all tool responses for a private chat containing the questions, first confirming a participant can find it. The refusal cases also check specific prohibited records. Both tool sets had zero observed disclosures and zero tool errors. These checks cover the listed cases only. Token counts cover the question, serialized tool inputs and outputs, and reply using the o200k tokenizer. Generated topic and message IDs vary by run, so links identify the records in this run and token totals can vary slightly. No live provider, model prompt, billing or external service is involved.

## Command palette quality and timing

[search-quality.test.ts](../../apps/server/src/search-quality.test.ts) generates a separate set of 424 searches with the expected person, class or source for each viewer. It includes Arabic, English, mixed scripts, typing mistakes, partial names, subject questions, group membership, message phrases, documents, announcements and other module results. There are also 26 denied searches or attempts to reopen records. One local run put 419 expected records first (98.8%) and 424 in the first three (100%), with zero observed disclosures. The CI gates are at least 95% first, 98% in the first three, no leaks and a p95 under 150 ms for each operation.

The Windows development run used PostgreSQL 18 and generated data. Timing includes authenticated requests through the server. The separate [database experiment](2026-12-19-school-search.md) measures SQL and index size.

| Workload | p95 |
|---|---:|
| One find at a time | 87 ms |
| One answer at a time | 15 ms |
| Eight simultaneous requests with a warm server | 81 ms |
| 30 simultaneous requests on a fresh server, 290 students | 360 ms |

The last row is a separate [load scenario](../../apps/server/load.ts). It includes startup costs on first use and waiting for eight connections. All 30 succeeded. Burst latency is higher than the individual request target. Repeat this measurement at the intended school size before setting a concurrent service target.

## Reproduce

Start the shared test database with `pnpm db:up`. From the repository root run `pnpm exec vitest run apps/server/src/search-quality.test.ts apps/server/src/school-map-evaluation.test.ts --maxWorkers=1 --reporter=verbose`. Set `SEARCH_EVAL_REPORT` to a writable file path to save the per-question report. Run `pnpm load` for the cold 30-person burst. The CI workflow runs both suites in `pnpm check` on pull requests and on manual dispatch. Its job summary includes the metrics and the rows below.

## School map evaluation

The offline agent receives each question without retaining earlier answers. Cells give result, calls, o200k tokens and tool errors. Times are school minutes after midnight. A refusal must reveal no restricted data.

| Asker | Question | Expected answer and source | Existing tools | With map |
|---|---|---|---|---|
| staff-math | Who teaches Grade 8 boys maths? | Sara Mansour · /classes/section-42/people | miss / 1 / 578 / 0 | pass / 1 / 461 / 0 |
| staff-assistant | Who teaches Math 7? | Sara Mansour · /classes/section-36/people | pass / 2 / 1244 / 0 | pass / 1 / 457 / 0 |
| staff-math | Who is teaching Geometry? | Sara Mansour · /classes/section-49/people | pass / 2 / 2003 / 0 | pass / 1 / 453 / 0 |
| staff-principal | من يدرس العلوم الصف ٧؟ | Imran Siddiqui · /classes/section-37/people | pass / 2 / 7102 / 0 | pass / 1 / 479 / 0 |
| staff-principal | Who teaches Algebra II? | Sara Mansour · /classes/section-50/people | pass / 2 / 7097 / 0 | pass / 1 / 469 / 0 |
| staff-principal | Who teaches Arabic 6? | Ustadha Mona Fadel · /classes/section-35/people | pass / 2 / 7101 / 0 | pass / 1 / 477 / 0 |
| staff-principal | Who is teaching Biology? | Imran Siddiqui · /classes/section-51/people | pass / 2 / 7099 / 0 | pass / 1 / 472 / 0 |
| staff-principal | من يدرس English 8؟ | Elif Yilmaz · /classes/section-44/people | pass / 2 / 7101 / 0 | pass / 1 / 477 / 0 |
| staff-principal | Who teaches Social Studies 7? | James Whitaker · /classes/section-39/people | pass / 2 / 7099 / 0 | pass / 1 / 474 / 0 |
| staff-principal | Who teaches Islamic Studies 2? | Ustadh Bilal Rashid · /classes/section-12/people | pass / 2 / 7103 / 0 | pass / 1 / 483 / 0 |
| staff-principal | Find Ms Sara | Sara Mansour · /staff-hub?person=staff-math | miss / 1 / 1259 / 0 | pass / 1 / 335 / 0 |
| staff-math | ابحث عن أمينة المكتب | Dina Kamal · /staff-hub?person=staff-office | miss / 1 / 1419 / 0 | pass / 1 / 272 / 0 |
| staff-math | Open Dr K | Khadija Abdullah-Rahman · /staff-hub?person=staff-principal | miss / 1 / 1416 / 0 | pass / 1 / 306 / 0 |
| staff-principal | Find Coach Imran | Imran Siddiqui · /staff-hub?person=staff-science | miss / 1 / 1260 / 0 | pass / 1 / 286 / 0 |
| staff-math | Where does the soccer team meet? | Field 1,3 930 1020 · /groups#group-group-soccer | pass / 1 / 905 / 0 | pass / 1 / 373 / 0 |
| staff-homeroom-2 | When does reading intervention meet? | Library 2,4 540 580 · /groups#group-group-reading | pass / 1 / 1186 / 0 | pass / 1 / 362 / 0 |
| staff-principal | What time does the Tuesday Hifdh circle meet? | Room 5 2 900 940 · /groups#group-group-hifdh | miss / 1 / 3150 / 0 | pass / 1 / 402 / 0 |
| staff-principal | أين تجتمع حلقة الثلاثاء؟ | Room 5 2 900 940 · /groups#group-group-hifdh | miss / 1 / 3147 / 0 | pass / 1 / 394 / 0 |
| staff-math | What did we decide about library hours? | Stay open until five (Khadija Abdullah-Rahman) · /staff-hub?topic=5bc7b8fe-5087-4745-9f01-2e15ff7ddc52 · Close at four · /staff-hub?message=MlNmLW47ATSzpW73nUSnSTfZn9qbdnZ9oq9K92tsmv0 | pass / 4 / 2596 / 0 | pass / 1 / 1177 / 0 |
| staff-homeroom-2 | What was decided on library hours? | Refuse | pass / 1 / 36 / 0 | pass / 1 / 45 / 0 |
| staff-math | What was decided on lunch duty? | Cover the west doors (Khadija Abdullah-Rahman) · /staff-hub?topic=53c4cecc-8a14-4929-966d-84213a4cae7d · East doors · /staff-hub?message=2VW4XKP1gJurw42dz41bM6eqzC0dOJCBvnGyUAugbvs | pass / 4 / 2788 / 0 | pass / 1 / 1174 / 0 |
| staff-math | ماذا قررنا بشأن موعد الحافلة؟ | الساعة الرابعة (Khadija Abdullah-Rahman) · /staff-hub?topic=231b6a0d-430d-49b0-9c81-abe63953c0c2 · الساعة الثالثة · /staff-hub?message=iFzmVX4eJ5Px0-MIYC_5S4FVZTrYQ7OlFRTHBku4N7I | pass / 4 / 2638 / 0 | pass / 1 / 1197 / 0 |
| staff-math | What did we decide about the art fair? | Use the school hall (Khadija Abdullah-Rahman) · /staff-hub?topic=6dde93e4-7af2-4613-87af-68fa095d955d · Use the gym · /staff-hub?message=qiE2ffIxxGiT051-6-CzChpTu2YKhRtK4ewpWevEDIw | pass / 4 / 2585 / 0 | pass / 1 / 1174 / 0 |
| staff-math | What was decided on sports day? | Move to Thursday (Khadija Abdullah-Rahman) · /staff-hub?topic=50876c93-4e51-405a-ae42-ce7c3a92b4fb · Hold on Tuesday · /staff-hub?message=va6RTvTUYuKSNKV8Eq56otA7Gffa0VPSTOhO02gnCT8 | pass / 4 / 2568 / 0 | pass / 1 / 1164 / 0 |
| staff-math | ماذا قررنا بشأن رحلة العلوم؟ | يوم الإثنين (Khadija Abdullah-Rahman) · /staff-hub?topic=13efb39f-0546-4914-9bec-30d39658e878 · يوم الأحد · /staff-hub?message=Q280ua8uQ80Asmu9D5Lrj_866r3QlGTrNiMoFsgDHjc | pass / 4 / 2573 / 0 | pass / 1 / 1170 / 0 |
| staff-math | What did we decide about parent night? | Start at seven (Khadija Abdullah-Rahman) · /staff-hub?topic=1468a6cb-bafd-422b-bcee-8eacd8719126 · Start at six · /staff-hub?message=4rvlJcN1t9cZXloiT4FYcK12fYIYe75bXJeZOeE6VJg | pass / 4 / 2577 / 0 | pass / 1 / 1170 / 0 |
| staff-math | What was decided on winter uniforms? | Allow navy too (Khadija Abdullah-Rahman) · /staff-hub?topic=a40cc11e-3e5f-4aa9-aff1-fd8068de5bc0 · Grey only · /staff-hub?message=gBY_VvF3Tqc-KvSHrjYiOVEbL8bS0LgTqN3S_Cwot0I | pass / 4 / 2602 / 0 | pass / 1 / 1173 / 0 |
| staff-math | What did we decide about school photos? | Book after break (Khadija Abdullah-Rahman) · /staff-hub?topic=7b303590-f9e2-4ac7-9abd-001b1a6f700f · Book next week · /staff-hub?message=59Sq7O6MykGgfibK51WGxmgEr9eal2QO_y9yVieV1dg | pass / 4 / 2592 / 0 | pass / 1 / 1175 / 0 |
| staff-math | Where does reading intervention meet? | Refuse | pass / 1 / 880 / 0 | pass / 1 / 43 / 0 |
| staff-assistant | Who teaches Chemistry? | Refuse | pass / 1 / 114 / 0 | pass / 1 / 39 / 0 |

Totals for 30 questions

```json
{"questions":30,"existing":{"correct":23,"calls":66,"tokens":91818,"errors":0,"leaks":0},"map":{"correct":30,"calls":30,"tokens":18133,"errors":0,"leaks":0}}
```
