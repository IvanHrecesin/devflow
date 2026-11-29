import type { ReactNode } from 'react';

export interface BarRow {
  key: string;
  label: ReactNode;
  value: number;
  /** Shown after the value, e.g. "2 overdue". */
  note?: ReactNode;
  /** Plain-text label for the accessible description. */
  text: string;
}

/**
 * Horizontal bars on one baseline, one hue, figures always visible (so no
 * reader depends on colour or hover). Rows keep the caller's order: natural
 * order for statuses and priorities, ranked for people.
 */
export function BarRows({
  rows,
  max,
  unit,
  emptyText = 'Nothing to show yet.',
}: {
  rows: BarRow[];
  /** Scale maximum; defaults to the largest value. */
  max?: number;
  unit: string;
  emptyText?: string;
}) {
  const top = Math.max(max ?? 0, ...rows.map((r) => r.value), 1);
  if (rows.length === 0) return <p className="py-4 text-sm text-neutral-500">{emptyText}</p>;
  return (
    <ul className="space-y-2.5">
      {rows.map((row) => {
        const width = (row.value / top) * 100;
        return (
          <li
            key={row.key}
            className="grid grid-cols-[minmax(6rem,9rem)_1fr_auto] items-center gap-3"
          >
            <span className="truncate text-sm text-neutral-700 dark:text-neutral-300">
              {row.label}
            </span>
            <span
              className="h-2 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800"
              role="img"
              aria-label={`${row.text}: ${row.value} ${row.value === 1 ? unit.replace(/s$/, '') : unit}`}
            >
              <span
                className="block h-full rounded-full transition-[width] duration-300"
                style={{ width: `${width}%`, backgroundColor: 'var(--series-1)' }}
              />
            </span>
            <span className="min-w-12 text-right text-sm tabular-nums">
              <span className="font-medium">{row.value}</span>
              {row.note && <span className="ml-2 text-xs">{row.note}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
