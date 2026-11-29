import {
  FolderKanban,
  LayoutDashboard,
  Menu as MenuIcon,
  Search,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router';
import { Logo } from '../components/Logo';
import { useCurrentWorkspace } from '../features/workspaces/current-workspace';
import { cn } from '../lib/cn';
import { NotificationBell } from '../features/notifications/NotificationBell';
import { UserMenu } from './UserMenu';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
}

function SidebarContent() {
  const workspace = useCurrentWorkspace();
  const items: NavItem[] = [
    {
      to: 'dashboard',
      label: 'Dashboard',
      icon: <LayoutDashboard className="size-4" aria-hidden />,
    },
    { to: 'projects', label: 'Projects', icon: <FolderKanban className="size-4" aria-hidden /> },
    { to: 'search', label: 'Search', icon: <Search className="size-4" aria-hidden /> },
    { to: 'members', label: 'Members', icon: <Users className="size-4" aria-hidden /> },
    { to: 'settings', label: 'Settings', icon: <Settings className="size-4" aria-hidden /> },
  ];

  return (
    <div className="flex h-full flex-col gap-4 p-3">
      <WorkspaceSwitcher />
      <nav aria-label="Workspace" className="flex-1">
        <ul className="space-y-0.5">
          {items.map((item) => (
            <li key={item.to}>
              <NavLink
                to={`/w/${workspace.slug}/${item.to}`}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors',
                    isActive
                      ? 'bg-neutral-200/70 font-medium text-neutral-900 dark:bg-neutral-800 dark:text-white'
                      : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800/60 dark:hover:text-white',
                  )
                }
              >
                {item.icon}
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="space-y-0.5">
        <NotificationBell />
        <UserMenu />
      </div>
    </div>
  );
}

/** Off-canvas navigation for small screens, built on <dialog> for focus handling. */
function MobileNav({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-label="Navigation"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="m-0 h-dvh max-h-dvh w-72 max-w-[85vw] border-r border-neutral-200 bg-neutral-50 p-0 text-neutral-900 backdrop:bg-neutral-950/40 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between px-4 pt-3">
          <Logo />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="rounded p-1.5 text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
        {open && (
          <div className="min-h-0 flex-1">
            <SidebarContent />
          </div>
        )}
      </div>
    </dialog>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const location = useLocation();
  // The drawer belongs to the page it was opened on, so navigating closes it.
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const navOpen = openedOn === location.pathname;
  const setNavOpen = (open: boolean) => setOpenedOn(open ? location.pathname : null);

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-neutral-200 bg-neutral-50 md:flex dark:border-neutral-800 dark:bg-neutral-900/40">
        <div className="px-5 pt-4">
          <Logo />
        </div>
        <SidebarContent />
      </aside>
      <MobileNav open={navOpen} onClose={() => setNavOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 items-center gap-2 border-b border-neutral-200 px-3 md:hidden dark:border-neutral-800">
          <button
            type="button"
            onClick={() => setNavOpen(true)}
            aria-label="Open navigation"
            aria-expanded={navOpen}
            className="rounded p-1.5 text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            <MenuIcon className="size-5" aria-hidden />
          </button>
          <Logo />
        </header>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}

/** Title row at the top of each signed-in page. */
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-neutral-200 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-8 dark:border-neutral-800">
      <div className="min-w-0">
        <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
        {description && (
          <p className="mt-0.5 text-sm text-neutral-500 dark:text-neutral-400">{description}</p>
        )}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}
