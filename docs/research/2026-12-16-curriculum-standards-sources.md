# Curriculum standards: sources, formats and stable IDs

Date: 2026-12-16

Question: where can school-os get curriculum standards (Florida B.E.S.T. and the rest of Florida's standards, Common Core) in a machine-readable form, under what licence, how do they change, and how do other systems store standards and work out mastery?

Feeds [#597](https://github.com/Today20092/school-os/issues/597) (curriculum standards: import, tag work, show coverage). This note records facts and options. It makes no decisions; those go on the issue.

Versions, counts and dates are as of 2026-12-16, read from the live sources named below.

## Short answer

- **Florida publishes every one of its standard sets in CASE, free, with no key.** CPALMS (Florida's official source for standards) runs a public CASE 1.1 API at `https://www.cpalms.org/Public/ims/case/v1p1/`. One GET returns a whole subject as JSON: every benchmark with its code, text, grade, type and a permanent GUID, plus the parent links that make the tree. There is no CSV or XLSX bulk download; CASE is the only machine-readable format CPALMS publishes.
- **The text may be copied into software.** CPALMS's terms and the licence object in its CASE data both say the standards and course descriptions "may be duplicated and reproduced in accordance with Florida's public records laws".
- **The CASE data is thinner than the web page.** It has the code, statement, grade, type and tree. It lacks the clarifications, examples, access points and "date adopted or revised" that the CPALMS page for a benchmark shows.
- **GUIDs are the stable key; codes are not.** Between February and December 2026, no Florida GUID disappeared and no code moved to a different GUID. In the same period Florida changed the wording of 295 benchmarks in place under the same GUID, and added 133 benchmarks with new GUIDs. A complete overhaul (Florida Standards `MAFS.*` to B.E.S.T. `MA.*` in 2020) comes as a new framework with new codes and new GUIDs.
- **Florida changes standards several times a year.** The State Board rule that adopts them (6A-1.09401) has been amended 31 times since 1996, six of them in 2025-26. New frameworks are already published next to the current ones: "Mathematics (B.E.S.T.) (Effective 2027-2028)" and "Science (B.E.S.T.)" (grades K-2 effective 2028-29, grades 3-12 2029-30).
- **Common Core is not published machine-readable by its owners.** corestandards.org offers PDFs only. CASE copies exist in Satchel Rosetta Exchange and in the open Learning Commons download (CC BY 4.0 on the compilation). The Common Core public licence allows copying "for purposes that support the Common Core State Standards Initiative" and requires a copyright notice.
- **Other systems store a tree of groups and outcomes and link work to the leaf.** Canvas uses outcome groups and outcomes, keyed by a `vendor_guid`. Google Classroom (2026) keys every tag on the CASE GUIDs from Rosetta Exchange. Schoology uses "learning objectives" aligned to materials. All three work out a score per standard with a choice of average, decaying average, most recent or highest, and Canvas also has "n times".

## Package sizes (added 2026-12-22)

Measured for [#729](https://github.com/Today20092/school-os/issues/729), to choose a size limit for standards files. The downloads were deleted.

- **Florida's 34 packages that load.** The largest school subject is Social Studies: 1,721 items, 3.0 MiB, read in about 25 ms. Mathematics has 862 items, 1.5 MiB. A package takes 1.8 to 2.3 KB per item.
- **Florida's career and technical clusters are far larger**: 2.2 to 42 MiB, the largest being Information Technology with 19,488 items. school-os refuses all 18 at any size, because some of their items sit under two parents (`twoParents`).
- **Other states**, counted in the Learning Commons data (v1.17.0), which has items but no CASE packages: the largest frameworks are Arkansas science (5,542 items), Georgia ELA (4,831) and Maryland ELA (4,351). At Florida's size per item, Arkansas would be about 10 to 12 MiB. That is an estimate; the package itself was not measured.
- **Time.** On a developer's PC, a preview of a 15 MiB package built like Florida's blocked the server for about 0.2 s. The slow case is a spreadsheet with 20,000 long rows: 2.7 s and 1,050 MB at 20 MiB, 1.8 s and 870 MB at 15 MiB.

## Could not verify

- **The two new Florida frameworks' content.** The CPALMS API returns HTTP 500 for the packages of "Mathematics (B.E.S.T.) (Effective 2027-2028)" and the new "Science (B.E.S.T.)" (retried once). So this note cannot say whether the 2027 math keeps today's codes or GUIDs. Their document records load.
- **Science in CASE.** The current Science package (2016 NGSSS) was not downloaded or analysed; only its document record was read.
- **Rosetta Exchange contents and terms.** Its framework list and CASE API need a login, so this note did not check each Florida framework there, and did not read its registration terms. It relies on CPALMS's statement that Florida's standards are there.
- **The 1EdTech CASE Network terms page** (`1edtech.org/casenetwork/terms`) rendered no body text.
- **The Common Core public licence text** was not read live: thecorestandards.org returns HTTP 511 and corestandards.org has no licence page today. The quotes below come from the archived licence as shown in search results.
- **Schoology's mastery formulas.** Its help pages would not load; the defaults quoted below come from search results of those pages.
- **CPALMS Word and Excel exports.** CPALMS help and page menus show Word, PDF and Excel export buttons, and its downloads page returned HTTP 500. No export file was opened, so its columns are unknown.
- **Whether a private school, or school-os as open-source software, counts as an "educator" for free Rosetta exports.** Rosetta's pricing page says it charges ed-tech companies; this note does not settle which side school-os falls on, and gives no legal advice.

## 1. Florida: B.E.S.T. and the other standards on CPALMS

### Where the official text lives

FDOE calls CPALMS "the State of Florida's official source for standards. All standards for every subject area and grade level can be found here" ([FDOE Standards & Instructional Support](https://www.fldoe.org/academics/standards/)). The standards are adopted by State Board of Education Rule 6A-1.09401, which incorporates each subject's document by reference ([flrules 6A-1.09401](https://www.flrules.org/gateway/RuleNo.asp?ID=6A-1.09401)). Today's references include:

| Subject | Document in the rule |
|---|---|
| ELA | "Florida's State Academic Standards (B.E.S.T.) – English Language Arts, 2025" |
| Mathematics | "Florida's B.E.S.T. Standards Mathematics, 2026" |
| Social Studies | "Florida's State Academic Standards – Social Studies, 2026" |
| Science | "Next Generation Sunshine State Standards – Science, 2016" |
| Computer Science | "Florida's State Academic Standards – Computer Science, 2026" |

The State Board adopted the B.E.S.T. mathematics standards on 12 February 2020 ([FDOE B.E.S.T. Mathematics](https://www.fldoe.org/academics/standards/subject-areas/math-science/mathematics)). Science is being replaced: FDOE posted second-round drafts of the "B.E.S.T. K-12 Science Standards" on 26 October 2026 and held public listening sessions in September and October 2026 ([FDOE Standards Review](https://www.fldoe.org/standardsreview/index.stml)).

### Ways to get the data

| Way | What you get | Machine-readable | Access |
|---|---|---|---|
| CPALMS CASE API, `https://www.cpalms.org/Public/ims/case/v1p1/` | CASE 1.1 JSON: documents, packages (a whole subject), single items | Yes | Public. No key needed (tested 2026-12-16). |
| [Satchel Rosetta Exchange](https://rosetta.commongoodlt.com) | The same frameworks, mirrored, with exports and a CASE API | Yes | Free to browse; exports for registered educators and public agencies; API keys required |
| [Learning Commons Knowledge Graph](https://docs.learningcommons.org/knowledge-graph/using-knowledge-graph/local-files) | All US frameworks as two JSONL files (`nodes.jsonl`, 367 MB; `relationships.jsonl`) | Yes | Open download, refreshed monthly from Rosetta |
| CPALMS benchmark pages and "Print/Export Standards" reports | Full page detail; Word, PDF, Excel exports | No (documents) | Public |
| FDOE PDFs (for example [B.E.S.T. Mathematics PDF](https://cpalmsmediaprod.blob.core.windows.net/uploads/docs/standards/best/ma/mathbeststandardsfinal.pdf)) | The adopted document | No | Public |

CPALMS's own page on machine-readable standards says it "publishes its machine-readable standards data exclusively in the CASE® format", points to Satchel Rosetta Exchange (run by Common Good Learning Tools), and says "When standards are adopted or revised, CPALMS synchronizes the updated information with the Satchel Rosetta Exchange" ([CPALMS: Standards in Machine-readable Format](https://www.cpalms.org/Standards/Standards_API.aspx); content served from `/TipsTutorials/GetContentById?id=827`). That page does not mention CPALMS's own CASE endpoint. The endpoint was found in the Learning Commons data, where each Florida item's `caseIdentifierURI` points to it, for example [MA.5.NSO.1.1](https://www.cpalms.org/Public/ims/case/v1p1/CFItems/3c142b67-8bad-44d5-bb62-d37ecb91f432.json).

Endpoints tested on 2026-12-16:

- `GET .../CFDocuments`: 36 documents (K-12 subjects plus 20 career and technical education clusters), each with `identifier`, `title`, `adoptionStatus` ("Adopted" for all), `lastChangeDateTime` and a `CFPackageURI`.
- `GET .../CFPackages/{packageId}.json`: a whole subject. Mathematics (B.E.S.T.) is 1.6 MB; Social Studies 3.2 MB. Note that the package ID differs from the document ID (Mathematics: document `56a98ac7-8878-4212-a321-94b9890bca02`, package `56a98ac7-85fd-42d2-9756-ef5ce6a71de3`).
- `GET .../CFItems/{id}.json`: one item.

Florida's documents in the API today (K-12 academic subjects):

| Title | Document GUID | Last changed |
|---|---|---|
| Mathematics (B.E.S.T.) | `56a98ac7-8878-4212-a321-94b9890bca02` | 2026-11-17 |
| Mathematics (B.E.S.T.) (Effective 2027-2028) | `5ea98ac7-8878-4212-a321-94b9890bca02` | 2026-12-10 |
| English Language Arts (B.E.S.T.) | `57a98ac7-8878-4212-a321-94b9890bca02` | 2026-01-10 |
| Science | `1da98ac7-8878-4212-a321-94b9890bca02` | 2026-07-07 |
| Science (B.E.S.T.) (Grades K-2 effective 2028-2029, Grades 3-12 effective 2029-2030) | `5fa98ac7-8878-4212-a321-94b9890bca02` | 2026-12-15 |
| Social Studies | `20a98ac7-8878-4212-a321-94b9890bca02` | 2026-10-16 |

The list also has Dance, Music, Theatre, Visual Art, World Languages, Health Education, Physical Education, Computer Science, English Language Development, Gifted, Special Skills and Birth to Kindergarten.

### Fields per benchmark

**In the CASE data** (CPALMS CFItem, all fields present):

| Field | Example (MA.5.NSO.1.1) |
|---|---|
| `identifier` (GUID) | `3c142b67-8bad-44d5-bb62-d37ecb91f432` |
| `humanCodingScheme` (code) | `MA.5.NSO.1.1` |
| `fullStatement` (text) | "Express how the value of a digit in a multi-digit number with decimals to the thousandths changes if the digit moves one or more places to the left or right." |
| `educationLevel` (grades) | `["5"]`; high-school items carry `["9","10","11","12"]` |
| `CFItemTypeURI.title` and `Type` | `Standard` |
| `listEnumeration` | `1` (order within the parent) |
| `CFDocumentURI` | Mathematics (B.E.S.T.) |
| `licenseURI` | CPALMS License |
| `language`, `uri`, `lastChangeDateTime` | `en_US`, the item URL, `2025-07-01T15:16:03Z` |

`Type` is a CPALMS field outside the CASE spec. The packages have no `notes`, no `statusStartDate`/`statusEndDate`, and only `isChildOf` associations (each with a `sequenceNumber`). So the CASE data carries **no clarifications, examples, access points, or replacement links**.

**On the CPALMS benchmark page** (for example [MA.2.AR.2.2](https://www.cpalms.org/PreviewStandard/Preview/15292), content from `/PreviewStandard/LoadBenchmarkDetails?id=15292`): code and statement, examples, numbered clarifications, related access points, instructional guide, subject area ("Mathematics (B.E.S.T.)"), grade, strand ("Algebraic Reasoning"), standard (the cluster statement), "Date Adopted or Revised" (`08/20`), status ("State Board Approved"), and related courses and resources. Archived benchmarks keep their page, with status "State Board Approved - Archived" and a subject such as "Archived Science-Computer Science" ([SC.68.CS-PC.4.1](https://www.cpalms.org/PreviewStandard/Preview/8761)). The number in the page URL (15292) is a third, CPALMS-internal ID.

### Code format and hierarchy

CPALMS's coding scheme ([CPALMS Coding Scheme](https://www.cpalms.org/Standards/Standards_Coding_Schema.aspx); content from `GetContentById?id=126`) gives one pattern per subject:

| Subject | Pattern | Example built from the scheme's sample values |
|---|---|---|
| Mathematics | Subject.Grade.Strand.Standard.Benchmark | `MA.K.NSO.1.1` |
| ELA | Subject.Grade.Strand.Standard.Benchmark | `ELA.K.R.1.1` |
| Social Studies | Subject.Grade.Strand.Standard.Benchmark | `SS.K.C.1.1` |
| Science K-8 | Subject.Grade.Body of Knowledge.Big Idea.Benchmark | `SC.5.P.8.1` |
| Science 9-12 | Subject.Grade.Body of Knowledge.Standard.Benchmark | `SC` + `912` + body + standard + benchmark |
| Health | Subject.Grade.Strand.Standard.Benchmark | `HE.K.B.1.1` |
| Arts | Subject.Grade.Big Idea.Enduring Understanding.Benchmark | `MU.K.C.1.1` |
| World Languages | Subject.Grade.Performance Level.Standard.Benchmark | `WL` + grade band + `E` + `5` + `1` |

Grade bands appear as one token: `912` for 9-12, `68` for 6-8 (`MA.912.AR.1.1`, `SC.68.CS-PC.4.1`).

In the CASE tree, each subject has four levels under the document. CPALMS names them differently from its own web pages:

| CASE `Type` | What the CPALMS page calls it | Example code | Example text |
|---|---|---|---|
| Grade Level | Grade | (none) | "Grade 5" |
| Strand | Strand | `MA.5.NSO` | "Number Sense and Operations" |
| Cluster | Standard | `MA.5.NSO.1` | "Understand the place value of multi-digit numbers with decimals to the thousandths." |
| Standard | Benchmark | `MA.5.NSO.1.1` | the benchmark statement |

Item counts per package: Mathematics (B.E.S.T.) 862 items (642 benchmarks, 151 clusters, 58 strands, 11 grade levels); ELA (B.E.S.T.) 527 (335, 130, 47, 15); Social Studies 1,721 (1,432, 217, 61, 11). Grade-level nodes have no code.

### Licence and terms of use

- CPALMS Terms of Use, section 15, "Hyperlinking and Redistributing Content": "You may duplicate and reproduce the standards information and course descriptions according to Florida's state laws of public records." The same section forbids copying or framing CPALMS's *instructional resources* (lesson plans, assessments and similar), which may only be linked ([CPALMS Terms of Use](https://www.cpalms.org/terms/terms.aspx); content from `GetContentById?id=46`).
- The CASE licence object says the same: "CPALMS standards and course descriptions may be duplicated and reproduced in accordance with Florida's public records laws. © Florida State University; CPALMS is a trademark of Florida State University." ([CFLicense](https://www.cpalms.org/Public/ims/case/v1p1/CFLicenses/169f6bc7-8152-4121-a5ad-b060bb467e7a.json))
- Section 5(B) keeps the general rule for other site content: no copying "except as expressly provided by the copyright holder and the terms of the applicable license", and no removal of attribution or copyright notices.

So the standard text, codes and tree may go into software. The CPALMS name is an FSU trademark. Clarifications and examples appear on the benchmark pages, which are covered by the same "standards information" sentence. Lesson plans and other resources are not covered.

### How often they change and how versions are marked

- **The rule.** 6A-1.09401 was amended 31 times between 1996 and 2026. Six of those amendments fall in 2025-26 (9-23-25, 12-21-25, 2-24-26, 3-26-26, 5-21-26, 8-3-26). Each subject document in the rule carries a year (ELA 2025, Mathematics 2026, Social Studies 2026) ([flrules 6A-1.09401](https://www.flrules.org/gateway/RuleNo.asp?ID=6A-1.09401)).
- **A full replacement** is a new framework with new codes: 2014 Florida Standards math used `MAFS.2.OA.3.4` (dated `02/14`, [CPALMS](https://www.cpalms.org/PreviewStandard/Preview/5332)); B.E.S.T. (2020) uses `MA.2.AR.2.2`. The next replacements are already published as separate CASE documents whose titles carry the effective school year (table above).
- **Inside a framework**, CPALMS edits items in place. Each item's `lastChangeDateTime` moves; each benchmark page shows "Date Adopted or Revised". In the Mathematics package 372 items still carry a 2020 date and 352 carry 2025 or 2026. Retired items get "Archived" status on their page and drop out of the current CASE package (for example, the Computer Science benchmark marked "Discontinued after 2024-2025").
- **No version field.** The CPALMS CASE documents have no `version`, `statusStartDate` or `statusEndDate`, and every document says `adoptionStatus: "Adopted"`, including the ones effective in 2027 and later. The effective date is only in the title.

Measured change (see section 5 for the method): from February to December 2026 Florida added 133 items and changed the wording of 295 in Mathematics, ELA and Social Studies, most of them in the 2026 Social Studies revision, without changing or removing any GUID.

## 2. 1EdTech CASE

CASE (Competencies and Academic Standards Exchange) is a 1EdTech standard: an information model in JSON and a REST API to fetch it. Version 1.1 uses the base path `/ims/case/v1p1` ([CASE 1.1 specification](https://standards.1edtech.org/case/specifications/standards/v1p1)).

### Data model

From the [CASE 1.1 Best Practice and Implementation Guide](https://standards.1edtech.org/case/guides/standards/v1p1/impl):

| Entity | What it is | Key fields |
|---|---|---|
| CFPackage | One framework as a container | `CFDocument` (exactly one), `CFItems[]`, `CFAssociations[]`, optional `CFDefinitions` and `CFRubrics` |
| CFDocument | The framework's head record | `identifier`, `uri`, `title`, `creator`, `publisher`, `subject`, `adoptionStatus`, `version`, `statusStartDate`, `statusEndDate`, `licenseURI`, `caseVersion` (1.1), `frameworkType`, `lastChangeDateTime` |
| CFItem | One competency (a standard, cluster, strand…) | `identifier`, `uri`, `fullStatement` (required; may hold Markdown and LaTeX in 1.1), `humanCodingScheme` (optional code), `CFItemType`, `educationLevel`, `notes` (often clarifications), `listEnumeration`, `statusStartDate`/`statusEndDate`, `lastChangeDateTime` |
| CFAssociation | A typed link between two items, or an item and another framework's item | `associationType`, `originNodeURI`, `destinationNodeURI`, `sequenceNumber` |
| CFDefinitions | Shared vocabularies | `CFSubjects`, `CFItemTypes`, `CFConcepts`, `CFLicenses`, `CFAssociationGroupings` |

The tree is made of `isChildOf` associations: "origin is the identifier of the child CFItem; its destination is the identifier of the 'branch' CFItem". Other association types in the guide: `precedes` (progressions across grades), `isRelatedTo`, `exactMatchOf`, `isPeerOf`, `isPartOf`, `exemplar`, `hasSkillLevel`, `replacedBy`, and `isTranslationOf` (new in 1.1). Item types are free text: "The CASE spec places no limit on the vocabulary of item types". CASE 1.1 also allows an `extensions` field for data outside the spec.

### Identifiers

- `identifier` should be a GUID. "Current best practice is to never change an entity's identifier once it is established in an implemented CASE framework, even if one or more properties of the entity are later updated… changing competency identifiers would break these alignments" (guide, "identifier").
- `humanCodingScheme` is optional: "CASE consumers should not assume that ever[y] CFItem will have a humanCodingScheme value." No two items in one framework should share a code unless they are exact copies.
- "Each CFItem GUID should be included in one and only one framework, and only in a single place in the tree structure of that framework" (guide, "Competency Reswizzling").

### Change management

The guide's rules for publishers:

| Change | What the publisher should do |
|---|---|
| Complete overhaul | New framework with new GUIDs; ideally `exactMatchOf`/`isRelatedTo` links back to the old items; `statusStartDate` = date it becomes official |
| New item | New GUID in the same framework |
| Item removed | Do not delete; set `statusEndDate`; optionally mark "[DEPRECATED]" |
| Small wording change | Edit in place; keep the GUID; update `lastChangeDateTime` |
| Change of meaning | New item with a new GUID; deprecate the old; ideally a `replacedBy` association |

`adoptionStatus` values (current best practice): Draft, Pending Implementation, Implemented, Retired. Older frameworks use "Adopted" (= Implemented) and "Deprecated" (= Retired). Consumers are told to re-pull a framework when its CFDocument's `lastChangeDateTime` changes.

Florida follows the "keep GUID, edit wording" and "overhaul is a new framework" rules. It does not use `statusEndDate`, `replacedBy` or the newer status values (section 1).

### CASE Network, Satchel Rosetta Exchange and OpenSALT

- **CASE Network 2 is now Satchel Rosetta Exchange.** 1EdTech says the name "CASE Network 2" is being phased out and that "Satchel Rosetta Exchange, the platform by Common Good Learning Tools, will remain available for accessing U.S. K-12 standards and more" ([1EdTech CASE Network 2](https://www.1edtech.org/program/casenetwork2)). Common Good Learning Tools (CGLT) launched it in February 2026 ([CGLT announcement](https://commongoodlt.com/news/satchel-rosetta-exchange)).
- **Coverage.** CGLT maintains nine PK-12 subject areas for all 50 states, and the "Core Four" for 30 more countries and provinces (same source).
- **Access and price.** "CGLT operates Rosetta Exchange as a public benefit project… we ask ed-tech companies that use Rosetta as their database for standards to contribute a maintenance fee of $8,400/year", with a $6,000/year Core-4 plan and a $500 one-month trial. "The funding we receive from registered organizations allows CGLT to provide free access and exports to educators and public agencies" ([CGLT Satchel](https://commongoodlt.com/satchel)). Its CASE API (`https://rosetta.commongoodlt.com/ims/case/v1p0/...`) answers `403 Invalid credentials` without a key (tested).
- **OpenSALT** is Public Consulting Group's open-source (MIT) CASE framework server, now described as a "Learning and Employment Record (LER) registry platform", still active (last push 2026-12-05) ([opensalt/opensalt](https://github.com/opensalt/opensalt)). It is a publishing tool; it holds no state standards itself.

### Florida and Common Core in CASE

- **Florida: yes.** CPALMS publishes all Florida standards in CASE 1.1 itself (section 1), and they are mirrored in Rosetta Exchange.
- **Common Core: yes, but not from its owners.** Rosetta and Learning Commons carry "Common Core State Standards for Math" (CASE GUID `c6496676-d7cb-11e8-824f-0242ac160002`) and "Common Core State Standards for ELA" (`c64961be-d7cb-11e8-824f-0242ac160002`), jurisdiction "Multi-State". Learning Commons credits the Math framework to Common Good Learning Tools and the ELA framework to 1EdTech. Several states also publish their own Common Core-based frameworks (Hawaii, Vermont, California, D.C. and others).

### Learning Commons Knowledge Graph

The Chan Zuckerberg Initiative's Learning Commons publishes an open graph of standards from Rosetta's CASE data. It covers "K-12 Math, ELA, Science, and Social Studies standards for all 50 states and Washington, D.C., including each state's own frameworks, Common Core, and NGSS". It is refreshed monthly ([U.S. academic standards dataset](https://docs.learningcommons.org/knowledge-graph/datasets/standards/us-academic-standards)). Code is MIT; the data licence is set per dataset and per row ([licence page](https://docs.learningcommons.org/knowledge-graph/resources/license)). Every Florida and Common Core row in v1.17.0 says `license: https://creativecommons.org/licenses/by/4.0/` with an attribution such as "Florida Mathematics standards provided by CPALMS".

Each row keeps the CASE GUID (`caseIdentifierUUID`) and the source URL (`caseIdentifierURI`) next to Learning Commons's own `identifier`, which is a different UUID. Learning Commons keeps superseded frameworks and gives a new framework a new identifier. It marks one framework per state and subject `isCurrent`, from its implementation date. It warns: "Standards content may change, even under a stable framework identifier." In v1.17.0 (10 November 2026) Florida has Mathematics (B.E.S.T.), ELA (B.E.S.T.), Science, Social Studies and English Language Development. The two new Florida frameworks were published in December, after that release, so they are not in it yet.

## 3. How existing LMSs model standards

**Canvas Outcomes.** Canvas stores a tree of *outcome groups* holding *outcomes*. The CSV import has one row per group or outcome: `vendor_guid` (the stable key; Canvas makes `canvas_outcome:` IDs if none is given and advises "do not change these values once they have been assigned"), `object_type` (`outcome` or `group`), `title`, `description`, `friendly_description`, `display_name`, `calculation_method`, `calculation_int`, `parent_guids` (space-separated, so an outcome can sit in several groups), `workflow_state` (`active` or `deleted`), `mastery_points`, and rating columns (points and description pairs) ([Outcomes Import Format](https://canvas.instructure.com/doc/api/file.outcomes_csv.html)). State standards come from the Academic Benchmarks API, which needs a partner ID and key ([canvas-lms `academic_benchmark` plugin](https://github.com/instructure/canvas-lms/blob/master/gems/plugins/academic_benchmark/lib/academic_benchmark.rb)).

**Google Classroom.** Since 2026, Classroom has "learning goals". A class picks up to 5 standard sets; a piece of work can be tagged with up to 10 goals; a goal can also be linked to a rubric criterion ([Classroom Help: Use Learning Goals](https://support.google.com/edu/classroom/answer/17074065?hl=en)). Standards come only from Satchel Rosetta Exchange: "Learning goals in Classroom rely on stable globally unique identifiers (GUIDs) provided by the Satchel Rosetta Exchange". Google keeps five values per goal: document ID, document title, item ID, standard title and standard code. Any non-leaf node can be a course's standard set; any node with a code, or any leaf, can be a goal on `CourseWork`, `CourseWorkMaterial` or a `Rubric` criterion ([Classroom API: Manage learning goals](https://developers.google.com/workspace/classroom/guides/manage-learning-goals); API in developer preview, general availability expected in Q4 2026). Missing standard sets are added only through Google's partners.

**Schoology (PowerSchool).** Schoology calls them *learning objectives*. Common Core, NGSS and state standards are provided and "consistently updated"; schools, groups and teachers can add custom objectives, including by XLS or CSV import of titles and descriptions. Teachers align objectives to materials, and an objective can't be deleted while it is aligned ([Schoology: Learning objectives](https://docs.powerschool.com/SGYH/instructors/grading-in-schoology/learning-objectives)). Under "District Mastery", "your entire district will share one mastery scale and calculation method" ([District mastery](https://docs.powerschool.com/SGYH/system-administrators/district-mastery-standards-based-gradebook/district-mastery-and-the-standards-based-gradebook)).

The shared shape: a tree of groups with outcomes at the leaves, a stable external key per outcome, a many-to-many link from work (or from a rubric criterion or question) to outcomes, and a per-outcome rule that turns scores into a mastery level.

## 4. Common Core: machine-readable source and licence

- **Official site:** corestandards.org now shows only four PDFs (ELA and Math, each also in an accessible version), with the notice that "the standards are temporarily located on this page while we work to address technical challenges with CoreStandards.org" ([corestandards.org](https://corestandards.org/)). No machine-readable file is offered there.
- **Machine-readable copies:** CASE frameworks in Rosetta Exchange (API key needed for bulk) and in the open Learning Commons JSONL download (section 2).
- **Licence (archived text, see "Could not verify"):** NGA Center and CCSSO grant "a limited, non-exclusive, royalty-free license to copy, publish, distribute, and display the Common Core State Standards for purposes that support the Common Core State Standards Initiative". Copies must carry a notice naming NGA Center and CCSSO as owners ("© Copyright 2010… All rights reserved"); states that adopted the standards in full are exempt from the notice. The licence covers the standards, "not … the examples" ([archived public licence](https://webarchive.library.unt.edu/dentonfracking/20141113220026/http://www.corestandards.org/public-license/)). Learning Commons labels its Common Core rows CC BY 4.0. That licence covers Learning Commons's compilation; it does not change NGA/CCSSO's terms on the text.

## 5. Stable IDs: what to key a tag on

### What was measured

The Learning Commons export of 27 February 2026 (v1.5.0) was compared with CPALMS's live CASE packages of 16 December 2026 for Mathematics, ELA and Social Studies. Both sources carry CPALMS's GUIDs.

| Measure | Result |
|---|---|
| Florida items in February | 2,977 |
| Florida items now | 3,110 |
| February GUIDs missing now | 0 |
| Same GUID, different code | 0 |
| Same GUID, different wording (after removing HTML-entity and quote differences) | 295 |
| New GUIDs | 133, none reusing an old code (for example `SS.6.HC.1.1`, `SS.7.HC.1.1`) |

### What this shows

- **Within a framework, CPALMS's CASE GUID is stable** and the code stays with it. A Florida GUID and its code identify the same benchmark across in-place edits.
- **The wording behind a GUID does change** (295 times in ten months). A tag says "this work is aligned to benchmark X", not "to this exact sentence".
- **Across frameworks, neither key carries over.** Overhauls come as new documents (2014 `MAFS.*` to 2020 `MA.*`; the 2027 math and new science documents have new document GUIDs). Florida publishes no `replacedBy` or `exactMatchOf` links, so moving tags from an old framework to a new one is a separate mapping job. Whether the 2027 math reuses today's codes could not be checked (package returns HTTP 500).
- **A code alone is ambiguous across frameworks.** The same code could appear in the current and the 2027 math frameworks. Only the GUID (or framework + code) is unique.
- **Identifiers to avoid as keys:** the CPALMS page number (15292), and Learning Commons's own `identifier` (different from the CASE GUID).
- **Google Classroom keys tags on the Rosetta (CASE) GUID** and keeps the code and title next to it. Canvas keys on a `vendor_guid` it receives from the source.

For school-made sets (Arabic, Quran and Tafseer levels, [#358](https://github.com/Today20092/school-os/issues/358)) there is no outside GUID; the importer would have to mint one and keep it.

## 6. Mastery calculation methods in common use

| Method | Rule | Used by |
|---|---|---|
| Average | Mean of all aligned scores | Canvas `average`; Classroom "Average"; Schoology "average" (default for parent objectives) |
| Decaying average | Recent scores count more. Canvas `decaying_average` (new): running mix; each new score gets the weight `calculation_int`% (50-99), the running value the rest. Canvas `weighted_average` (old "decaying average"): latest score × w% + mean of the earlier scores × (100-w)%; default w = 65 | Canvas; Classroom "65% of the most recent score and 35% of earlier weighted scores"; Schoology default "decay rate of 75%" |
| Most recent | Latest aligned score only | Canvas `latest`; Classroom "Most recent" |
| Highest | Best aligned score | Canvas `highest` |
| n times | Only scores at or above the mastery points count; needs at least n of them (n = 1-10); result is their mean | Canvas `n_mastery` |

Canvas sources: [`rollup_score.rb`](https://github.com/instructure/canvas-lms/blob/master/app/models/rollup_score.rb) and [`outcome_calculation_method.rb`](https://github.com/instructure/canvas-lms/blob/master/app/models/outcome_calculation_method.rb). Classroom: [Help Center](https://support.google.com/edu/classroom/answer/17074065?hl=en). Schoology defaults come from search results of its help pages (not read live). Canvas's code comment on `weighted_average` notes that "decaying average" means different things to different people, so the same name can give different numbers in different products.

## What this means for school-os

Options, with trade-offs. The decisions belong on [#597](https://github.com/Today20092/school-os/issues/597).

### Import format

| Option | For | Against |
|---|---|---|
| **A. CASE JSON (a CFPackage), from a URL or a file** | One format covers Florida (CPALMS, no key), every state on Rosetta, Learning Commons and Common Core. The GUIDs come with the data. Re-import can compare `lastChangeDateTime`. Google Classroom uses the same GUIDs, so tags could line up with Classroom's. | CASE is a large spec; we would read a small part of it (document, items, `isChildOf`). CPALMS's data lacks clarifications. Some packages fail to load (the new Florida frameworks today). |
| **B. A simple CSV of our own** (columns such as `id`, `parent_id`, `code`, `text`, `grades`, `type`, `notes`) | A teacher or admin can build one in a spreadsheet for Arabic, Quran and Tafseer levels (#358) or a school's own skills. Easy to check and to translate. | The school has to make and keep IDs. No automatic link to the state's GUIDs. |
| **C. Both: CASE for published sets, CSV for the school's own** | Covers both cases with one internal shape. | Two importers to build and test. |
| **D. Learning Commons JSONL as a bulk source** | One open, CC BY file for all states and Common Core. | 367 MB for everything; a monthly lag (the new Florida frameworks are missing today); its own IDs differ from CASE's, so we would key on its `caseIdentifierUUID`. |

Nothing in the licences found blocks copying Florida's text into a school's database. CPALMS's terms point to Florida public records law. Common Core text needs the NGA/CCSSO notice, and its licence limits use to purposes that support the initiative.

### Storage shape

The shape every source shares fits in three tables or record types:

- **Standard set**: one framework. Fields: our ID, source (`case`, `csv`), the source document GUID and URL, title, subject, the effective years if known, status (current, upcoming, retired), and the source's `lastChangeDateTime`.
- **Standard**: one node of the tree. Fields: our ID, the set's ID, the source GUID (CASE `identifier`, or a minted UUID for a school set), parent, order, code (optional), text, notes or clarifications (optional), grades, type label (Strand, Cluster, Benchmark…), and the source's last-change time.
- **Alignment**: work ↔ standard (assignment, unit; later quiz question, rubric criterion).

Choices inside that shape:

| Question | Option 1 | Option 2 |
|---|---|---|
| What does a tag point to? | Our row ID, with the source GUID stored on the row. The GUID is used only when importing. | The source GUID itself. Simpler to sync with outside systems, but a school-made set needs minted GUIDs too. |
| What happens when the wording changes on re-import? | Update the text in place under the same GUID (what CASE recommends). Old work then shows the new wording. | Keep each text version with a date and show the version that was current when the work was tagged. More storage, and a page that shows text "as of" a date. |
| A standard missing on re-import? | Mark it retired and keep it, so old tags still resolve (CASE advice: never delete). | Delete it and its tags. Loses history, and goes against CASE's advice. |
| A new framework replaces an old one (2027 math)? | Import it as a new set; old tags stay on the old set; the coverage view filters by set. Teachers re-tag new work. | Offer a mapping step: match by code where both frameworks have it, and ask a person to review the matches. Florida publishes no `replacedBy` links, so matching by code is a guess. |
| One copy for every school on a server, or one per school? | One per school's database: fits ADR 0004 (a database per school) and lets a school edit or add its own sets. Each school imports the same Florida data. | A shared read-only copy in the control database: one import serves all schools. This adds a cross-database link to every tag, which ADR 0004 avoids. |

### Mastery (later step)

Store the raw score for each alignment. Then the calculation method can be a setting (per school, with a per-course override, the way Canvas and Schoology do it), and changing it recomputes mastery without losing data. Any default should name its exact formula in the interface: "decaying average" means different maths in Canvas (old and new), Classroom and Schoology.

## Sources

- CPALMS: [Standards in Machine-readable Format](https://www.cpalms.org/Standards/Standards_API.aspx), [Coding Scheme](https://www.cpalms.org/Standards/Standards_Coding_Schema.aspx), [Terms of Use](https://www.cpalms.org/terms/terms.aspx), [How do I Print or Export Standards](https://helpdesk.cpalms.org/hc/en-us/articles/360003125211-How-do-I-Print-or-Export-Standards), [CASE CFDocuments](https://www.cpalms.org/Public/ims/case/v1p1/CFDocuments), [CASE licence](https://www.cpalms.org/Public/ims/case/v1p1/CFLicenses/169f6bc7-8152-4121-a5ad-b060bb467e7a.json), [Mathematics (B.E.S.T.) package](https://www.cpalms.org/Public/ims/case/v1p1/CFPackages/56a98ac7-85fd-42d2-9756-ef5ce6a71de3.json), [ELA (B.E.S.T.) package](https://www.cpalms.org/Public/ims/case/v1p1/CFPackages/57a98ac7-85fd-42d2-9756-ef5ce6a71de3.json), [Social Studies package](https://www.cpalms.org/Public/ims/case/v1p1/CFPackages/20a98ac7-85fd-42d2-9756-ef5ce6a71de3.json), benchmark pages [MA.2.AR.2.2](https://www.cpalms.org/PreviewStandard/Preview/15292), [MAFS.2.OA.3.4](https://www.cpalms.org/PreviewStandard/Preview/5332), [SC.68.CS-PC.4.1](https://www.cpalms.org/PreviewStandard/Preview/8761)
- FDOE: [Standards & Instructional Support](https://www.fldoe.org/academics/standards/), [B.E.S.T. Mathematics](https://www.fldoe.org/academics/standards/subject-areas/math-science/mathematics), [Standards Review (science drafts)](https://www.fldoe.org/standardsreview/index.stml); [Rule 6A-1.09401 on flrules](https://www.flrules.org/gateway/RuleNo.asp?ID=6A-1.09401)
- 1EdTech: [CASE 1.1 specification](https://standards.1edtech.org/case/specifications/standards/v1p1), [CASE 1.1 Best Practice and Implementation Guide](https://standards.1edtech.org/case/guides/standards/v1p1/impl), [CASE Network 2](https://www.1edtech.org/program/casenetwork2)
- Common Good Learning Tools: [Satchel Rosetta Exchange announcement](https://commongoodlt.com/news/satchel-rosetta-exchange), [Satchel and Rosetta pricing](https://commongoodlt.com/satchel), [Rosetta Exchange](https://rosetta.commongoodlt.com)
- [OpenSALT](https://github.com/opensalt/opensalt)
- Learning Commons: [Standards schema](https://docs.learningcommons.org/knowledge-graph/schemas/standards), [U.S. academic standards](https://docs.learningcommons.org/knowledge-graph/datasets/standards/us-academic-standards), [Local files](https://docs.learningcommons.org/knowledge-graph/using-knowledge-graph/local-files), [Licence](https://docs.learningcommons.org/knowledge-graph/resources/license); exports v1.5.0 and v1.17.0 (`cdn.learningcommons.org/knowledge-graph/v<version>/exports/nodes.jsonl`)
- Common Core: [corestandards.org](https://corestandards.org/), [archived public licence](https://webarchive.library.unt.edu/dentonfracking/20141113220026/http://www.corestandards.org/public-license/)
- Canvas: [Outcomes Import Format](https://canvas.instructure.com/doc/api/file.outcomes_csv.html), [Outcomes API](https://canvas.instructure.com/doc/api/outcomes.html), [`rollup_score.rb`](https://github.com/instructure/canvas-lms/blob/master/app/models/rollup_score.rb), [`outcome_calculation_method.rb`](https://github.com/instructure/canvas-lms/blob/master/app/models/outcome_calculation_method.rb), [`academic_benchmark.rb`](https://github.com/instructure/canvas-lms/blob/master/gems/plugins/academic_benchmark/lib/academic_benchmark.rb)
- Google Classroom: [Use Learning Goals](https://support.google.com/edu/classroom/answer/17074065?hl=en), [Manage learning goals (API)](https://developers.google.com/workspace/classroom/guides/manage-learning-goals)
- Schoology: [Learning objectives](https://docs.powerschool.com/SGYH/instructors/grading-in-schoology/learning-objectives), [District mastery](https://docs.powerschool.com/SGYH/system-administrators/district-mastery-standards-based-gradebook/district-mastery-and-the-standards-based-gradebook)
