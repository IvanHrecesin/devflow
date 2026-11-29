import { useState } from 'react';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { SelectField } from '../../components/ui/Field';
import { errorMessage } from '../../lib/api/client';
import { useAllMembers } from '../tasks/tasks-api';
import { useCurrentWorkspace } from '../workspaces/current-workspace';
import { useProjectMembers, useProjectTeam } from './projects-api';

/** The project's team: who works on it. Anyone in the workspace can be added. */
export function ProjectTeam({ projectId }: { projectId: string }) {
  const workspace = useCurrentWorkspace();
  const team = useProjectMembers(workspace.id, projectId);
  const everyone = useAllMembers(workspace.id);
  const { add, remove } = useProjectTeam(workspace.id, projectId);
  const [selected, setSelected] = useState('');

  const onTeam = new Set(team.data?.map((m) => m.id));
  const candidates = everyone.data?.filter((m) => !onTeam.has(m.userId)) ?? [];
  const error = add.error ?? remove.error;

  return (
    <section aria-labelledby="team-heading" className="space-y-3">
      <h3 id="team-heading" className="text-sm font-medium">
        Team
      </h3>
      {team.isPending ? (
        <p className="text-sm text-neutral-500">Loading team…</p>
      ) : team.isError ? (
        <p className="text-sm text-red-600">{errorMessage(team.error)}</p>
      ) : (
        <ul className="divide-y divide-neutral-200 rounded-md border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
          {team.data.map((member) => (
            <li key={member.id} className="flex items-center gap-2 px-3 py-2">
              <Avatar name={member.name} id={member.id} size="sm" />
              <span className="min-w-0 flex-1 truncate text-sm">{member.name}</span>
              <Button
                variant="ghost"
                size="sm"
                loading={remove.isPending && remove.variables === member.id}
                onClick={() => remove.mutate(member.id)}
              >
                Remove
              </Button>
            </li>
          ))}
          {team.data.length === 0 && (
            <li className="px-3 py-2 text-sm text-neutral-500">Nobody on the team yet.</li>
          )}
        </ul>
      )}
      {candidates.length > 0 && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (selected) add.mutate(selected, { onSuccess: () => setSelected('') });
          }}
        >
          <SelectField
            label="Add to team"
            hideLabel
            className="min-w-0 flex-1"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value="">Add someone…</option>
            {candidates.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </SelectField>
          <Button type="submit" variant="secondary" disabled={!selected} loading={add.isPending}>
            Add
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {errorMessage(error)}
        </p>
      )}
    </section>
  );
}
