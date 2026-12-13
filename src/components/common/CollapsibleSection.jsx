import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

export function CollapsibleSection({
  id,
  title,
  subtitle,
  icon: Icon,
  badge,
  headerAction,
  defaultOpen = false,
  className = '',
  children,
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section
      id={id}
      className={`card scroll-mt-20 overflow-hidden border border-slate-200/80 dark:border-slate-700/80 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-3 text-left transition hover:opacity-85"
        >
          {Icon && (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-forest-50 text-forest-600 dark:bg-forest-900/40 dark:text-forest-400">
              <Icon className="h-4.5 w-4.5" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-extrabold text-charcoal dark:text-white sm:text-lg">
                {title}
              </h2>
              {badge !== undefined && badge !== null && (
                <span className="rounded-full bg-forest-50 px-2.5 py-0.5 text-xs font-bold text-forest-700 dark:bg-forest-900/50 dark:text-forest-300">
                  {badge}
                </span>
              )}
            </div>
            {subtitle && (
              <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                {subtitle}
              </p>
            )}
          </div>
          <span className="ml-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
            {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </span>
        </button>

        {headerAction && (
          <div className="flex shrink-0 items-center gap-2" onClick={(e) => e.stopPropagation()}>
            {headerAction}
          </div>
        )}
      </div>

      {open && (
        <div className="border-t border-slate-100 px-5 py-5 dark:border-slate-800 sm:px-6">
          {children}
        </div>
      )}
    </section>
  );
}
