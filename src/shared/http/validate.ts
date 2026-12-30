import type { z } from 'zod';
import { AppError } from './errors.js';

// Parses a request body with a zod schema. Throws a 400 AppError on failure.
export function parseBody<Schema extends z.ZodType>(
  schema: Schema,
  body: unknown,
): z.output<Schema> {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  const message = result.error.issues
    .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
    .join('; ');
  throw new AppError(400, 'validation_error', message);
}
