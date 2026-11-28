import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

type Tone = 'error' | 'success' | 'info';

const tones: Record<Tone, string> = {
  error:
    'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200',
  success:
    'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200',
  info: 'border-neutral-200 bg-neutral-50 text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300',
};

const icons: Record<Tone, ReactNode> = {
  error: <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />,
  success: <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />,
  info: <Info className="mt-0.5 size-4 shrink-0" aria-hidden />,
};

export function Alert({
  tone = 'info',
  children,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn('flex gap-2 rounded-md border px-3 py-2.5 text-sm', tones[tone], className)}
    >
      {icons[tone]}
      <div className="min-w-0">{children}</div>
    </div>
  );
}
