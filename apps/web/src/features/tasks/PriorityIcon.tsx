import type { Priority } from '@devflow/shared';
import { cn } from '../../lib/cn';
import { PRIORITY_LABELS } from './task-meta';

const LEVEL: Record<Priority, number> = { NONE: 0, LOW: 1, MEDIUM: 2, HIGH: 3, URGENT: 4 };

/** Signal-strength bars; urgent is a filled red mark. */
export function PriorityIcon({ priority, className }: { priority: Priority; className?: string }) {
  const label = PRIORITY_LABELS[priority];
  if (priority === 'URGENT') {
    return (
      <svg viewBox="0 0 16 16" className={cn('size-4', className)} role="img" aria-label={label}>
        <title>{label}</title>
        <rect x="1" y="1" width="14" height="14" rx="3" className="fill-red-500" />
        <path d="M8 4v5M8 11.5v.5" className="stroke-white" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  const level = LEVEL[priority];
  return (
    <svg viewBox="0 0 16 16" className={cn('size-4', className)} role="img" aria-label={label}>
      <title>{label}</title>
      {[0, 1, 2].map((i) => (
        <rect
          key={i}
          x={2 + i * 4.5}
          y={10 - i * 3}
          width="3"
          height={4 + i * 3}
          rx="1"
          className={
            i < level
              ? 'fill-neutral-600 dark:fill-neutral-300'
              : 'fill-neutral-300 dark:fill-neutral-700'
          }
        />
      ))}
    </svg>
  );
}
