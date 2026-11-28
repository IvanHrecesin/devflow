import { PASSWORD_MIN_LENGTH, registerInputSchema } from '@devflow/shared';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { safeNext } from '../../lib/safe-next';
import { linkClass } from '../../lib/styles';
import { useForm } from '../../lib/use-form';
import { authApi } from './auth-api';
import { AuthLayout } from './AuthLayout';

export function RegisterPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const form = useForm(registerInputSchema, {
    name: '',
    email: params.get('email') ?? '',
    password: '',
  });

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Plan, track and ship work with your team."
      footer={
        <>
          Already have an account?{' '}
          <Link
            to={next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`}
            className={linkClass}
          >
            Sign in
          </Link>
        </>
      }
    >
      <form
        noValidate
        className="space-y-4"
        onSubmit={form.handleSubmit(async (data) => {
          await authApi.register(data);
          void navigate(next, { replace: true });
        })}
      >
        {form.formError && <Alert tone="error">{form.formError}</Alert>}
        <TextField
          label="Full name"
          autoComplete="name"
          autoFocus
          required
          {...form.field('name')}
        />
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          required
          {...form.field('email')}
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="new-password"
          required
          hint={`At least ${PASSWORD_MIN_LENGTH} characters.`}
          {...form.field('password')}
        />
        <Button type="submit" className="w-full" loading={form.submitting}>
          Create account
        </Button>
      </form>
    </AuthLayout>
  );
}
