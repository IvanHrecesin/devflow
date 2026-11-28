import {
  canDeleteWorkspace,
  canEditWorkspace,
  workspaceNameSchema,
  workspaceSlugSchema,
} from '@devflow/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { TextField } from '../../components/ui/Field';
import { PageHeader } from '../../layouts/AppShell';
import { errorMessage } from '../../lib/api/client';
import { cardClass } from '../../lib/styles';
import { useForm } from '../../lib/use-form';
import { useSession } from '../auth/use-session';
import { useCurrentWorkspace } from './current-workspace';
import { withArticle } from './roles';
import { useDeleteWorkspace, useRemoveMember, useUpdateWorkspace } from './workspaces-api';

const generalSchema = z.object({ name: workspaceNameSchema, slug: workspaceSlugSchema });

function GeneralSettings() {
  const workspace = useCurrentWorkspace();
  const navigate = useNavigate();
  const update = useUpdateWorkspace(workspace.id);
  const [saved, setSaved] = useState(false);
  const form = useForm(generalSchema, { name: workspace.name, slug: workspace.slug });
  const editable = canEditWorkspace(workspace.role);
  const unchanged = form.values.name === workspace.name && form.values.slug === workspace.slug;

  return (
    <section aria-labelledby="general-heading" className={`${cardClass} p-5`}>
      <h2 id="general-heading" className="text-sm font-semibold">
        General
      </h2>
      {!editable && (
        <p className="mt-1 text-sm text-neutral-500">Only owners and admins can change these.</p>
      )}
      <form
        noValidate
        className="mt-4 max-w-md space-y-4"
        onSubmit={form.handleSubmit(async (data) => {
          setSaved(false);
          const { workspace: next } = await update.mutateAsync(data);
          setSaved(true);
          // The URL contains the slug: follow a rename.
          if (next.slug !== workspace.slug) {
            void navigate(`/w/${next.slug}/settings`, { replace: true });
          }
        })}
      >
        {form.formError && <Alert tone="error">{form.formError}</Alert>}
        {saved && unchanged && <Alert tone="success">Changes saved.</Alert>}
        <TextField label="Name" disabled={!editable} {...form.field('name')} />
        <TextField
          label="URL"
          disabled={!editable}
          hint="Changing it breaks old links to this workspace."
          {...form.field('slug')}
        />
        {editable && (
          <Button type="submit" loading={form.submitting} disabled={unchanged}>
            Save changes
          </Button>
        )}
      </form>
    </section>
  );
}

function DangerZone() {
  const workspace = useCurrentWorkspace();
  const session = useSession();
  const navigate = useNavigate();
  const remove = useDeleteWorkspace(workspace.id);
  const leave = useRemoveMember(workspace.id);
  const [dialog, setDialog] = useState<'leave' | 'delete' | null>(null);
  const [confirmName, setConfirmName] = useState('');

  const close = () => {
    setDialog(null);
    setConfirmName('');
    remove.reset();
    leave.reset();
  };

  return (
    <section
      aria-labelledby="danger-heading"
      className="rounded-lg border border-red-200 p-5 dark:border-red-900/60"
    >
      <h2 id="danger-heading" className="text-sm font-semibold text-red-700 dark:text-red-400">
        Danger zone
      </h2>
      <div className="mt-4 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium">Leave workspace</p>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              You are {withArticle(workspace.role)} here. Someone will need to invite you back.
            </p>
          </div>
          <Button variant="secondary" onClick={() => setDialog('leave')}>
            Leave
          </Button>
        </div>
        {canDeleteWorkspace(workspace.role) && (
          <div className="flex flex-col gap-3 border-t border-red-200 pt-4 sm:flex-row sm:items-center sm:justify-between dark:border-red-900/60">
            <div>
              <p className="text-sm font-medium">Delete workspace</p>
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                Permanently deletes every project, task, comment and file in it.
              </p>
            </div>
            <Button variant="danger" onClick={() => setDialog('delete')}>
              Delete
            </Button>
          </div>
        )}
      </div>

      <Dialog
        open={dialog === 'leave'}
        onClose={close}
        title={`Leave ${workspace.name}?`}
        description="You will lose access to its projects and tasks immediately."
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={leave.isPending}
              onClick={() =>
                session &&
                leave.mutate(session.user.id, {
                  onSuccess: () => void navigate('/', { replace: true }),
                })
              }
            >
              Leave workspace
            </Button>
          </>
        }
      >
        {leave.isError && <Alert tone="error">{errorMessage(leave.error)}</Alert>}
      </Dialog>

      <Dialog
        open={dialog === 'delete'}
        onClose={close}
        title={`Delete ${workspace.name}?`}
        description="This cannot be undone. Everyone loses access and all of its data is deleted."
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={confirmName !== workspace.name}
              loading={remove.isPending}
              onClick={() =>
                remove.mutate(undefined, {
                  onSuccess: () => void navigate('/', { replace: true }),
                })
              }
            >
              Delete forever
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {remove.isError && <Alert tone="error">{errorMessage(remove.error)}</Alert>}
          <TextField
            label={`Type ${workspace.name} to confirm`}
            value={confirmName}
            onChange={(e) => setConfirmName(e.target.value)}
            autoComplete="off"
          />
        </div>
      </Dialog>
    </section>
  );
}

export function SettingsPage() {
  const workspace = useCurrentWorkspace();
  return (
    <>
      <PageHeader title="Settings" description={`Manage ${workspace.name}.`} />
      <div className="max-w-3xl space-y-6 px-4 py-6 sm:px-8">
        <GeneralSettings key={workspace.id} />
        <DangerZone />
      </div>
    </>
  );
}
