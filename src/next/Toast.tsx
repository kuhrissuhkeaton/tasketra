import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

// Quiet confirmations after an action (mockup R36): what happened, what
// changed, and a way to undo. One at a time, read out politely, gone after
// 10 seconds unless the pointer or focus is on it.

export type ToastInput = { title: string; detail?: string; undo?: () => void | Promise<void> };
type ToastApi = { show: (t: ToastInput) => void };

const ToastContext = createContext<ToastApi>({ show: () => {} });

export function useToast(): ToastApi {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<(ToastInput & { key: number }) | null>(null);
  const [held, setHeld] = useState(false);
  const timer = useRef<number | null>(null);

  const show = useCallback((t: ToastInput) => setToast({ ...t, key: Date.now() }), []);

  useEffect(() => {
    if (timer.current) window.clearTimeout(timer.current);
    if (!toast || held) return;
    timer.current = window.setTimeout(() => setToast(null), 10_000);
    return () => { if (timer.current) window.clearTimeout(timer.current); };
  }, [toast, held]);

  async function undo() {
    const fn = toast?.undo;
    setToast(null);
    if (fn) await fn();
  }

  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      <div className="nx-toast-region" role="status" aria-live="polite">
        {toast && (
          <div
            key={toast.key}
            className="nx-toast"
            onMouseEnter={() => setHeld(true)}
            onMouseLeave={() => setHeld(false)}
            onFocus={() => setHeld(true)}
            onBlur={() => setHeld(false)}
          >
            <div className="nx-toast-text">
              <strong>{toast.title}</strong>
              {toast.detail && <span>{toast.detail}</span>}
            </div>
            {toast.undo && <button type="button" className="nx-toast-btn" onClick={undo}>Undo</button>}
            <button type="button" className="nx-toast-close" aria-label="Dismiss" onClick={() => setToast(null)}>×</button>
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}
