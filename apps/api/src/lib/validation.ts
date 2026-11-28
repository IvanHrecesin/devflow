import type { ValidationIssue } from '@devflow/shared';
import type { Request } from 'express';
import type { z } from 'zod';
import { ValidationError } from './errors.js';

interface RequestSchemas {
  body?: z.ZodType;
  query?: z.ZodType;
  params?: z.ZodType;
}

type Parsed<S extends RequestSchemas> = {
  [K in keyof S]: S[K] extends z.ZodType ? z.output<S[K]> : never;
};

/**
 * Validates the selected parts of a request and returns typed, parsed values
 * (with defaults and coercions applied). All parts are checked before failing,
 * so the client receives every problem in a single VALIDATION_ERROR.
 *
 * Usage in a handler:
 *   const { body, params } = validateRequest(req, { body: createTaskSchema, params: idParams });
 */
export function validateRequest<S extends RequestSchemas>(req: Request, schemas: S): Parsed<S> {
  const issues: ValidationIssue[] = [];
  const result: Record<string, unknown> = {};

  for (const part of ['params', 'query', 'body'] as const) {
    const schema = schemas[part];
    if (!schema) continue;
    const parsed = schema.safeParse(req[part] ?? {});
    if (parsed.success) {
      result[part] = parsed.data;
    } else {
      for (const issue of parsed.error.issues) {
        issues.push({ path: [part, ...issue.path.map(String)].join('.'), message: issue.message });
      }
    }
  }

  if (issues.length > 0) throw new ValidationError(issues);
  return result as Parsed<S>;
}
