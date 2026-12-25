# Help pages: writing rule

People read these pages, not agents: parents, students, teachers, office staff, the principal and server admins. Most are stuck in the middle of a task, often on a phone, and many read English as a second language.

- Use the `plain-writing` skill for every page you write or change: the answer or the first step first, short sentences, one task per page, numbered steps, and the words the app shows on screen and in `GLOSSARY.md`. Check a label in `apps/web/src/locales/en/` before you put it in **bold**.
- Use the `perfect-docs` skill for structure, but only these parts: one home per fact, a clear reading order (the home page `index.md` lists every page by role), cross-links between related tasks, and a redirect in `astro.config.mjs` when a page moves. Skip its parts for developer library docs: code examples checked against source, API reference, every export covered.
- When a fact already has a home page, link to it (`[How do I enter grades?](/enter-grades/)`) instead of explaining it again.
- Keep to the Markdown the app's Help panel reads: headings, lists, **bold** and links (see `README.md`).
- Change the English page and its Arabic page (`ar/`) in the same pull request, so they say the same thing.
