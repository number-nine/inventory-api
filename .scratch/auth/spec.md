# Employee authentication

Status: ready-for-agent

## Problem Statement

The warehouse API has no access control. Anyone who can reach the server can call every endpoint. Warehouse staff need to sign in, and the API must know who is calling and what Role they have. The owner of the warehouse needs an Admin to add Employees, and needs to be able to cut off an Employee's access at once.

## Solution

Employees sign in with an email and a password. The server creates a Session in the database and sends its token in an `HttpOnly` cookie. Every endpoint requires a valid Session, except `GET /health` and the sign-in endpoint. Employees are added only by an Admin. There is no self-registration. The first Admin is created automatically when the server starts with an empty database. There are three Roles: Admin, Storekeeper and Manager. Only Admins manage Employees. Rights of Storekeepers and Managers on warehouse endpoints are decided later, when those endpoints exist.

See `GLOSSARY.md` for terms and ADR 0002 for the Session design.

## User Stories

1. As an Employee, I want to sign in with my email and password, so that I can use the API.
2. As an Employee, I want a failed sign-in to return the same error for every cause, so that nobody can learn which emails exist.
3. As an Employee, I want my Session to last seven days from sign-in, so that I do not sign in again during a work week.
4. As an Employee, I want my Session not to be extended by activity, so that a stolen cookie stops working after seven days.
5. As an Employee, I want to sign out, so that my Session ends on a shared computer.
6. As an Employee, I want to see who I am signed in as and my Role, so that I can confirm I am using the right account.
7. As an Employee, I want to change my own password by giving the old and the new one, so that I can replace a password I no longer trust.
8. As an Employee, I want my other Sessions to end when I change my password, so that an attacker who knew the old password loses access.
9. As an Employee, I want my current Session to stay after I change my password, so that I am not signed out in the middle of work.
10. As an Employee, I want my cookie to be hidden from page scripts and sent only with same-site requests, so that it is harder to steal.
11. As an Admin, I want to create an Employee with an email, a name, a Role and an initial password, so that new staff can sign in.
12. As an Admin, I want to see the list of all Employees with their Roles and active state, so that I know who has access.
13. As an Admin, I want to change an Employee's name, Role and password, so that I can fix mistakes and reset forgotten passwords.
14. As an Admin, I want to deactivate an Employee instead of deleting them, so that records that refer to them stay valid later.
15. As an Admin, I want to reactivate a deactivated Employee, so that a returning person keeps their identity.
16. As an Admin, I want all Sessions of an Employee to end when I deactivate them, change their Role or change their password, so that old access does not outlive the change.
17. As an Admin, I want the system to refuse a change that would leave no active Admin, so that nobody locks the whole system.
18. As an Admin, I want that protection to apply to my own account too, so that I cannot lock myself and others out by mistake.
19. As an Admin, I want a duplicate email to be rejected regardless of letter case, so that two Employees never share an identity.
20. As the warehouse owner, I want the first Admin to be created automatically on a new database, so that someone can sign in and add the rest.
21. As the warehouse owner, I want the first Admin's email and password to come from environment variables, so that no secret is stored in git.
22. As the warehouse owner, I want the server to refuse to start when the database has no Employees and the Admin variables are missing, so that I never run a system nobody can sign in to.
23. As a Storekeeper, I want to be refused on Admin-only endpoints, so that staff cannot change access rights.
24. As a Manager, I want to be refused on Admin-only endpoints, so that staff cannot change access rights.
25. As a Storekeeper, I want to use any endpoint that only needs authentication, so that I can do warehouse work once those endpoints exist.
26. As a Manager, I want to use any endpoint that only needs authentication, so that I can oversee warehouse work once those endpoints exist.
27. As an unauthenticated caller, I want `GET /health` to work without a Session, so that monitoring tools can check the service.
28. As an unauthenticated caller, I want every other endpoint to answer `401`, so that no data leaks.
29. As a deactivated Employee, I want to be unable to sign in, so that my access is really removed.
30. As an Employee with an expired Session, I want to get `401`, so that I know I must sign in again.
31. As a developer, I want new endpoints to be protected by default, so that a forgotten check never exposes data.
32. As a developer, I want a ready way to restrict an endpoint to some Roles, so that adding Role rules later is one line.
33. As a developer, I want all validation errors to use one JSON error format, so that clients handle errors in one way.
34. As a developer, I want a weak password (shorter than 12 characters) to be rejected on create, change and reset, so that the rule holds everywhere.
35. As an Employee, I want a sign-in for an unknown email to take about as long as one for a known email, so that response time does not reveal which emails exist.

## Implementation Decisions

**Public surface.** Only `GET /health` and the sign-in endpoint are public. Public routers are mounted before the authentication middleware. Everything mounted after it is protected. A missing, unknown or expired Session gives `401`. A valid Session with an insufficient Role gives `403`.

**Domain.**
- Employee: email (unique, case-insensitive), name, password hash, one Role (`admin`, `storekeeper`, `manager`), active flag.
- Session: hash of the token, owning Employee, expiry time. Fixed lifetime of seven days. No renewal.
- Deactivation, never deletion, of Employees. A deactivated Employee cannot sign in, and all their Sessions are removed.

**Passwords.** Hashed with `scrypt` from `node:crypto`, with a per-password random salt. No new dependency. Cost parameters follow the current OWASP guidance and must be checked against the official documentation at implementation time. Minimum length is 12 characters, with no composition rules. Verification uses a constant-time comparison. When the email is unknown, a dummy hash is still computed, so response time does not reveal whether the email exists.

