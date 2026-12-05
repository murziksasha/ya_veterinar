"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Locale } from "@vetsync/shared";
import { t } from "@/i18n/messages";
import { useDebounced } from "@/lib/hooks";

/* ---------- Toasts ---------- */

type Toast = { id: number; kind: "success" | "error"; text: string };
type ToastApi = (kind: Toast["kind"], text: string) => void;

const ToastContext = createContext<ToastApi>(() => undefined);

export function ToastProvider({ children, locale }: { children: ReactNode; locale: Locale }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const counter = useRef(0);
  const region = useRef<HTMLDivElement>(null);

  // A popover sits in the top layer, so toasts stay above open <dialog> elements.
  useEffect(() => {
    const element = region.current;
    if (!element || typeof element.showPopover !== "function") {
      return;
    }
    if (element.matches(":popover-open")) {
      element.hidePopover();
    }
    if (toasts.length > 0) {
      element.showPopover();
    }
  }, [toasts]);

  const push = useCallback<ToastApi>((kind, text) => {
    counter.current += 1;
    const id = counter.current;
    setToasts((list) => [...list.slice(-3), { id, kind, text }]);
    setTimeout(() => setToasts((list) => list.filter((toast) => toast.id !== id)), kind === "error" ? 7000 : 3500);
  }, []);

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div ref={region} popover="manual" className="toast-region" role="status" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast toast-${toast.kind}`} role={toast.kind === "error" ? "alert" : undefined}>
            <span>{toast.text}</span>
            <button
              type="button"
              className="toast-close"
              aria-label={t(locale, "close")}
              onClick={() => setToasts((list) => list.filter((item) => item.id !== toast.id))}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  return useContext(ToastContext);
}

/* ---------- Modal ---------- */

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) {
      return;
    }
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`modal${wide ? " modal-wide" : ""}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current) {
          onClose();
        }
      }}
    >
      {open ? (
        <div className="modal-body">
          <header className="modal-header">
            <h2 id={titleId}>{title}</h2>
            <button type="button" className="icon-button" aria-label="×" onClick={onClose}>
              ×
            </button>
          </header>
          <div className="modal-content">{children}</div>
          {footer ? <footer className="modal-footer">{footer}</footer> : null}
        </div>
      ) : null}
    </dialog>
  );
}

/* ---------- Confirm ---------- */

type ConfirmOptions = { title: string; body?: string; confirmLabel?: string; danger?: boolean };
type ConfirmApi = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmApi>(async () => false);

export function ConfirmProvider({ children, locale }: { children: ReactNode; locale: Locale }) {
  const [state, setState] = useState<(ConfirmOptions & { resolve: (value: boolean) => void }) | undefined>();

  const confirm = useCallback<ConfirmApi>(
    (options) => new Promise<boolean>((resolve) => setState({ ...options, resolve })),
    [],
  );

  function finish(value: boolean) {
    state?.resolve(value);
    setState(undefined);
  }

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Modal
        open={Boolean(state)}
        onClose={() => finish(false)}
        title={state?.title ?? ""}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => finish(false)}>
              {t(locale, "cancel")}
            </button>
            <button
              type="button"
              className={`btn ${state?.danger ? "btn-danger" : "btn-primary"}`}
              onClick={() => finish(true)}
              autoFocus
            >
              {state?.confirmLabel ?? t(locale, "confirm")}
            </button>
          </>
        }
      >
        {state?.body ? <p className="muted">{state.body}</p> : null}
      </Modal>
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmApi {
  return useContext(ConfirmContext);
}

/* ---------- Layout helpers ---------- */

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        <h1 className="page-title">{title}</h1>
        {subtitle ? <p className="page-subtitle">{subtitle}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </header>
  );
}

