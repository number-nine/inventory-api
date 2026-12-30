import type { Role } from '../db/schema.js';

export interface AuthenticatedEmployee {
  id: number;
  email: string;
  name: string;
  role: Role;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      // Set by the authentication middleware. Present on every protected route.
      employee?: AuthenticatedEmployee;
      sessionId?: number;
    }
  }
}