**Tokens and cookies.** The token is 32 random bytes encoded as base64url. Only its SHA-256 hash is stored. The cookie is `HttpOnly`, `SameSite=Lax`, `Path=/`, with a seven-day max age. `Secure` is set when `NODE_ENV` is `production`. The cookie is read from the request header by a small own parser. No cookie library is added. Sign-out deletes the Session row and clears the cookie.

**Endpoints.**
- `POST /auth/login` (public): email and password. On success it creates a Session and sets the cookie. Every failure returns `401` with the same error, including unknown email, wrong password and deactivated Employee.
- `POST /auth/logout`: authenticated. Ends the current Session.
- `GET /auth/me`: authenticated. Returns id, email, name and Role.
- `POST /auth/change-password`: authenticated. Needs the old and the new password. Removes the Employee's other Sessions and keeps the current one.
- `POST /employees`: Admin only. Creates an Employee.
- `GET /employees`: Admin only. Lists Employees.
- `PATCH /employees/:id`: Admin only. Changes name, Role, active flag and password. Password hashes are never returned.

**Session cleanup rules.**
- Changing an Employee's password, Role or active flag through the Admin endpoint removes all of that Employee's Sessions.
- Expiry is checked on every authenticated request. An expired Session is deleted when found. There is no background cleanup job.

**Last Admin protection.** A change that would leave zero active Admins is refused with `409`. This covers deactivation and Role change, and applies to the Admin changing their own account.

**First Admin.** On server start, after migrations, if no Employee exists, the server creates an Admin from `ADMIN_EMAIL` and `ADMIN_PASSWORD`. If no Employee exists and the variables are missing or invalid, the server does not start and prints a clear error. `.env.example` lists the variable names without secret values. The password never goes into a migration. The seed logic is a separate function called from server startup, not from application construction.

**Role mechanism.** A reusable `requireRole` middleware takes one or more Roles. Only the Employee endpoints use it now. Rights of Storekeeper and Manager on warehouse endpoints are not decided.

**Validation and errors.** Request bodies are validated with `zod`, a new dependency chosen because many endpoints with bodies are coming. Check its version and compatibility with the installed TypeScript before installing. Errors use the JSON shape `{ "error": { "code": string, "message": string } }`, built in one place.

**Code layout.** Follows ADR 0001: feature folders with no barrel files, files named `<feature>.<role>.ts`. Suggested features: authentication (Sessions, sign-in, middleware) and employees (management). Features do not import each other directly. Code both need goes in the shared folder. The Employee and Session tables are added to the database schema, with the first generated drizzle migration.

**Configuration.** `loadConfig` gains `ADMIN_EMAIL` and `ADMIN_PASSWORD`, plus a production flag for the `Secure` cookie.

## Testing Decisions

**What a good test does.** It checks behaviour that a client can see, not how it is built. Tests do not read password hashes or inspect token format. They show that a right password gives a Session, a wrong one does not, and a deleted Session gives `401`.

**Primary seam: HTTP through `createApp({ db })` with `supertest`.** One test helper creates an in-memory database, applies the drizzle migrations and creates an Admin. Tests that need time control use fake timers, or set the Session expiry directly in the database. Covered through this seam:
- Public and protected endpoints: `/health` stays open, other endpoints give `401`, an unknown route stays protected by default.
- Sign-in, cookie flags, uniform failure for unknown email, wrong password and deactivated Employee.
- Session lifetime of seven days with no renewal, expired Session gives `401`.
- Sign-out and `GET /auth/me`.
- Change of own password, other Sessions removed, current Session kept.
- Employee management: create, list, update, duplicate email in a different letter case, password never returned.
- Role checks: `403` for Storekeeper and Manager on Admin endpoints.
- Session removal after deactivation, Role change and password change by an Admin.
- Last Admin protection, including the Admin changing their own account.
- Validation errors: error shape and the 12-character password minimum.

**Secondary seams.**
- `loadConfig` in the existing config test, for the new variables.
- The seed function, called directly with an in-memory database. It creates the Admin when empty, does nothing when Employees exist, and fails clearly when variables are missing.

**Prior art.** `health.test.ts` (supertest against `createApp` with an in-memory database) and `config.test.ts` (direct `loadConfig` calls).

**Known gap.** Existing tests use an in-memory database with no migrations. The new helper must apply migrations. The `GET /health` test should keep working without Employees.

## Out of Scope

- Self-registration.
- Rights of Storekeeper and Manager on warehouse endpoints. They do not exist yet.
- Rate limiting or lockout after failed sign-ins.
- Forced password change on first sign-in.
- Password reset by email, and email verification.
- Session renewal, "remember me" and a list of active Sessions.
- A background job that cleans expired Sessions.
- Hard deletion of Employees.
- Multi-factor authentication.
- CSRF tokens. `SameSite=Lax` is the only protection for now.
- Breaking this spec into tickets. That is done later, on request.

## Further Notes

- Language: all project documents and code are in English. The API has no user-facing UI text yet, so error messages are English.
- Two risks to check at implementation: `scrypt` cost values (OWASP guidance and measured time on the target machine) and `zod` version compatibility with TypeScript 6.
- `SameSite=Lax` does not stop cross-site `POST` in every older browser. If a browser front end is added later, revisit CSRF.
