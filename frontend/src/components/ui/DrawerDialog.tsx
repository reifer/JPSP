import { ReactNode, RefObject, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { useAccessibleDialog } from './useAccessibleDialog';

export type DrawerPlacement = 'right' | 'bottom' | 'bottom-or-center' | 'responsive-popover';

export interface DrawerDialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  placement?: DrawerPlacement;
  bottomOffsetClass?: string;
  containerClassName?: string;
  panelClassName?: string;
  headerClassName?: string;
  headerActions?: ReactNode;
  showCloseButton?: boolean;
  closeLabel?: string;
  closeOnBackdropClick?: boolean;
  disableEscape?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * Gaveta / painel lateral / bottom-sheet acessível WCAG 2.1 A/AA com
 * role="dialog", aria-modal, aria-labelledby, focus trap, Escape e bloqueio de scroll.
 */
export function DrawerDialog({
  open,
  onClose,
  title,
  children,
  placement = 'right',
  bottomOffsetClass = 'bottom-0 pb-[calc(1rem+env(safe-area-inset-bottom))]',
  containerClassName = '',
  panelClassName = '',
  headerClassName = '',
  headerActions,
  showCloseButton = true,
  closeLabel = 'Fechar',
  closeOnBackdropClick = true,
  disableEscape = false,
  initialFocusRef,
}: DrawerDialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useAccessibleDialog({
    open,
    onClose,
    dialogRef,
    initialFocusRef,
    disableEscape,
  });

  if (!open) return null;

  if (placement === 'responsive-popover') {
    return (
      <>
        <div
          aria-hidden="true"
          className={`fixed inset-0 z-40 bg-slate-900/30 md:bg-transparent ${containerClassName}`}
          onMouseDown={() => {
            if (closeOnBackdropClick && !disableEscape) onClose();
          }}
        />
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          className={`fixed bottom-0 left-0 right-0 z-50 md:absolute md:bottom-auto md:left-auto md:right-0 md:top-12 md:w-96 rounded-t-2xl md:rounded-2xl bg-white border border-slate-200 shadow-xl flex flex-col max-h-[80vh] pb-[env(safe-area-inset-bottom)] md:pb-0 overscroll-contain focus:outline-none ${panelClassName}`}
        >
          <div
            className={`flex items-center justify-between px-4 py-3 border-b border-slate-100 ${headerClassName}`}
          >
            <h2 id={titleId} className="text-sm font-semibold text-slate-900">
              {title}
            </h2>
            <div className="flex items-center gap-1">
              {headerActions}
              {showCloseButton && (
                <button
                  type="button"
                  onClick={onClose}
                  disabled={disableEscape}
                  aria-label={closeLabel}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          {children}
        </div>
      </>
    );
  }

  const backdropLayout =
    placement === 'right'
      ? 'flex justify-end'
      : placement === 'bottom-or-center'
      ? 'flex items-end md:items-center justify-center'
      : 'md:hidden';

  const defaultPanelClasses =
    placement === 'right'
      ? 'w-full max-w-sm bg-white h-full p-5 overflow-y-auto overscroll-contain space-y-4 shadow-xl'
      : placement === 'bottom-or-center'
      ? 'w-full max-w-2xl rounded-t-2xl md:rounded-2xl bg-white max-h-[90vh] flex flex-col shadow-xl overscroll-contain'
      : `absolute ${bottomOffsetClass} left-0 right-0 rounded-t-2xl bg-white p-4 shadow-xl border-t border-slate-200 space-y-3 overscroll-contain`;

  const defaultHeaderClasses =
    placement === 'bottom-or-center'
      ? 'flex items-center justify-between px-4 py-3 border-b border-slate-200'
      : 'flex items-center justify-between pb-3 border-b border-slate-100';

  return (
    <div
      className={`fixed inset-0 z-50 bg-slate-900/40 overscroll-contain ${backdropLayout} ${containerClassName}`}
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
        tabIndex={-1}
        className={`${defaultPanelClasses} focus:outline-none ${panelClassName}`}
      >
        <div className={`${defaultHeaderClasses} ${headerClassName}`}>
          <h2 id={titleId} className="text-base font-semibold text-slate-900">
            {title}
          </h2>
          <div className="flex items-center gap-1">
            {headerActions}
            {showCloseButton && (
              <button
                type="button"
                onClick={onClose}
                disabled={disableEscape}
                aria-label={closeLabel}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}
