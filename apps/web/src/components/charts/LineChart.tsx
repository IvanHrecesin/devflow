import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { cn } from '../../lib/cn';
import { niceMax } from './scale';

export interface LineSeries {
  key: string;
  label: string;
  /** A CSS colour, normally a `var(--series-n)` token. */
  color: string;
}

export interface LinePoint {
  /** Category label for the x axis (here: a YYYY-MM-DD day). */
  x: string;
  values: Record<string, number>;
}

const HEIGHT = 200;
const PAD = { top: 12, right: 88, bottom: 28, left: 32 };

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(280, Math.floor(entry.contentRect.width)));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/**
 * Multi-series line chart: one y axis, hairline grid, 2px lines, legend plus
 * direct end labels, a crosshair tooltip on hover or arrow keys, and a table
 * view. Series colours come from validated tokens; all text uses text inks.
 */
export function LineChart({
  title,
  series,
  points,
  formatX,
}: {
  title: string;
  series: LineSeries[];
  points: LinePoint[];
  formatX: (x: string) => string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const descriptionId = useId();

  const innerW = width - PAD.left - PAD.right;
  const innerH = HEIGHT - PAD.top - PAD.bottom;
  const max = niceMax(
    Math.max(0, ...points.flatMap((p) => series.map((s) => p.values[s.key] ?? 0))),
  );
  const x = (i: number) =>
    PAD.left + (points.length <= 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const y = (v: number) => PAD.top + innerH - (v / max) * innerH;
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
  const xLabels =
    points.length > 0 ? [0, Math.floor((points.length - 1) / 2), points.length - 1] : [];

  const path = (key: string) =>
    points
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.values[key] ?? 0).toFixed(1)}`)
      .join('');

  // End labels, nudged apart when the last values sit close together.
  const last = points.length - 1;
  const ends = series
    .map((s) => ({ s, y: y(points[last]?.values[s.key] ?? 0) }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) {
    const prev = ends[i - 1];
    const cur = ends[i];
    if (prev && cur && cur.y - prev.y < 14) cur.y = prev.y + 14;
  }

  const onPointer = (e: PointerEvent<SVGRectElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    setActive(Math.min(points.length - 1, Math.max(0, Math.round(ratio * (points.length - 1)))));
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    setActive((i) => {
      const start = i ?? last;
      return Math.min(last, Math.max(0, start + (e.key === 'ArrowRight' ? 1 : -1)));
    });
  };

  const activePoint = active === null ? null : points[active];
  const totals = series.map((s) => ({
    s,
    total: points.reduce((sum, p) => sum + (p.values[s.key] ?? 0), 0),
  }));

  return (
    <figure className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <figcaption className="text-sm font-semibold">{title}</figcaption>
        <ul
          className="flex flex-wrap gap-3 text-xs text-neutral-600 dark:text-neutral-400"
          aria-label="Legend"
        >
          {totals.map(({ s, total }) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span
                className="h-0.5 w-4 rounded-full"
                style={{ backgroundColor: s.color }}
                aria-hidden
              />
              {s.label} <span className="tabular-nums">({total})</span>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => setShowTable((v) => !v)}
          className="ml-auto text-xs font-medium text-accent-600 hover:underline dark:text-accent-400"
        >
          {showTable ? 'Show chart' : 'Show table'}
        </button>
      </div>

      {showTable ? (
        <div className="max-h-64 overflow-auto rounded-md border border-neutral-200 dark:border-neutral-800">
          <table className="w-full text-sm">
            <caption className="sr-only">{title}</caption>
            <thead className="sticky top-0 bg-neutral-50 text-xs text-neutral-500 dark:bg-neutral-900">
              <tr>
                <th scope="col" className="px-3 py-1.5 text-left font-medium">
                  Day
                </th>
                {series.map((s) => (
                  <th key={s.key} scope="col" className="px-3 py-1.5 text-right font-medium">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {points.map((p) => (
                <tr key={p.x}>
                  <th scope="row" className="px-3 py-1 text-left font-normal">
                    {formatX(p.x)}
                  </th>
                  {series.map((s) => (
                    <td key={s.key} className="px-3 py-1 text-right tabular-nums">
                      {p.values[s.key] ?? 0}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={ref} className="relative">
          <svg
            width={width}
            height={HEIGHT}
            viewBox={`0 0 ${width} ${HEIGHT}`}
            className="block max-w-full focus-visible:outline-2 focus-visible:outline-accent-500"
            role="img"
            aria-label={`${title}. ${totals.map(({ s, total }) => `${s.label}: ${total}`).join(', ')}. Use left and right arrows to read single days, or show the table.`}
            aria-describedby={descriptionId}
            tabIndex={0}
            onKeyDown={onKey}
            onBlur={() => setActive(null)}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line
                  x1={PAD.left}
                  x2={PAD.left + innerW}
                  y1={y(t)}
                  y2={y(t)}
                  stroke="var(--chart-grid)"
                  strokeWidth={1}
                />
                <text
                  x={PAD.left - 8}
                  y={y(t)}
                  dy="0.32em"
                  textAnchor="end"
                  className="fill-neutral-500 text-[10px] tabular-nums"
                >
                  {Number.isInteger(t) ? t : ''}
                </text>
              </g>
            ))}
            {xLabels.map((i) => {
              const p = points[i];
              return p ? (
                <text
                  key={i}
                  x={x(i)}
                  y={HEIGHT - 8}
                  textAnchor={i === 0 ? 'start' : i === last ? 'end' : 'middle'}
                  className="fill-neutral-500 text-[10px]"
                >
                  {formatX(p.x)}
                </text>
              ) : null;
            })}
            {series.map((s) => (
              <path
                key={s.key}
                d={path(s.key)}
                fill="none"
                stroke={s.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
            {ends.map(({ s, y: labelY }) => (
              <g key={s.key}>
                <circle
                  cx={x(last)}
                  cy={y(points[last]?.values[s.key] ?? 0)}
                  r={3}
                  fill={s.color}
                />
                <text
                  x={x(last) + 8}
                  y={labelY}
                  dy="0.32em"
                  className="fill-neutral-600 text-[11px] dark:fill-neutral-300"
                >
                  {s.label}
                </text>
              </g>
            ))}
            {activePoint && active !== null && (
              <g>
                <line
                  x1={x(active)}
                  x2={x(active)}
                  y1={PAD.top}
                  y2={PAD.top + innerH}
                  stroke="currentColor"
                  className="text-neutral-400"
                  strokeWidth={1}
                />
                {series.map((s) => (
                  <circle
                    key={s.key}
                    cx={x(active)}
                    cy={y(activePoint.values[s.key] ?? 0)}
                    r={4.5}
                    fill={s.color}
                    stroke="var(--color-white, #fff)"
                    strokeWidth={2}
                    className="dark:stroke-neutral-900"
                  />
                ))}
              </g>
            )}
            {/* Hit area larger than the marks. */}
            <rect
              x={PAD.left}
              y={PAD.top}
              width={innerW}
              height={innerH}
              fill="transparent"
              onPointerMove={onPointer}
              onPointerLeave={() => setActive(null)}
            />
          </svg>
          {activePoint && active !== null && (
            <div
              role="status"
              className={cn(
                'pointer-events-none absolute top-2 z-10 min-w-36 rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs shadow-md dark:border-neutral-700 dark:bg-neutral-900',
              )}
              style={{
                left: Math.min(Math.max(x(active) + 12, 0), width - 160),
              }}
            >
              <p className="mb-1 font-medium">{formatX(activePoint.x)}</p>
              {series.map((s) => (
                <p key={s.key} className="flex items-center gap-2">
                  <span
                    className="size-2 rounded-full"
                    style={{ backgroundColor: s.color }}
                    aria-hidden
                  />
                  <span className="flex-1 text-neutral-600 dark:text-neutral-400">{s.label}</span>
                  <span className="font-medium tabular-nums">{activePoint.values[s.key] ?? 0}</span>
                </p>
              ))}
            </div>
          )}
          <p id={descriptionId} className="sr-only">
            One point per day from {points[0] ? formatX(points[0].x) : ''} to{' '}
            {points[last] ? formatX(points[last].x) : ''}.
          </p>
        </div>
      )}
    </figure>
  );
}
