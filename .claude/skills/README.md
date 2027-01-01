# Skills that come with this repo

Every agent that works here reads these same files, whoever runs it. `AGENTS.md` says when to use each one. Claude Code finds them by itself; any other agent opens the file that `AGENTS.md` links to.

| Skill | From | Licence |
| --- | --- | --- |
| `verify-school-os` | This repo | This repo's |
| `codebase-design` | [mattpocock/skills](https://github.com/mattpocock/skills/tree/558baad362af1352fb24c7998d758ba15ed8d581/skills/engineering/codebase-design) at `558baad3` | MIT, in its folder |
| `ux-intent` | [Today20092/skills](https://github.com/Today20092/skills/tree/46970a2f8ccf339ea23074d15d95e144550f82d3/skills/engineering/ux-intent) at `46970a2f` | MIT, in its folder |

- The last two are unchanged copies. To update one, copy its files again and change the commit here. Put a rule of our own in `AGENTS.md`, not in the copy: the rules in this repo win when a skill says something different.
- Add a skill here when a rule in `AGENTS.md` depends on it. A test fails when `AGENTS.md` names a skill that isn't in this folder.
