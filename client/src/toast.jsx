import { CircleAlert, CircleCheck, Bell, X } from './icons.js';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);

const ICONS = { success: CircleCheck, error: CircleAlert, notification: Bell };
let nextId = 1;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const ref = useRef(null);
  const dismiss = useCallback((id) => setToasts((all) => all.filter((t) => t.id !== id)), []);

  /** toast('Saved'), toast(err.message, 'error'), toast(text, 'notification', { onClick }) */
  const toast = useCallback((message, kind = 'success', { onClick } = {}) => {
    const id = nextId++;
    setToasts((all) => [...all.slice(-3), { id, message, kind, onClick }]);
    setTimeout(() => dismiss(id), kind === 'success' ? 3500 : 7000);
  }, [dismiss]);

  // Showing the popover again puts toasts above any dialog that is open.
  useEffect(() => {
    const el = ref.current;
    if (el.matches(':popover-open')) el.hidePopover();
    if (toasts.length) el.showPopover();
  }, [toasts]);

  return (
    <ToastContext value={toast}>
      {children}
      <div ref={ref} popover="manual" className="toasts" role="status" aria-live="polite">
        {toasts.map(({ id, message, kind, onClick }) => {
          const Icon = ICONS[kind];
          return (
            <div key={id} className={`toast ${kind}`}>
              <Icon size={17} aria-hidden />
              {onClick
                ? <button className="toast-text" onClick={() => { onClick(); dismiss(id); }}>{message}</button>
                : <span className="toast-text">{message}</span>}
              <button className="icon-btn" aria-label="Dismiss" onClick={() => dismiss(id)}><X size={15} /></button>
            </div>
          );
        })}
      </div>
    </ToastContext>
  );
}
