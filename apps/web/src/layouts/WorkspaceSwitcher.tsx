import { ChevronsUpDown, Plus } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Menu } from '../components/ui/Menu';
import { useCurrentWorkspace } from '../features/workspaces/current-workspace';
import { useWorkspaces } from '../features/workspaces/workspaces-api';

function WorkspaceMark({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="flex size-6 shrink-0 items-center justify-center rounded-md bg-neutral-900 text-xs font-semibold text-white dark:bg-white dark:text-neutral-900"
    >
      {name.trim()[0]?.toUpperCase() ?? '?'}
    </span>
  );
}

export function WorkspaceSwitcher() {
  const current = useCurrentWorkspace();
  const { data: workspaces = [] } = useWorkspaces();
  const navigate = useNavigate();

  return (
    <Menu
      label={`Switch workspace (current: ${current.name})`}
      triggerClassName="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm font-medium hover:bg-neutral-100 dark:hover:bg-neutral-800"
      trigger={
        <>
          <WorkspaceMark name={current.name} />
          <span className="min-w-0 flex-1 truncate">{current.name}</span>
          <ChevronsUpDown className="size-4 shrink-0 text-neutral-400" aria-hidden />
        </>
      }
      header="Workspaces"
      items={[
        ...workspaces.map((w) => ({
          key: w.id,
          label: w.name,
          icon: <WorkspaceMark name={w.name} />,
          checked: w.id === current.id,
          onSelect: () => void navigate(`/w/${w.slug}`),
        })),
        {
          key: 'create',
          label: 'Create workspace',
          icon: <Plus className="size-4" aria-hidden />,
          onSelect: () => void navigate('/new'),
        },
      ]}
    />
  );
}
