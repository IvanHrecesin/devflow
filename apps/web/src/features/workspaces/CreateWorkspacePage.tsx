import { createWorkspaceInputSchema, workspaceSlugSchema } from '@devflow/shared';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { linkClass } from '../../lib/styles';
import { useForm } from '../../lib/use-form';
import { AuthLayout } from '../auth/AuthLayout';
import { useWorkspaces, useCreateWorkspace } from './workspaces-api';

// The slug field is pre-filled from the name; clearing it lets the server choose one.
const formSchema = createWorkspaceInputSchema.extend({
  slug: z.union([z.literal('').transform(() => undefined), workspaceSlugSchema]),
});

/** Same rule as the API's default: lower-case words joined by hyphens. */
function suggestSlug(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '') // combining accents left over by NFKD
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function CreateWorkspacePage() {
  const navigate = useNavigate();
  const create = useCreateWorkspace();
  const { data: existing = [] } = useWorkspaces();
  const form = useForm(formSchema, { name: '', slug: '' });
  const slugTouched = form.values.slug !== suggestSlug(form.values.name);

  return (
    <AuthLayout
      title={existing.length === 0 ? 'Create your first workspace' : 'Create a workspace'}
      subtitle="A workspace holds your team's projects, tasks and members."
      footer={
        existing.length > 0 ? (
          <Link to="/" className={linkClass}>
            Back to your workspaces
          </Link>
        ) : undefined
      }
    >
      <form
        noValidate
        className="space-y-4"
        onSubmit={form.handleSubmit(async (data) => {
          const { workspace } = await create.mutateAsync(data);
          void navigate(`/w/${workspace.slug}`, { replace: true });
        })}
      >
        {form.formError && <Alert tone="error">{form.formError}</Alert>}
        <TextField
          label="Workspace name"
          placeholder="Acme Product"
          autoFocus
          {...form.field('name')}
          onChange={(e) => {
            const name = e.target.value;
            form.setValues((v) => ({
              name,
              // Keep the URL in step with the name until the user edits it.
              slug: slugTouched ? v.slug : suggestSlug(name),
            }));
          }}
        />
        <TextField
          label="URL"
          hint={
            <>
              devflow/w/<strong>{form.values.slug || 'your-workspace'}</strong>
            </>
          }
          {...form.field('slug')}
        />
        <Button type="submit" className="w-full" loading={form.submitting}>
          Create workspace
        </Button>
      </form>
    </AuthLayout>
  );
}
