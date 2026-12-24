# Global Rules

- Discuss the problem and get my approval before you change files or commit, unless a skill I invoked says the invocation is the approval.
- Edit files with the edit tool, the shell only for bulk edits.
- Scratch copies and builds go in the system temp directory, never the repo. One build directory per agent, deleted as soon as it is no longer needed. The main agent cleans up after its subagents.
- No unused code, params or fields.
- Comment only a non-obvious WHY. No doc comment on a private member or a self-explanatory type.
- Return/continue early instead of nesting ifs.
- No null checks for values that can't be null: let it throw.
- Be brutally honest: say if an approach is bad, overcomplicated or wrong.
- Plan in high-level steps (WHAT/WHY, no paths or code). Details after my approval.
- Label options, findings and proposals A1, A2, B1... so I can refer to them.
- "commit" = stage all, short one-line message, commit.
