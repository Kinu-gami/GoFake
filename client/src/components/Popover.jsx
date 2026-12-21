import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';

/** A panel below its button on wide screens, and a sheet from the bottom edge on phones. */
export function Popover({ label, onClose, children, className = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    const onPress = (e) => {
      // Buttons that toggle this panel close it themselves.
      if (!ref.current?.contains(e.target) && !e.target.closest?.('[data-popover-toggle]')) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPress);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPress);
    };
  }, [onClose]);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={label}
      className={`z-40 animate-rise overflow-hidden border border-line bg-surface shadow-float max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:rounded-t-3xl max-sm:pb-[env(safe-area-inset-bottom)] sm:absolute sm:top-full sm:left-0 sm:mt-2 sm:rounded-card ${className}`}
    >
      <div className="flex items-center justify-between px-4 pt-3 sm:hidden">
        <span className="font-semibold">{label}</span>
        <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 grid size-10 place-items-center rounded-full text-muted">
          <X className="size-5" aria-hidden />
        </button>
      </div>
      {children}
    </div>
  );
}
