import React, { useState, useEffect } from 'react';
import { CheckCircle2, AlertCircle, Info, AlertTriangle, X } from 'lucide-react';
import { subscribeToast, ToastMessage } from '../utils/toast';

export const ToastContainer: React.FC = () => {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    const unsubscribe = subscribeToast((newToast) => {
      setToasts((prev) => [...prev, newToast]);

      const timer = setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== newToast.id));
      }, newToast.duration || 3500);

      return () => clearTimeout(timer);
    });

    return unsubscribe;
  }, []);

  const handleDismiss = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  if (toasts.length === 0) return null;

  return (
    <div
      style={{
        position: 'fixed',
        top: '20px',
        right: '20px',
        zIndex: 99999,
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        maxWidth: '420px',
        pointerEvents: 'none',
      }}
    >
      {toasts.map((toast) => {
        const isSuccess = toast.type === 'success';
        const isError = toast.type === 'error';
        const isWarn = toast.type === 'warn';

        const borderColor = isSuccess
          ? 'var(--color-acid-lime)'
          : isError
          ? 'var(--color-coral-red)'
          : isWarn
          ? '#f59e0b'
          : 'var(--color-lavender)';

        const iconColor = borderColor;

        return (
          <div
            key={toast.id}
            style={{
              pointerEvents: 'auto',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '10px',
              padding: '10px 14px',
              background: 'rgba(20, 20, 24, 0.95)',
              backdropFilter: 'blur(12px)',
              border: `1px solid ${borderColor}`,
              boxShadow: `0 8px 24px rgba(0, 0, 0, 0.5), 0 0 12px ${borderColor}33`,
              borderRadius: 'var(--radius-inputs)',
              color: 'var(--color-paper)',
              fontSize: '12.5px',
              lineHeight: '1.45',
              animation: 'slideInRight 0.22s cubic-bezier(0.16, 1, 0.3, 1)',
              transition: 'all 0.2s ease',
            }}
          >
            <div style={{ marginTop: '2px', flexShrink: 0, color: iconColor }}>
              {isSuccess && <CheckCircle2 size={16} />}
              {isError && <AlertCircle size={16} />}
              {isWarn && <AlertTriangle size={16} />}
              {!isSuccess && !isError && !isWarn && <Info size={16} />}
            </div>

            <div style={{ flex: 1, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              {toast.message}
            </div>

            <button
              type="button"
              onClick={() => handleDismiss(toast.id)}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--color-fog)',
                cursor: 'pointer',
                padding: '2px',
                marginTop: '1px',
                lineHeight: 1,
              }}
            >
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
};
