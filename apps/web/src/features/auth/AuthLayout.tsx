import type { ReactNode } from 'react';
import { Logo } from '../../components/Logo';

/** Centered card used by every signed-out page. */
export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-neutral-50 px-4 py-12 dark:bg-neutral-950">
      <Logo className="mb-8 text-lg" />
      <div className="w-full max-w-sm rounded-xl border border-neutral-200 bg-white p-6 shadow-sm sm:p-8 dark:border-neutral-800 dark:bg-neutral-900">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {subtitle && (
          <p className="mt-1.5 text-sm text-neutral-500 dark:text-neutral-400">{subtitle}</p>
        )}
        <div className="mt-6">{children}</div>
      </div>
      {footer && (
        <div className="mt-6 text-sm text-neutral-600 dark:text-neutral-400">{footer}</div>
      )}
    </main>
  );
}
