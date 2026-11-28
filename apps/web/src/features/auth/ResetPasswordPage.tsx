import { newPasswordSchema, PASSWORD_MIN_LENGTH } from '@devflow/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { z } from 'zod';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { linkClass } from '../../lib/styles';
import { useForm } from '../../lib/use-form';
import { authApi } from './auth-api';
import { AuthLayout } from './AuthLayout';

const formSchema = z
  .object({ password: newPasswordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, {
    message: 'The passwords do not match.',
    path: ['confirm'],
  });

/** The emailed link carries the token in the URL fragment (never sent to servers). */
function tokenFromHash(): string {
  return new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '';
}

export function ResetPasswordPage() {
  const [token] = useState(tokenFromHash);
  const [done, setDone] = useState(false);
  const form = useForm(formSchema, { password: '', confirm: '' });

  if (!token) {
    return (
      <AuthLayout title="Reset link missing">
        <Alert tone="error">
          This page needs the link from your reset email. Open the email again, or{' '}
          <Link to="/forgot-password" className={linkClass}>
            request a new link
          </Link>
          .
        </Alert>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Choose a new password">
      {done ? (
        <div className="space-y-4">
          <Alert tone="success">
            Your password has been changed and you were signed out everywhere.
          </Alert>
          <Link to="/login" className={linkClass}>
            Sign in with your new password
          </Link>
        </div>
      ) : (
        <form
          noValidate
          className="space-y-4"
          onSubmit={form.handleSubmit(async ({ password }) => {
            await authApi.confirmPasswordReset({ token, password });
            window.history.replaceState(null, '', window.location.pathname); // drop the token
            setDone(true);
          })}
        >
          {form.formError && (
            <Alert tone="error">
              {form.formError}{' '}
              <Link to="/forgot-password" className={linkClass}>
                Request a new link
              </Link>
            </Alert>
          )}
          <TextField
            label="New password"
            type="password"
            autoComplete="new-password"
            autoFocus
            hint={`At least ${PASSWORD_MIN_LENGTH} characters.`}
            {...form.field('password')}
          />
          <TextField
            label="Confirm new password"
            type="password"
            autoComplete="new-password"
            {...form.field('confirm')}
          />
          <Button type="submit" className="w-full" loading={form.submitting}>
            Change password
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
