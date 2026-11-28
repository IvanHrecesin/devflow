import { LogOut, Monitor, Moon, Sun } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Avatar } from '../components/ui/Avatar';
import { Menu } from '../components/ui/Menu';
import { authApi } from '../features/auth/auth-api';
import { useSession } from '../features/auth/use-session';
import { setThemePreference, useThemePreference } from '../theme/theme';

export function UserMenu() {
  const session = useSession();
  const theme = useThemePreference();
  const navigate = useNavigate();
  if (!session) return null;
  const { user } = session;

  return (
    <Menu
      label="Account and appearance"
      placement="above"
      triggerClassName="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
      trigger={
        <>
          <Avatar name={user.name} id={user.id} size="sm" />
          <span className="min-w-0 flex-1 truncate font-medium">{user.name}</span>
        </>
      }
      header={user.email}
      items={[
        {
          key: 'light',
          label: 'Light theme',
          icon: <Sun className="size-4" aria-hidden />,
          checked: theme === 'light',
          onSelect: () => setThemePreference('light'),
        },
        {
          key: 'dark',
          label: 'Dark theme',
          icon: <Moon className="size-4" aria-hidden />,
          checked: theme === 'dark',
          onSelect: () => setThemePreference('dark'),
        },
        {
          key: 'system',
          label: 'Match system',
          icon: <Monitor className="size-4" aria-hidden />,
          checked: theme === 'system',
          onSelect: () => setThemePreference('system'),
        },
        {
          key: 'sign-out',
          label: 'Sign out',
          icon: <LogOut className="size-4" aria-hidden />,
          tone: 'danger',
          onSelect: () => {
            void authApi.logout().finally(() => void navigate('/login', { replace: true }));
          },
        },
      ]}
    />
  );
}
