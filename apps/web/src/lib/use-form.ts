import { useState, type ChangeEvent, type FormEvent } from 'react';
import type { z } from 'zod';
import { errorMessage, isApiError } from './api/client';

type Errors = Record<string, string | undefined>;

/**
 * Minimal form state driven by the same Zod schemas the API validates with.
 * Client-side errors show immediately; server validation errors are mapped
 * back onto the fields; anything else becomes a form-level message.
 */
export function useForm<S extends z.ZodObject>(
  schema: S,
  initial: Record<keyof z.input<S>, string>,
) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const field = (name: keyof z.input<S> & string) => ({
    name,
    value: values[name],
    error: errors[name],
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      const { value } = event.target;
      setValues((v) => ({ ...v, [name]: value }));
      if (errors[name]) setErrors((e) => ({ ...e, [name]: undefined }));
    },
  });

  /** Returns a plain (void) submit handler, as React expects. */
  const handleSubmit = (onValid: (data: z.output<S>) => Promise<void>) => {
    const run = async () => {
      setFormError(null);
      const parsed = schema.safeParse(values);
      if (!parsed.success) {
        const next: Errors = {};
        for (const issue of parsed.error.issues) {
          const key = String(issue.path[0] ?? '');
          next[key] ??= issue.message;
        }
        setErrors(next);
        return;
      }
      setErrors({});
      setSubmitting(true);
      try {
        await onValid(parsed.data);
      } catch (error) {
        if (isApiError(error) && error.code === 'VALIDATION_ERROR') {
          setErrors(error.fieldErrors());
        } else {
          setFormError(errorMessage(error));
        }
      } finally {
        setSubmitting(false);
      }
    };
    return (event: FormEvent) => {
      event.preventDefault();
      void run();
    };
  };

  return { values, setValues, field, errors, formError, setFormError, submitting, handleSubmit };
}
