import React, { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';

const cx = (...parts) => parts.filter(Boolean).join(' ');

const BUTTON_STYLES = {
  primary: 'bg-accent text-white hover:bg-accent-strong',
  dark: 'bg-ink text-white hover:bg-black',
  outline: 'border border-line bg-white text-ink hover:bg-subtle',
  ghost: 'text-muted hover:bg-subtle hover:text-ink',
  danger: 'border border-line bg-white text-danger hover:bg-danger-soft'
};

export function Button({ variant = 'outline', icon: Icon, loading = false, className, children, disabled, type = 'button', ...props }) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cx(
        'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 text-xs font-semibold transition-colors disabled:opacity-50',
        BUTTON_STYLES[variant],
        className
      )}
      {...props}
    >
      {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : Icon && <Icon className="h-3.5 w-3.5" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function IconButton({ icon: Icon, label, active = false, className, ...props }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={cx(
        'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors disabled:opacity-40',
        active ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-subtle hover:text-ink',
        className
      )}
      {...props}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

const BADGE_STYLES = {
  neutral: 'bg-subtle text-muted',
  accent: 'bg-accent-soft text-accent-strong',
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  danger: 'bg-danger-soft text-danger'
};

export function Badge({ tone = 'neutral', className, children }) {
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-2xs font-semibold', BADGE_STYLES[tone], className)}>
      {children}
    </span>
  );
}

export const inputClass =
  'w-full rounded-md border border-line bg-white px-3 py-2 text-sm text-ink placeholder:text-faint transition-colors focus:border-accent focus:ring-2 focus:ring-accent/15 disabled:opacity-60';

export function Field({ label, hint, children }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-semibold text-ink">
        {label}
      </label>
      {React.cloneElement(children, { id })}
      {hint && <p className="mt-1.5 text-2xs text-faint">{hint}</p>}
    </div>
  );
}

/** Segmented control. options: [{ id, label, count? }] */
export function Tabs({ options, value, onChange, label }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex shrink-0 rounded-md bg-subtle p-0.5">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="tab"
          aria-selected={value === option.id}
          onClick={() => onChange(option.id)}
          className={cx(
            'flex h-7 items-center gap-1.5 whitespace-nowrap rounded px-2.5 text-xs font-semibold transition-colors',
            value === option.id ? 'bg-white text-ink shadow-xs' : 'text-muted hover:text-ink'
          )}
        >
          {option.label}
          {option.count > 0 && <span className="text-2xs tabular-nums text-faint">{option.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Modal({ title, description, onClose, children, footer, width = 'max-w-lg' }) {
  const panelRef = useRef(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    const previous = document.activeElement;
    const panel = panelRef.current;
    (panel.querySelector('[autofocus], input, textarea, select') || panel).focus();

    const onKeyDown = (event) => {
      if (event.key === 'Escape') closeRef.current();
      if (event.key !== 'Tab') return;
      const focusable = [...panel.querySelectorAll('button, [href], input, select, textarea')].filter((el) => !el.disabled);
      if (focusable.length === 0) return;
      const edge = event.shiftKey ? focusable[0] : focusable.at(-1);
      if (document.activeElement === edge) {
        event.preventDefault();
        (event.shiftKey ? focusable.at(-1) : focusable[0]).focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      previous?.focus?.();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={cx('flex max-h-[88vh] w-full flex-col overflow-hidden rounded-xl border border-line bg-white shadow-xl outline-none', width)}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 className="text-base font-bold tracking-tight text-ink">{title}</h2>
            {description && <p className="mt-0.5 text-xs text-muted">{description}</p>}
          </div>
          <IconButton icon={X} label="Close" onClick={onClose} className="-mr-2 -mt-1" />
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function EmptyState({ icon: Icon, title, children, action }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {Icon && <Icon className="mb-3 h-6 w-6 text-faint" aria-hidden="true" />}
      <h3 className="text-sm font-bold text-ink">{title}</h3>
      <div className="mt-1 max-w-sm text-xs leading-relaxed text-muted">{children}</div>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Notice({ tone = 'warn', children, onDismiss }) {
  const styles = { warn: 'bg-warn-soft text-warn', danger: 'bg-danger-soft text-danger', ok: 'bg-ok-soft text-ok' };
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={cx('flex items-start gap-2 rounded-md px-3 py-2 text-xs font-medium', styles[tone])}>
      {tone === 'ok' ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
      <div className="min-w-0 flex-1">{children}</div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label="Dismiss" className="shrink-0">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const show = useCallback((message, tone = 'ok') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((list) => [...list.slice(-2), { id, message, tone }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), tone === 'danger' ? 7000 : 4000);
  }, []);
  const value = useMemo(() => show, [show]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed left-1/2 top-14 z-[60] flex w-80 max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col gap-2">
        {toasts.map((toast) => (
          <div key={toast.id} className="pointer-events-auto flex items-start gap-2 rounded-lg bg-ink px-3.5 py-2.5 text-xs font-medium text-white shadow-lg">
            {toast.tone === 'danger' ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />}
            <span className="min-w-0 break-words">{toast.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
