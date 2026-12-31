import { ReactNode, RefObject, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { useAccessibleDialog } from './useAccessibleDialog';

export interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  headerIcon?: ReactNode;
  headerActions?: ReactNode;
  showCloseButton?: boolean;
  closeLabel?: string;
  maxWidthClass?: string;
  panelClassName?: string;
  backdropClassName?: string;
  closeOnBackdropClick?: boolean;
  disableEscape?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * Diálogo modal acessível WCAG 2.1 A/AA com role="dialog", aria-modal,
 * aria-labelledby, focus trap, Escape, trava de scroll e devolução de foco.
 */
export function ModalDialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  headerIcon,
  headerActions,
  showCloseButton = false,
  closeLabel = 'Fechar',
  maxWidthClass = 'max-w-md',
  panelClassName = '',
  backdropClassName = '',
  closeOnBackdropClick = true,
  disableEscape = false,
  initialFocusRef,
}: ModalDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useAccessibleDialog({
    open,
    onClose,
    dialogRef,
    initialFocusRef,
    disableEscape,
  });

  if (!open) return null;

  return (
    <div
      className={`fixed inset-0 z-50 bg-slate-900/50 overscroll-contain flex items-center justify-center p-4 ${backdropClassName}`}
      onMouseDown={(e) => {
        if (closeOnBackdropClick && !disableEscape && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={`w-full ${maxWidthClass} max-h-[90vh] overflow-y-auto overscroll-contain rounded-2xl bg-white p-5 shadow-xl border border-slate-200 space-y-4 focus:outline-none ${panelClassName}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              {headerIcon && <span aria-hidden="true">{headerIcon}</span>}
              <h2 id={titleId} className="text-base font-semibold text-slate-900">
                {title}
              </h2>
            </div>
            {description && (
              <p id={descriptionId} className="text-xs text-slate-500 mt-0.5">
                {description}
              </p>
            )}
          </div>
          {(headerActions || showCloseButton) && (
            <div className="flex items-center gap-1 shrink-0">
              {headerActions}
              {showCloseButton && (
                <button
                  type="button"
                  onClick={onClose}
                  disabled={disableEscape}
                  aria-label={closeLabel}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>

        {children}

        {footer && <div className="pt-1">{footer}</div>}
      </div>
    </div>
  );
}
