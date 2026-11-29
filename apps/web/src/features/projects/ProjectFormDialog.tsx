import {
  PROJECT_KEY_PATTERN,
  PROJECT_STATUSES,
  projectStatusSchema,
  type ProjectItem,
} from '@devflow/shared';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { SelectField, TextField } from '../../components/ui/Field';
import { useForm } from '../../lib/use-form';
import { PROJECT_STATUS_LABELS } from '../tasks/task-meta';
import { useCurrentWorkspace } from '../workspaces/current-workspace';
import { useCreateProject, useUpdateProject } from './projects-api';
import { ProjectTeam } from './ProjectTeam';

const optionalDate = z.union([
  z.literal('').transform(() => null),
  z.iso.date('Use a valid date.'),
]);

const formSchema = z
  .object({
    key: z
      .string()
      .trim()
      .toUpperCase()
      .regex(PROJECT_KEY_PATTERN, 'Use 2–6 letters or digits, starting with a letter.'),
    name: z.string().trim().min(1, 'Name is required.').max(100, 'Use at most 100 characters.'),
    description: z
      .string()
      .trim()
      .max(5000)
      .transform((v) => (v === '' ? null : v)),
    status: projectStatusSchema,
    startDate: optionalDate,
    targetDate: optionalDate,
  })
  .refine((v) => !v.startDate || !v.targetDate || v.targetDate >= v.startDate, {
    message: 'Target date must not be before the start date.',
    path: ['targetDate'],
  });

/** "Website redesign" → "WR", "Mobile" → "MOB". */
function suggestKey(name: string): string {
  const words = name.toUpperCase().match(/[A-Z0-9]+/g) ?? [];
  const key = words.length > 1 ? words.map((w) => w[0]).join('') : (words[0] ?? '').slice(0, 3);
  return /^[A-Z]/.test(key) ? key.slice(0, 6) : '';
}

/** Create a project, or edit one (the key is fixed after creation). */
export function ProjectFormDialog({
  open,
  onClose,
  project,
}: {
  open: boolean;
  onClose: () => void;
  project?: ProjectItem;
}) {
  const workspace = useCurrentWorkspace();
  const navigate = useNavigate();
  const create = useCreateProject(workspace.id);
  const update = useUpdateProject(workspace.id, project?.id ?? '');
  const initial = {
    key: project?.key ?? '',
    name: project?.name ?? '',
    description: project?.description ?? '',
    status: project?.status ?? 'ACTIVE',
    startDate: project?.startDate ?? '',
    targetDate: project?.targetDate ?? '',
  };
  const form = useForm(formSchema, initial);
  const keyTouched = form.values.key !== suggestKey(form.values.name);

  const close = () => {
    form.setValues(initial);
    form.setFormError(null);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title={project ? `Edit ${project.name}` : 'New project'}
      description={project ? undefined : 'Projects group tasks on their own board.'}
    >
      <form
        noValidate
        className="space-y-4"
        onSubmit={form.handleSubmit(async ({ key, ...data }) => {
          if (project) {
            await update.mutateAsync(data);
            close();
          } else {
            const { project: created } = await create.mutateAsync({ key, ...data });
            close();
            void navigate(`/w/${workspace.slug}/projects/${created.id}`);
          }
        })}
      >
        {form.formError && <Alert tone="error">{form.formError}</Alert>}
        <TextField
          label="Name"
          autoFocus
          {...form.field('name')}
          onChange={(e) => {
            const name = e.target.value;
            form.setValues((v) => ({
              ...v,
              name,
              key: project || keyTouched ? v.key : suggestKey(name),
            }));
          }}
        />
        {!project && (
          <TextField
            label="Key"
            hint="Prefix for task ids, e.g. WEB-12. It can't be changed later."
            maxLength={6}
            className="max-w-40"
            {...form.field('key')}
          />
        )}
        <div className="space-y-1.5">
          <label htmlFor="project-description" className="block text-sm font-medium">
            Description
          </label>
          <textarea
            id="project-description"
            rows={3}
            value={form.values.description}
            onChange={(e) => form.setValues((v) => ({ ...v, description: e.target.value }))}
            className="block w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm shadow-xs focus:outline-2 focus:outline-offset-0 focus:outline-accent-500 dark:border-neutral-700 dark:bg-neutral-900"
          />
        </div>
        <SelectField label="Status" {...form.field('status')}>
          {PROJECT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {PROJECT_STATUS_LABELS[s]}
            </option>
          ))}
        </SelectField>
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Start date" type="date" {...form.field('startDate')} />
          <TextField label="Target date" type="date" {...form.field('targetDate')} />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" loading={form.submitting}>
            {project ? 'Save changes' : 'Create project'}
          </Button>
        </div>
      </form>
      {project && (
        <div className="mt-6 border-t border-neutral-200 pt-5 dark:border-neutral-800">
          <ProjectTeam projectId={project.id} />
        </div>
      )}
    </Dialog>
  );
}
