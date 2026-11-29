import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

/** One headline number. A number is the right "chart" for a single value. */
export function StatTile({
  label,
  value,
  hint,
  tone = 'default',
  icon,
}: {
  label: string;
  value: number;
  hint?: ReactNode;
  /** `critical` pairs the red with an icon and wording; colour never stands alone. */
  tone?: 'default' | 'critical';
  icon?: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-neutral-200 bg-white px-4 py-3 dark:border-neutral-800 dark:bg-neutral-900">
      <dt className="flex items-center gap-1.5 text-xs font-medium text-neutral-500 dark:text-neutral-400">
        {icon}
        {label}
      </dt>
      <dd
        className={cn(
          'mt-1 text-2xl font-semibold tracking-tight tabular-nums',
          tone === 'critical' && value > 0 && 'text-red-600 dark:text-red-400',
        )}
      >
        {value.toLocaleString()}
      </dd>
      {hint && <dd className="mt-0.5 text-xs text-neutral-500">{hint}</dd>}
    </div>
  );
}
