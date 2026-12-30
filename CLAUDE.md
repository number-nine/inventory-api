## Agent skills

### Issue tracker

Issues are local markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five labels plus an extra `done` status for completed work. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Ticket workflow

- After `implement`, the ticket waits for the user's review. Do not mark it done on your own.
- Mark a ticket done only when the user says the review has passed.
- Then, in this order:
  1. Commit all uncommitted changes that belong to the ticket.
  2. Set `Status: done` in the ticket's Markdown file and commit that change.
  3. Push the commits.
- Write commit messages in English, in Conventional Commits format.
- Name the ticket in every commit of that ticket: number and slug, for example `01-register`. Example: `feat(01-register): add registration endpoint`.

## Finished features

- When all tickets of a feature are `Status: done`, the user marks the feature's spec (`.scratch/<feature>/spec.md`) `Status: done` too. Do not mark it on your own.
- Do not read the spec or the tickets of a feature with `Status: done`. Read the code, `GLOSSARY.md` and `docs/adr/` instead. Read a finished spec only when the user asks for it by name.

## Code layout

- Feature-based: `src/features/<feature>/`. Shared code goes in `src/shared/`. Features do not import each other directly.
- No `index.ts` barrel files. Import the exact file, with the `.js` extension. See `docs/adr/0001-feature-based-no-barrel-files.md`.
- Name files `<feature>.<role>.ts`, for example `health.routes.ts`, `health.service.ts`, `health.test.ts`. The feature name is part of the file name, so a file is identifiable without its folder. Files outside features (`app.ts`, `server.ts`, `config.ts`, `src/shared/`) use a descriptive name.
