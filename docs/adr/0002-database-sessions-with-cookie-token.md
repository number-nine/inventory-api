# Authentication with database sessions and a cookie token

After sign-in, the server creates a Session row in the database and sends its random token in an `HttpOnly` cookie. A Session lives seven days and is never extended. To invalidate a Session, delete its row. We store only the SHA-256 hash of the token, so a leaked database does not leak usable tokens. We chose this over stateless tokens (JWT) because the API must be able to sign an Employee out at once: when an Admin deactivates an Employee or changes their role or password, all their Sessions are deleted. A stateless token cannot be revoked before it expires.

## Considered Options

- JWT in a header or cookie: rejected, because it cannot be revoked without a server-side deny list, which brings back server state anyway.
- Sliding expiry: rejected for now. The fixed seven-day lifetime is simpler and bounds the damage of a stolen token.

## Consequences

Every authenticated request reads the database to find the Session. This is acceptable for a single SQLite instance. Expired Sessions are rejected by `expires_at` and deleted lazily when found. There is no background cleanup job. Passwords are hashed with `scrypt` from `node:crypto`.
