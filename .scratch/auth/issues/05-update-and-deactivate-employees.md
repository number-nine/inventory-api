# 05: Update and deactivate Employees

Status: ready-for-agent

Blocked by: 04 (Create and list Employees)

Parent: `.scratch/auth/spec.md`

## What to build

An Admin can change an Employee's name, Role, password and active state, and can cut off an Employee's access at once. The system never lets the last active Admin be removed.

This ticket adds `PATCH /employees/:id` (Admin only). Employees are deactivated, never deleted.

Details are in the spec, sections "Implementation Decisions" (Domain, Session cleanup rules, Last Admin protection) and "Testing Decisions".

## Acceptance criteria

- [ ] `PATCH /employees/:id` changes any of: name, Role, active flag, password. It returns the Employee without the password hash.
- [ ] An unknown id gives `404`. Invalid input (unknown Role, password shorter than 12 characters) is refused with the common error format.
- [ ] Deactivation, a Role change, or a password change deletes all Sessions of that Employee. Their old cookie then gives `401`. A change of name only does not delete Sessions.
- [ ] A deactivated Employee cannot sign in. After reactivation, they can sign in again.
- [ ] A change that would leave no active Admin is refused with `409`. This covers deactivation and a Role change, and it applies to an Admin changing their own account.
- [ ] While another active Admin exists, an Admin can deactivate or demote themselves. Their own Sessions are then deleted too.
- [ ] A Storekeeper and a Manager get `403`. No Session gives `401`.
- [ ] There is no endpoint that deletes an Employee.
- [ ] Tests run through `createApp({ db })` with `supertest` and cover each criterion above.
- [ ] `npm run typecheck`, `npm run lint`, `npm test` and `npm run format:check` pass.
