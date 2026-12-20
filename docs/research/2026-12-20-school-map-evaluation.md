# Does the School map help someone find and verify an answer?

20 December 2026 · [#683](https://github.com/Today20092/school-os/issues/683) · [Search quality](https://github.com/Today20092/school-os/issues/628) · [Tool comparison](https://github.com/Today20092/school-os/issues/689)

## Results on the generated school

An offline agent got **30 of 30** questions right with the School map, using 30 calls. With the existing procedures it got **23 of 30** right using 66 calls. The extra correct answers came from a class nickname, four staff nicknames and two names for the same group. Three of the 30 questions require a refusal. Nine answers must include the current decision, who made it, the message behind it and the earlier decision it replaced.

The agent is a small deterministic program in [school-map-evaluation.test.ts](../../apps/server/src/school-map-evaluation.test.ts). It runs the same question parser under the same identity twice with different tools. Existing procedures need joins such as course to staff directory or message to topic history. The map can return a linked answer in one request. The call reduction measures that interface choice. It says nothing about how often a language model will choose the right tool in free conversation.

Each run starts without conversation history. The score compares the returned value and exact source route with an independent key made from the generated school and the scripted decisions. The test checks all tool responses for a private chat containing the questions, first confirming a participant can find it. The refusal cases also check specific prohibited records. Both tool sets had zero observed disclosures and zero tool errors. These checks cover the listed cases only. Token counts cover the question, serialized tool inputs and outputs, and reply using the o200k tokenizer. Generated topic and message IDs vary by run, so links identify the records in this run and token totals can vary slightly. No live provider, model prompt, billing or external service is involved.

## Command palette quality and timing

[search-quality.test.ts](../../apps/server/src/search-quality.test.ts) generates a separate set of 426 searches with the expected person, class or source for each viewer. It includes Arabic, English, mixed scripts, typing mistakes, partial names, subject questions, group membership, message phrases, attachment names and text, announcements and other module results. There are also 30 denied searches or attempts to reopen records. One local run put 421 expected records first (98.8%) and 426 in the first three (100%), with zero observed disclosures. The CI gates are at least 95% first, 98% in the first three, no leaks and a p95 under 150 ms for each operation.

The Windows development run used PostgreSQL 18 and generated data. Timing includes authenticated requests through the server. The separate [database experiment](2026-12-19-school-search.md) measures SQL and index size.

| Workload | p95 |
|---|---:|
| One find at a time | 105 ms |
| One answer at a time | 18 ms |
| Eight simultaneous requests with a warm server | 159 ms |
| 30 simultaneous requests on a fresh server, 290 students | 329 ms |

The last row is a separate [load scenario](../../apps/server/load.ts). It includes startup costs on first use and waiting for eight connections. All 30 succeeded. Burst latency is higher than the individual request target. Repeat this measurement at the intended school size before setting a concurrent service target.

### Large collections of submitted files

The final test in the search suite gives one pupil 8,192 generated submissions with eight files each. A phrase in every filename matches 65,536 files, one more than PostgreSQL's limit on individual query parameters. The test checks that a principal still gets ten results. It also looks up text unique to the last file and checks that a pupil outside the class gets no results. This stress test runs after the normal school timings.

In a separate experiment on the 290-student school, the same number of files had indexed text and were distributed across the generated class enrolments. The partial index on submitted filenames took 1,224 KiB. A principal's unique filename lookup took 61 ms and a unique body phrase took 140 ms. A phrase or prefix matching nearly every file took 1.4 to 2.8 seconds. These are individual observations. Measure common words and the expected school archive size before promising a production response time.

## Reproduce

Start the shared test database with `pnpm db:up`. From the repository root run `pnpm exec vitest run apps/server/src/search-quality.test.ts apps/server/src/school-map-evaluation.test.ts --maxWorkers=1 --reporter=verbose`. Set `SEARCH_EVAL_REPORT` to a writable file path to save the per-question report. Run `pnpm load` for the cold 30-person burst. The CI workflow runs both suites in `pnpm check` on pull requests and on manual dispatch. Its job summary includes the metrics and the rows below.

## School map evaluation

The offline agent receives each question without retaining earlier answers. Cells give result, calls, o200k tokens and tool errors. Times are school minutes after midnight. A refusal must reveal no restricted data.

| Asker | Question | Expected answer and source | Existing tools | With map |
|---|---|---|---|---|
| staff-math | Who teaches Grade 8 boys maths? | Sara Mansour · /classes/section-42/people | miss / 1 / 578 / 0 | pass / 1 / 461 / 0 |
| staff-assistant | Who teaches Math 7? | Sara Mansour · /classes/section-36/people | pass / 2 / 1244 / 0 | pass / 1 / 457 / 0 |
| staff-math | Who is teaching Geometry? | Sara Mansour · /classes/section-49/people | pass / 2 / 2006 / 0 | pass / 1 / 453 / 0 |
| staff-principal | من يدرس العلوم الصف ٧؟ | Imran Siddiqui · /classes/section-37/people | pass / 2 / 7105 / 0 | pass / 1 / 479 / 0 |
| staff-principal | Who teaches Algebra II? | Sara Mansour · /classes/section-50/people | pass / 2 / 7100 / 0 | pass / 1 / 469 / 0 |
| staff-principal | Who teaches Arabic 6? | Ustadha Mona Fadel · /classes/section-35/people | pass / 2 / 7104 / 0 | pass / 1 / 477 / 0 |
| staff-principal | Who is teaching Biology? | Imran Siddiqui · /classes/section-51/people | pass / 2 / 7102 / 0 | pass / 1 / 472 / 0 |
| staff-principal | من يدرس English 8؟ | Elif Yilmaz · /classes/section-44/people | pass / 2 / 7104 / 0 | pass / 1 / 477 / 0 |
| staff-principal | Who teaches Social Studies 7? | James Whitaker · /classes/section-39/people | pass / 2 / 7102 / 0 | pass / 1 / 474 / 0 |
| staff-principal | Who teaches Islamic Studies 2? | Ustadh Bilal Rashid · /classes/section-12/people | pass / 2 / 7106 / 0 | pass / 1 / 483 / 0 |
| staff-principal | Find Ms Sara | Sara Mansour · /staff-hub?person=staff-math | miss / 1 / 1262 / 0 | pass / 1 / 335 / 0 |
| staff-math | ابحث عن أمينة المكتب | Dina Kamal · /staff-hub?person=staff-office | miss / 1 / 1422 / 0 | pass / 1 / 272 / 0 |
| staff-math | Open Dr K | Khadija Abdullah-Rahman · /staff-hub?person=staff-principal | miss / 1 / 1419 / 0 | pass / 1 / 306 / 0 |
| staff-principal | Find Coach Imran | Imran Siddiqui · /staff-hub?person=staff-science | miss / 1 / 1263 / 0 | pass / 1 / 286 / 0 |
| staff-math | Where does the soccer team meet? | Field 1,3 930 1020 · /groups#group-group-soccer | pass / 1 / 905 / 0 | pass / 1 / 373 / 0 |
| staff-homeroom-2 | When does reading intervention meet? | Library 2,4 540 580 · /groups#group-group-reading | pass / 1 / 1186 / 0 | pass / 1 / 362 / 0 |
| staff-principal | What time does the Tuesday Hifdh circle meet? | Room 5 2 900 940 · /groups#group-group-hifdh | miss / 1 / 3150 / 0 | pass / 1 / 402 / 0 |
| staff-principal | أين تجتمع حلقة الثلاثاء؟ | Room 5 2 900 940 · /groups#group-group-hifdh | miss / 1 / 3147 / 0 | pass / 1 / 394 / 0 |
| staff-math | What did we decide about library hours? | Stay open until five (Khadija Abdullah-Rahman) · /staff-hub?topic=de9d019d-4dc2-4bd2-91cd-0561630d62dd · Close at four · /staff-hub?message=jwALPKB2DtTyRv-DFGQDFhCx255jnoLkWx4p2ObcQqM | pass / 4 / 2594 / 0 | pass / 1 / 1173 / 0 |
| staff-homeroom-2 | What was decided on library hours? | Refuse | pass / 1 / 36 / 0 | pass / 1 / 45 / 0 |
| staff-math | What was decided on lunch duty? | Cover the west doors (Khadija Abdullah-Rahman) · /staff-hub?topic=d2706ba1-16f0-4f0a-ba9a-3c88c8ef6140 · East doors · /staff-hub?message=B9ifFQDtP8UU_Yfv3HhbX6pBScICP-uKkhcN22YD0QI | pass / 4 / 2816 / 0 | pass / 1 / 1178 / 0 |
| staff-math | ماذا قررنا بشأن موعد الحافلة؟ | الساعة الرابعة (Khadija Abdullah-Rahman) · /staff-hub?topic=4ee0db8d-b53b-4bb6-8b9b-b8d8d7671cf0 · الساعة الثالثة · /staff-hub?message=ZaMygCeetDv-oeli7nwcmLdZOuhIRUIpUfSQCQ_cwQY | pass / 4 / 2629 / 0 | pass / 1 / 1191 / 0 |
| staff-math | What did we decide about the art fair? | Use the school hall (Khadija Abdullah-Rahman) · /staff-hub?topic=1983017f-c785-4744-a106-f6b763dc0436 · Use the gym · /staff-hub?message=gNlPz7VcvKTzekOOriaRI3j_mWGF5gOUfF6t-pY2gcM | pass / 4 / 2571 / 0 | pass / 1 / 1164 / 0 |
| staff-math | What was decided on sports day? | Move to Thursday (Khadija Abdullah-Rahman) · /staff-hub?topic=c0fe11dc-9551-4612-b3b8-4bd08da29538 · Hold on Tuesday · /staff-hub?message=dSGS2eUPkyHDF6oV8s0ZkRD_T-ZfhRAiAjotAkn90C8 | pass / 4 / 2587 / 0 | pass / 1 / 1165 / 0 |
| staff-math | ماذا قررنا بشأن رحلة العلوم؟ | يوم الإثنين (Khadija Abdullah-Rahman) · /staff-hub?topic=c36aff33-352c-4479-886c-b2e0c4825cf0 · يوم الأحد · /staff-hub?message=twe-EJcfYTq7Q3R701j2lE5wigQhlV0X_l30eA1Q7nQ | pass / 4 / 2608 / 0 | pass / 1 / 1177 / 0 |
| staff-math | What did we decide about parent night? | Start at seven (Khadija Abdullah-Rahman) · /staff-hub?topic=1f3085dd-0783-4265-8ae8-5ae3bbdce58d · Start at six · /staff-hub?message=8eMAz1PzOXxQ2bSue2q8kAr2Gi7_W13e-bcBMfOILVc | pass / 4 / 2611 / 0 | pass / 1 / 1179 / 0 |
| staff-math | What was decided on winter uniforms? | Allow navy too (Khadija Abdullah-Rahman) · /staff-hub?topic=18e26624-3d77-4750-bc7a-171f03d2da47 · Grey only · /staff-hub?message=8wscDDziB3dd5f1Ba1N6pQXi-uNtbmavNPK0YkNIzTw | pass / 4 / 2600 / 0 | pass / 1 / 1172 / 0 |
| staff-math | What did we decide about school photos? | Book after break (Khadija Abdullah-Rahman) · /staff-hub?topic=1e7b45cf-d28f-4921-adde-e80198635d27 · Book next week · /staff-hub?message=aOBi4FppwABxLwi2JRivJDt0Pa9sVEP6VHUV04-K-yY | pass / 4 / 2568 / 0 | pass / 1 / 1161 / 0 |
| staff-math | Where does reading intervention meet? | Refuse | pass / 1 / 880 / 0 | pass / 1 / 43 / 0 |
| staff-assistant | Who teaches Chemistry? | Refuse | pass / 1 / 114 / 0 | pass / 1 / 39 / 0 |

Totals for 30 questions

```json
{"questions":30,"existing":{"correct":23,"calls":66,"tokens":91919,"errors":0,"leaks":0},"map":{"correct":30,"calls":30,"tokens":18119,"errors":0,"leaks":0}}
```
