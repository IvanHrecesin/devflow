import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn';

export interface MenuItem {
  key: string;
  label: ReactNode;
  icon?: ReactNode;
  onSelect: () => void;
  /** Marks the current choice (e.g. the active workspace). */
  checked?: boolean;
  tone?: 'default' | 'danger';
}

/**
 * Accessible dropdown: Enter/Space/ArrowDown open it, arrow keys move,
 * Escape and outside clicks close it and return focus to the trigger.
 */
export function Menu({
  label,
  trigger,
  items,
  header,
  align = 'start',
  triggerClassName,
  placement = 'below',
}: {
  /** Accessible name of the trigger button. */
  label: string;
  trigger: ReactNode;
  items: MenuItem[];
  header?: ReactNode;
  align?: 'start' | 'end';
  triggerClassName?: string;
  placement?: 'below' | 'above';
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    itemRefs.current[0]?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open]);

  const move = (from: number, delta: number) => {
    const count = items.length;
    itemRefs.current[(from + delta + count) % count]?.focus();
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={triggerClassName}
      >
        {trigger}
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          className={cn(
            'absolute z-30 min-w-56 overflow-hidden rounded-md border border-neutral-200 bg-white py-1 shadow-lg dark:border-neutral-800 dark:bg-neutral-900',
            align === 'end' ? 'right-0' : 'left-0',
            placement === 'above' ? 'bottom-full mb-1' : 'top-full mt-1',
          )}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              close();
            }
            if (e.key === 'Tab') setOpen(false);
          }}
        >
          {header && (
            <div className="border-b border-neutral-200 px-3 py-2 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
              {header}
            </div>
          )}
          {items.map((item, index) => (
            <button
              key={item.key}
              ref={(el) => {
                itemRefs.current[index] = el;
              }}
              type="button"
              role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
              aria-checked={item.checked}
              tabIndex={-1}
              onClick={() => {
                close(false);
                item.onSelect();
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  move(index, 1);
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  move(index, -1);
                } else if (e.key === 'Home') {
                  e.preventDefault();
                  itemRefs.current[0]?.focus();
                } else if (e.key === 'End') {
                  e.preventDefault();
                  itemRefs.current[items.length - 1]?.focus();
                }
              }}
              className={cn(
                'flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm outline-none focus:bg-neutral-100 dark:focus:bg-neutral-800',
                item.tone === 'danger'
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-neutral-800 dark:text-neutral-200',
              )}
            >
              {item.icon && <span className="text-neutral-500">{item.icon}</span>}
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.checked && (
                <span className="text-accent-600 dark:text-accent-400" aria-hidden>
                  ✓
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