export function Badge({ tone = "neutral", children }: { tone?: "neutral" | "success" | "warning" | "danger" | "info"; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function Field({
  label,
  children,
  hint,
  optional,
  locale,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
  optional?: boolean;
  locale?: Locale;
}) {
  return (
    <label className="form-label">
      <span>
        {label}
        {optional && locale ? <span className="muted"> ({t(locale, "optional")})</span> : null}
      </span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function StateView({
  locale,
  loading,
  error,
  empty,
  emptyText,
  onRetry,
  errorText,
  children,
}: {
  locale: Locale;
  loading: boolean;
  error?: string;
  empty?: boolean;
  emptyText?: string;
  onRetry?: () => void;
  errorText?: string;
  children: ReactNode;
}) {
  if (loading) {
    return (
      <div className="state state-loading" aria-busy="true">
        <span className="spinner" aria-hidden="true" />
        {t(locale, "loading")}
      </div>
    );
  }
  if (error) {
    return (
      <div className="state state-error" role="alert">
        <p>{errorText ?? t(locale, "error.unknown")}</p>
        {onRetry ? (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
            {t(locale, "retry")}
          </button>
        ) : null}
      </div>
    );
  }
  if (empty) {
    return <div className="state state-empty">{emptyText ?? t(locale, "emptyState")}</div>;
  }
  return <>{children}</>;
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: Array<{ id: T; label: string; count?: number }>;
  value: T;
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={tab.id === value}
          className={`tab${tab.id === value ? " tab-active" : ""}`}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
          {tab.count !== undefined ? <span className="tab-count">{tab.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/* ---------- Searchable picker ---------- */

export function EntityPicker<T extends { id: string }>({
  locale,
  label,
  value,
  onChange,
  search,
  getLabel,
  getDetail,
  placeholder,
  required,
  disabled,
}: {
  locale: Locale;
  label: string;
  value: T | null;
  onChange: (value: T | null) => void;
  search: (query: string) => Promise<T[]>;
  getLabel: (item: T) => string;
  getDetail?: (item: T) => string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
}) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<T[]>([]);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const debounced = useDebounced(text, 250);
  const listId = useId();
  const inputId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }
    let alive = true;
    setLoading(true);
    search(debounced.trim())
      .then((rows) => {
        if (alive) {
          setOptions(rows);
          setActive(0);
        }
      })
      .catch(() => {
        if (alive) {
          setOptions([]);
        }
      })
      .finally(() => {
        if (alive) {
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [debounced, open, search]);

  function choose(item: T) {
    onChange(item);
    setText("");
    setOpen(false);
  }

  if (value) {
    return (
      <div className="form-label">
        <span>{label}</span>
        <div className="picker-selected">
          <span>
            <strong>{getLabel(value)}</strong>
            {getDetail ? <span className="muted"> · {getDetail(value)}</span> : null}
          </span>
          {disabled ? null : (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onChange(null)}>
              {t(locale, "edit")}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="form-label picker">
      <label htmlFor={inputId}>{label}</label>
      <input
        id={inputId}
        className="form-input"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options[active] ? `${listId}-${options[active].id}` : undefined}
        value={text}
        placeholder={placeholder ?? t(locale, "search")}
        required={required}
        disabled={disabled}
        autoComplete="off"
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(event) => {
          setText(event.target.value);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
            setActive((index) => Math.min(index + 1, options.length - 1));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((index) => Math.max(index - 1, 0));
          } else if (event.key === "Enter" && open && options[active]) {
            event.preventDefault();
            choose(options[active]);
          } else if (event.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      {open ? (
        <ul className="picker-list" role="listbox" id={listId}>
          {loading && options.length === 0 ? <li className="picker-empty">{t(locale, "loading")}</li> : null}
          {!loading && options.length === 0 ? <li className="picker-empty">{t(locale, "noResults")}</li> : null}
          {options.map((item, index) => (
            <li
              key={item.id}
              id={`${listId}-${item.id}`}
              role="option"
              aria-selected={index === active}
              className={`picker-option${index === active ? " picker-option-active" : ""}`}
              onMouseDown={(event) => {
                event.preventDefault();
                choose(item);
              }}
              onMouseEnter={() => setActive(index)}
            >
              <strong>{getLabel(item)}</strong>
              {getDetail ? <span className="muted">{getDetail(item)}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
