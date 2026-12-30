# 03: Logout and change password

Status: ready-for-agent

Blocked by: 02 (Login and default deny)

Parent: `.scratch/auth/spec.md`

## What to build

A signed-in Employee can end their Session and can change their own password. After a password change, the Employee's other Sessions end, and the current Session stays.

This ticket adds `POST /auth/logout` and `POST /auth/change-password`. Both need authentication.

Details are in the spec, sections "Implementation Decisions" (Endpoints, Tokens and cookies, Passwords) and "Testing Decisions".

## Acceptance criteria

- [ ] `POST /auth/logout` deletes the current Session row and clears the cookie. The old cookie then gives `401` on any protected endpoint.
- [ ] `POST /auth/change-password` needs the old and the new password. A wrong old password is refused and nothing changes.
- [ ] A new password shorter than 12 characters is refused with the common error format.
- [ ] After a successful change, the Employee can sign in with the new password and cannot sign in with the old one.
- [ ] After a successful change, all other Sessions of the Employee are deleted. The current Session stays valid.
- [ ] Sessions of other Employees are not affected.
- [ ] Both endpoints answer `401` without a Session.
- [ ] Tests run through `createApp({ db })` with `supertest` and cover each criterion above.
- [ ] `npm run typecheck`, `npm run lint`, `npm test` and `npm run format:check` pass.
