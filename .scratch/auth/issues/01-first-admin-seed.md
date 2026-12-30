# 01: First Admin seed

Status: ready-for-agent

Blocked by: None (can start immediately)

Parent: `.scratch/auth/spec.md`

## What to build

After the server starts on an empty database, one Admin Employee exists. The Admin's email and password come from environment variables, so no secret is stored in git. If the database has no Employees and the variables are missing or invalid, the server does not start and prints a clear error.

This ticket adds the Employee and Session storage (first drizzle migration), password hashing, the new configuration values, the seed step on server start, and a test helper that builds an in-memory database with migrations applied. Nothing is visible through HTTP yet.

Details are in the spec, sections "Implementation Decisions" (Domain, Passwords, First Admin, Configuration) and "Testing Decisions". Check the `scrypt` cost values against the OWASP guidance and the Node.js documentation before you fix them.

## Acceptance criteria

- [ ] The database has storage for Employees (unique case-insensitive email, name, password hash, one Role of `admin`, `storekeeper` or `manager`, active flag) and for Sessions (token hash, owning Employee, expiry). The first drizzle migration is generated and applied on start.
- [ ] Passwords are hashed with `scrypt` from `node:crypto`, with a random salt per password. Verification uses a constant-time comparison. No new dependency is added.
- [ ] `loadConfig` reads `ADMIN_EMAIL` and `ADMIN_PASSWORD`, and a production flag for later use. Invalid values give a clear error. `.env.example` lists the names without secret values.
- [ ] A seed function creates an Admin from the variables when no Employee exists. It does nothing when any Employee exists.
- [ ] The seed function is called from server start, after migrations. It is not part of application construction.
- [ ] If no Employee exists and the variables are missing or invalid, the server does not start and the error message names the missing variable.
- [ ] The seeded password is at least 12 characters, or the server does not start.
- [ ] A test helper creates an in-memory database with migrations applied. Existing tests, including the `GET /health` test, still pass.
- [ ] Tests cover: seed creates an Admin when empty, seed does nothing when Employees exist, seed fails clearly without variables, password hash verifies the right password and rejects a wrong one, config tests for the new variables.
- [ ] `npm run typecheck`, `npm run lint`, `npm test` and `npm run format:check` pass.
