import type { NotificationItem } from '@devflow/shared';
import { Bell } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { errorMessage } from '../../lib/api/client';
import { cn } from '../../lib/cn';
import { fullDateTime, timeAgo } from '../../lib/time';
import { useWorkspaces } from '../workspaces/workspaces-api';
import { describeNotification, notificationDetail } from './describe-notification';
import { useMarkRead, useNotifications, useUnreadCount } from './notifications-api';

/**
 * Bell with the unread count; opens a panel of recent notifications from
 * every workspace. Opening one marks it read and goes to the task.
 */
export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const unread = useUnreadCount();
  const list = useNotifications(unreadOnly, open);
  const { one, all } = useMarkRead();
  const { data: workspaces = [] } = useWorkspaces();
  const navigate = useNavigate();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const count = unread.data ?? 0;

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open]);

  const go = (n: NotificationItem) => {
    if (!n.readAt) one.mutate(n.id);
    const slug = workspaces.find((w) => w.id === n.workspaceId)?.slug;
    setOpen(false);
    if (!slug) return;
    void navigate(n.task ? `/w/${slug}/tasks/${n.task.id}` : `/w/${slug}/members`);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={count > 0 ? `Notifications, ${count} unread` : 'Notifications'}
        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
      >
        <Bell className="size-4" aria-hidden />
        <span className="flex-1 text-left">Notifications</span>
        {count > 0 && (
          <span
            aria-hidden
            className="min-w-5 rounded-full bg-accent-600 px-1.5 text-center text-xs font-semibold text-white tabular-nums"
          >
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Notifications"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
              buttonRef.current?.focus();
            }
          }}
          className="absolute bottom-full left-0 z-40 mb-2 flex max-h-[70vh] w-[min(22rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-xl dark:border-neutral-800 dark:bg-neutral-900"
        >
          <div className="flex items-center gap-2 border-b border-neutral-200 px-3 py-2 dark:border-neutral-800">
            <h2 className="text-sm font-semibold">Notifications</h2>
            <label className="ml-auto flex items-center gap-1.5 text-xs text-neutral-500">
              <input
                type="checkbox"
                checked={unreadOnly}
                onChange={(e) => setUnreadOnly(e.target.checked)}
                className="accent-accent-600"
              />
              Unread only
            </label>
            <Button
              variant="ghost"
              size="sm"
              disabled={count === 0}
              loading={all.isPending}
              onClick={() => all.mutate()}
            >
              Mark all read
            </Button>
          </div>
          <div className="overflow-y-auto">
            {list.isPending ? (
              <p className="px-3 py-6 text-center text-sm text-neutral-500">Loading…</p>
            ) : list.isError ? (
              <p role="alert" className="px-3 py-6 text-center text-sm text-red-600">
                {errorMessage(list.error)}
              </p>
            ) : list.data.length === 0 ? (
              <p className="px-3 py-8 text-center text-sm text-neutral-500">
                {unreadOnly ? 'You are all caught up.' : 'No notifications yet.'}
              </p>
            ) : (
              <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {list.data.map((n) => {
                  const detail = notificationDetail(n);
                  return (
                    <li key={n.id}>
                      <button
                        type="button"
                        onClick={() => go(n)}
                        className={cn(
                          'flex w-full gap-3 px-3 py-2.5 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800/60',
                          !n.readAt && 'bg-accent-50/60 dark:bg-accent-500/10',
                        )}
                      >
                        {n.actor ? (
                          <Avatar
                            name={n.actor.name}
                            id={n.actor.id}
                            size="sm"
                            className="mt-0.5"
                          />
                        ) : (
                          <span className="size-6" aria-hidden />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm">
                            <span className="font-medium">{n.actor?.name ?? 'Someone'}</span>{' '}
                            {describeNotification(n)}
                            {!n.readAt && <span className="sr-only"> (unread)</span>}
                          </span>
                          {detail && (
                            <span className="block truncate text-xs text-neutral-500">
                              {detail}
                            </span>
                          )}
                          <time
                            dateTime={n.createdAt}
                            title={fullDateTime(n.createdAt)}
                            className="text-xs text-neutral-400"
                          >
                            {timeAgo(n.createdAt)}
                          </time>
                        </span>
                        {!n.readAt && (
                          <span
                            className="mt-2 size-2 shrink-0 rounded-full bg-accent-500"
                            aria-hidden
                          />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
