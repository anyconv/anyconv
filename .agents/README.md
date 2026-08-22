# anyconv Agent Workspace (`.agents/`)

All architecture specifications, feature implementations, and bugfix records are organized under `.agents/specs/`:

- `.agents/specs/implemented/` — Implemented and verified specifications
  - `architecture/` — System design and monorepo structure
  - `features/` — Implemented feature specifications
  - `bugfixes/` — Bug root-cause analyses and resolution logs
- `.agents/specs/proposed/` — RFCs and proposals (`architecture/`, `features/`, `bugfixes/`)
- `.agents/specs/rejected/` — Rejected proposals with rationale (`architecture/`, `features/`, `bugfixes/`)
- `.agents/templates/` — Standard specification templates

## Naming Convention

All specification documents MUST use the ISO date prefix convention:

```
YYYY-MM-DD-<short-descriptive-slug>.md
```

Example: `2026-08-22-zero-dependency-conversion-core.md`.

Never overwrite or edit spec files from past dates. Iterative work within the same chat session consolidates into that session's date-prefixed file.

For rules, commands, and behavioral guidelines, refer to [AGENTS.md](../AGENTS.md).
