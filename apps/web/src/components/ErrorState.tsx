import { AlertTriangle } from 'lucide-react';
import type { ReactNode } from 'react';
import { errorMessage } from '../lib/api/client';
import { Button } from './ui/Button';

/** A failed load, with a way to try again. */
export function ErrorState({
  error,
  onRetry,
  title = 'Could not load this',
  action,
}: {
  error: unknown;
  onRetry?: () => void;
  title?: string;
  action?: ReactNode;
}) {
  return (
    <div role="alert" className="flex flex-col items-center px-6 py-12 text-center">
      <AlertTriangle className="mb-3 size-6 text-amber-500" aria-hidden />
      <h2 className="text-sm font-semibold">{title}</h2>
      <p className="mt-1 max-w-sm text-sm text-neutral-500 dark:text-neutral-400">
        {errorMessage(error)}
      </p>
      <div className="mt-4 flex gap-2">
        {onRetry && (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Try again
          </Button>
        )}
        {action}
      </div>
    </div>
  );
}
