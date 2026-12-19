import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';

export type ToastTone = 'gold' | 'win' | 'error' | 'info';

interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  showToast: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, tone: ToastTone = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      window.setTimeout(() => dismiss(id), 3600);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed right-4 bottom-20 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2 lg:bottom-5"
      >
        {toasts.map((toast) => {
          const icon =
            toast.tone === 'win' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#00E701]" />
            ) : toast.tone === 'error' ? (
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#EF4444]" />
            ) : toast.tone === 'gold' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#D4AF37]" />
            ) : (
              <Info className="h-4 w-4 shrink-0 text-[#D4AF37]" />
            );

          const borderClass =
            toast.tone === 'win'
              ? 'border-[#00E701]/35'
              : toast.tone === 'error'
                ? 'border-[#EF4444]/40'
                : 'border-[#D4AF37]/35';

          return (
            <div
              key={toast.id}
              className={`pointer-events-auto flex items-center gap-3 rounded-xl border bg-[#171717]/95 px-4 py-3 text-sm text-[#F5F5F5] shadow-2xl backdrop-blur-md ${borderClass}`}
            >
              {icon}
              <span className="min-w-0 flex-1 leading-snug">{toast.message}</span>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                className="rounded-md p-1 text-[#9A9A9A] transition-colors hover:bg-[#1F1F1F] hover:text-[#F5F5F5]"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}
