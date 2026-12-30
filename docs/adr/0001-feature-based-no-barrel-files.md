# Feature-based layout without barrel files

Code is grouped by feature (`src/features/<feature>/`), with routes, services, schema and tests in one folder. Shared code lives in `src/shared/`, and features do not import each other directly. We do not use `index.ts` barrel files: every import names the exact file (ESM with `NodeNext`, so `.js` extensions). Barrels hide the real dependency graph and cause circular imports. The `import-x/no-cycle` ESLint rule enforces the absence of cycles.

## Considered Options

- Layered layout (`routes/`, `services/`, `controllers/`): rejected, because one change touches many folders.
- Feature-based with barrels: rejected, because of the circular import risk.

## Consequences

Files are named `<feature>.<role>.ts` (for example `health.routes.ts`), so a file is identifiable without its folder and search results stay unambiguous without barrels. Files outside features (`app.ts`, `server.ts`, `config.ts`, `src/shared/`) use a descriptive name.
