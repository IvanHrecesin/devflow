import { cn } from '../lib/cn';

export function Logo({ className, withText = true }: { className?: string; withText?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2 font-semibold tracking-tight', className)}>
      <svg viewBox="0 0 24 24" className="size-6" aria-hidden>
        <rect width="24" height="24" rx="6" className="fill-accent-600 dark:fill-accent-500" />
        <path
          d="M7 7h4.5a5 5 0 0 1 0 10H7z"
          className="fill-none stroke-white"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path d="M14 12h3" className="stroke-white/70" strokeWidth="2" strokeLinecap="round" />
      </svg>
      {withText && <span>DevFlow</span>}
    </span>
  );
}
