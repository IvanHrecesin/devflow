import { passwordResetRequestSchema } from '@devflow/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { linkClass } from '../../lib/styles';
import { useForm } from '../../lib/use-form';
import { authApi } from './auth-api';
import { AuthLayout } from './AuthLayout';

export function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const form = useForm(passwordResetRequestSchema, { email: '' });

  return (
    <AuthLayout
      title="Reset your password"
      subtitle="We'll email you a link to choose a new one."
      footer={
        <Link to="/login" className={linkClass}>
          Back to sign in
        </Link>
      }
    >
      {sentTo ? (
        // Same message whether or not the account exists (the API does the same).
        <Alert tone="success">
          If an account exists for <strong>{sentTo}</strong>, a reset link is on its way. It expires
          in 30 minutes.
        </Alert>
      ) : (
        <form
          noValidate
          className="space-y-4"
          onSubmit={form.handleSubmit(async ({ email }) => {
            await authApi.requestPasswordReset(email);
            setSentTo(email);
          })}
        >
          {form.formError && <Alert tone="error">{form.formError}</Alert>}
          <TextField
            label="Email"
            type="email"
            autoComplete="email"
            autoFocus
            required
            {...form.field('email')}
          />
          <Button type="submit" className="w-full" loading={form.submitting}>
            Send reset link
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
