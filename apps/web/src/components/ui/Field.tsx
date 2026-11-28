import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

const control =
  'block rounded-md border bg-white px-3 text-sm text-neutral-900 shadow-sm transition-colors placeholder:text-neutral-400 focus:outline-2 focus:outline-offset-0 focus:outline-accent-500 disabled:cursor-not-allowed disabled:bg-neutral-50 disabled:text-neutral-500 dark:bg-neutral-900 dark:text-neutral-100 dark:disabled:bg-neutral-800';
const okBorder = 'border-neutral-300 dark:border-neutral-700';
const errorBorder = 'border-red-500 dark:border-red-500';

interface FieldFrameProps {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
  children: ReactNode;
  className?: string;
}

function FieldFrame({ id, label, hint, error, children, className }: FieldFrameProps) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <label
        htmlFor={id}
        className="block text-sm font-medium text-neutral-800 dark:text-neutral-200"
      >
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-sm text-neutral-500 dark:text-neutral-400">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function describedBy(id: string, error?: string, hint?: ReactNode) {
  if (error) return `${id}-error`;
  if (hint) return `${id}-hint`;
  return undefined;
}

export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
}

export function TextField({ label, hint, error, className, id, ...props }: TextFieldProps) {
  const generated = useId();
  const fieldId = id ?? generated;
  return (
    <FieldFrame id={fieldId} label={label} hint={hint} error={error} className={className}>
      <input
        id={fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fieldId, error, hint)}
        className={cn(control, 'h-9 w-full', error ? errorBorder : okBorder)}
        {...props}
      />
    </FieldFrame>
  );
}

export interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
  /** Visually hide the label (it stays available to screen readers). */
  hideLabel?: boolean;
}

export function SelectField({
  label,
  hint,
  error,
  className,
  id,
  hideLabel,
  children,
  ...props
}: SelectFieldProps) {
  const generated = useId();
  const fieldId = id ?? generated;
  const select = (
    <select
      id={fieldId}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy(fieldId, error, hint)}
      aria-label={hideLabel ? label : undefined}
      className={cn(
        control,
        'h-9 pr-8',
        error ? errorBorder : okBorder,
        hideLabel ? className : 'w-full',
      )}
      {...props}
    >
      {children}
    </select>
  );
  if (hideLabel) return select;
  return (
    <FieldFrame id={fieldId} label={label} hint={hint} error={error} className={className}>
      {select}
    </FieldFrame>
  );
}
