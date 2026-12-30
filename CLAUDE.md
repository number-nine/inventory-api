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
