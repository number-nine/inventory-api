# 04: Create and list Employees

Status: ready-for-agent

Blocked by: 02 (Login and default deny)

Parent: `.scratch/auth/spec.md`

## What to build

An Admin can add Employees and see the list of all Employees. A new Employee can sign in. Storekeepers and Managers are refused on these endpoints.

This ticket adds the reusable `requireRole` middleware and the endpoints `POST /employees` and `GET /employees`. Only these endpoints use `requireRole` for now.

Details are in the spec, sections "Implementation Decisions" (Domain, Endpoints, Role mechanism) and "Testing Decisions".

## Acceptance criteria

- [ ] `requireRole` takes one or more Roles. A valid Session with another Role gives `403`. No Session gives `401`.
- [ ] `POST /employees` (Admin only) creates an Employee from email, name, Role and an initial password. It returns the new Employee without the password hash.
- [ ] A duplicate email is refused, including when only the letter case differs. The error uses the common error format.
- [ ] An invalid email, an unknown Role, or a password shorter than 12 characters is refused with the common error format.
- [ ] The new Employee can sign in with the given password.
- [ ] `GET /employees` (Admin only) returns all Employees with id, email, name, Role and active state. It never returns password hashes.
- [ ] A Storekeeper and a Manager get `403` on both endpoints.
- [ ] Tests run through `createApp({ db })` with `supertest` and cover each criterion above.
- [ ] `npm run typecheck`, `npm run lint`, `npm test` and `npm run format:check` pass.
