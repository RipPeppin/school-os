# A school map for search and agents

Date: 2026-12-19

Question: should school-os build its own "ontology" layer (a map of what records exist, what they are called and where facts came from) so that search and agents find the right record and cite it, or adopt an open-source one?

Feeds the School map ([#683](https://github.com/Today20092/school-os/issues/683)) and its tickets #684 to #689. Related: record links [#627](https://github.com/Today20092/school-os/issues/627), search [#628](https://github.com/Today20092/school-os/issues/628), agent access [#30](https://github.com/Today20092/school-os/issues/30), assistant memory [#658](https://github.com/Today20092/school-os/issues/658).

Stars, licences and release dates are from the GitHub API on 2026-12-19. Feature claims are from each project's README or docs, linked in the table.

## Could not verify

- None of the outside tools except Ontology Anything was run. Their provenance and conflict features come from their docs.
- The speed figures below come from one trial on one Windows PC (32 threads), three runs each. No TypeScript reader was measured.
- Provenance detail for Cognee, LightRAG, KAG and Neo4j LLM Graph Builder: their source was not read.
- WhyHow Knowledge Graph Studio: the repository returns 404, so it is left out.
- Benchmark scores that projects publish about themselves were not reproduced.

## Verdict

Build a small School map inside school-os, in TypeScript, on each school's PostgreSQL database. Generate it from the contract, the schema and `GLOSSARY.md`, and add a per-school vocabulary of nicknames that people approve. Copy four patterns from the tools below, and adopt none of them as a dependency:

1. **Keep a fact only with its source.** Ontology Anything keeps a model-extracted fact only if its quote is found in the cited source, and holds the rest for review.
2. **Two dates per fact.** Auto Ontology MCP and Graphiti store when a fact was true and when the system learned it, so "what did we believe last Tuesday?" has an answer.
3. **Never overwrite; mark disputes.** A correction becomes a new version that points back at the old one. Two sources that disagree are both kept and flagged, not settled by "newest wins".
4. **Model returns names, code picks IDs.** OntoGPT asks the model for names and grounds them to IDs in code, so a model cannot invent a record ID.

None of the tools knows school-os permissions, which decide what each person may see. The map has to run behind `access.ts` like every other read (ADR 0014).

## Outside tools

| Tool | What it does | Sources on each fact | Storage | Licence · latest release | Fit |
|---|---|---|---|---|---|
| [Ontology Anything](https://github.com/gogoymh/ontology-anything) | Rust CLI: files in, schema-checked entities and links out | Yes: page, cell or line, and the quote must be found | None (exports JSON and others) | Apache-2.0 · v0.1.0, 2026-12-13 | Patterns only: two weeks old, one author |
| [Auto Ontology MCP](https://github.com/gogoymh/auto-ontology-mcp) | Python MCP server: facts, passages and rules in SQLite | Yes, with two dates, superseded and retracted rows, conflict flags | SQLite | Apache-2.0 · v0.9.0, 2026-12-20 | Patterns only: young, single-user, 49 tools |
| [NVIDIA Auto Ontology](https://github.com/NVIDIA/auto-ontology) | Drafts a semantic layer from database schemas for text-to-SQL | Returns the SQL behind each answer | PostgreSQL + pgvector, Next.js, FastAPI | Apache-2.0 · v1.4.0, 2026-12-09 | Poor: heavy, and documents are future work |
| [Graphiti](https://github.com/getzep/graphiti) | Temporal knowledge graph for agent memory | Per input, not per line | Neo4j, FalkorDB or embedded | Apache-2.0 · v1.0.1, 2026-12-17 | Patterns only: good time model |
| [Microsoft GraphRAG](https://github.com/microsoft/graphrag) | Batch graph building and summaries | Text-unit IDs | Parquet | MIT · v3.3.0, 2026-10-08 | Poor: maintenance mode |
| [LightRAG](https://github.com/HKUDS/LightRAG) | Graph plus vector retrieval | Per chunk | Files, or PostgreSQL for all stores | MIT · v1.5.9rc2, 2026-12-09 | Partial: no schema or conflict check |
| [Cognee](https://github.com/topoteretes/cognee) | Agent memory SDK and MCP server | Not verified | Several | Apache-2.0 · v1.6.17, 2026-12-18 | Partial: heavy, unclear sources |
| [TrustGraph](https://github.com/trustgraph-ai/trustgraph) | Full ontology platform | Strong lineage | Cassandra, Qdrant, Pulsar | Apache-2.0 · v2.8.17, 2026-09-08 | Poor: too heavy for a school server |
| [OntoGPT](https://github.com/monarch-initiative/ontogpt) + [LinkML](https://github.com/linkml/linkml) | Schema-first extraction | Not verified | YAML or JSON | BSD-3 / Apache-2.0 | Patterns only |
| [Docling](https://github.com/docling-project/docling) | Local reading of PDF, Word, Excel, PowerPoint | Page and layout | None | MIT · v2.159.1, 2026-12-16 | Later, if imports need it |

Also checked: Mem0's open-source graph memory is gone ([docs](https://docs.mem0.ai/open-source/features/graph-memory)), Kuzu is archived ([repo](https://github.com/kuzudb/kuzu)), and LangChain's graph transformer moved out of the archived `langchain-experimental`.

## What a trial showed

A trial ran Ontology Anything over a school's real schedule files (30 Word timetables). The details stay in the pilot school's private repo. What matters here:

- **The model reader got merged table cells wrong.** It put lessons on the wrong day, and the quote check could not catch it, because the quoted words did exist in the file. A plain parser that expands merged cells read them correctly. So: read structure in code, and use a model only for leftover free text.
- **The code was never the slow part.** Reading the grids took about 0.4 s, comparing them about 0.13 s, and building the graph about 0.11 s. One model call to sort 220 cell texts took about 64 s, and fetching the files by hand about 2 minutes. A faster language would save under 1% of the total. Caching model results by exact text, and not calling a model when answering, matter more.
- **Comparing copies found real disagreements** between files that should match. School-os will own that check in the timetable module ([#136](https://github.com/Today20092/school-os/issues/136)), not in the map.

## Why TypeScript and PostgreSQL

- The map reads school-os's own records, so it needs the same Drizzle schema, Zod contract, permission checks and Arabic name handling. A second language would need its own copy of each.
- PostgreSQL already has what lookup needs: the trigram extension and the Arabic-normalising `hub_norm` function from migration 0054.
- One process on the school server, no extra service or credentials for agents.
- A graph database adds nothing for a few thousand records per school that ordinary joins don't already give.

## What agents get

The jobs that come first, as people would type them:

1. Find the right thing from a name or nickname, in Arabic or English.
2. Answer who, what, where and when, with links, showing only what the asker may see.
3. What was decided about a topic, who resolved it, and which messages support it.

Two read-only operations cover them (`find` and `answer`, #687), served the same way to the web app, the command palette, the Staff Hub assistant and later MCP. They follow the usual rules for tools agents call: one call per job, names rather than bare IDs, small results with links, a reason code and next step on every error, and permissions rechecked on each call. They work with the school's agent policy off.

## Later

Facts from outside files (Word, Drive, chat exports, email) are a separate spec. That spec should go through imports (`importRef`), keep a source file hash and location on each fact, use the two dates and dispute flags above, and send only free text to a model, under the school's agent policy.

## How a caller gets the map

For [#686](https://github.com/Today20092/school-os/issues/686) we chose a slice per question. The server generates record meanings, fields and links once. Each request selects up to three relevant kinds and supplies only matching, approved names from records the caller can read. Names stay out of the shared map. A link names a field in the published record, and the destination still checks access. This keeps private vocabulary out of static resources and avoids sending every field with each question.
