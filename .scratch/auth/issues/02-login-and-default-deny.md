# 02: Login and default deny

Status: ready-for-agent

Blocked by: 01 (First Admin seed)

Parent: `.scratch/auth/spec.md`

## What to build

The Admin from ticket 01 can sign in and use the API. Every endpoint except `GET /health` and the sign-in endpoint answers `401` without a valid Session. New endpoints added later are protected by default.

This ticket adds `POST /auth/login`, the Session and cookie behaviour from ADR 0002, the authentication middleware, `GET /auth/me`, request validation with `zod`, and the common JSON error format. Public routers are mounted before the authentication middleware.

Details are in the spec, sections "Implementation Decisions" (Public surface, Tokens and cookies, Endpoints, Session cleanup rules, Validation and errors) and "Testing Decisions". Check the `zod` version against the installed TypeScript before you install it, and name the dependency in your report.

## Acceptance criteria

- [ ] `POST /auth/login` with a right email and password creates a Session, stores only the token hash, and sets the cookie with `HttpOnly`, `SameSite=Lax`, `Path=/` and a seven-day max age. `Secure` is set when running in production.
- [ ] Email matching ignores letter case.
- [ ] Every failure returns `401` with the same error: unknown email, wrong password, deactivated Employee. For an unknown email, a password hash is still computed, so response time does not reveal the email.
- [ ] The Session lasts seven days from sign-in and is never extended by use.
- [ ] A missing cookie, an unknown token, and an expired Session all give `401`. An expired Session row is deleted when found.
- [ ] The cookie is read by a small own parser. No cookie library is added.
- [ ] `GET /auth/me` returns id, email, name and Role of the signed-in Employee. It never returns the password hash.
- [ ] `GET /health` works without a Session. Any other path, including a path that does not exist, answers `401` without a Session.
- [ ] Request bodies are validated with `zod`. Validation errors and all other errors use `{ "error": { "code": string, "message": string } }`, built in one place.
- [ ] Tests run through `createApp({ db })` with `supertest` and cover: login success and cookie flags, uniform login failure, expired Session, Session not extended, default deny for a new route, `GET /auth/me`, error format.
- [ ] `npm run typecheck`, `npm run lint`, `npm test` and `npm run format:check` pass.
