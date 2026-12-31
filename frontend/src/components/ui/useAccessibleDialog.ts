import { RefObject, useEffect, useId, useRef } from 'react';

const openDialogStack: string[] = [];
let scrollLockCount = 0;
let previousBodyOverflow = '';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"]):not([disabled])',
].join(', ');

function isVisibleAndFocusable(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') {
    return false;
  }
  if (el.closest('[hidden], [aria-hidden="true"]')) {
    return false;
  }
  return true;
}

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    isVisibleAndFocusable
  );
}

interface UseAccessibleDialogOptions {
  open: boolean;
  onClose: () => void;
  dialogRef: RefObject<HTMLElement | null>;
  initialFocusRef?: RefObject<HTMLElement | null>;
  disableEscape?: boolean;
}

/**
 * Gerencia focus trap, pilha de diálogos aninhados, tecla Escape,
 * bloqueio de scroll no body e devolução de foco ao elemento gatilho.
 */
export function useAccessibleDialog({
  open,
  onClose,
  dialogRef,
  initialFocusRef,
  disableEscape = false,
}: UseAccessibleDialogOptions) {
  const dialogStackId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const disableEscapeRef = useRef(disableEscape);
  disableEscapeRef.current = disableEscape;

  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    openDialogStack.push(dialogStackId);

    if (scrollLockCount === 0) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    scrollLockCount += 1;

    const focusInitial = () => {
      const container = dialogRef.current;
      if (!container) return;

      if (initialFocusRef?.current && container.contains(initialFocusRef.current)) {
        initialFocusRef.current.focus();
        return;
      }

      const autoFocusTarget = container.querySelector<HTMLElement>(
        '[data-autofocus="true"]:not([disabled])'
      );
      if (autoFocusTarget && isVisibleAndFocusable(autoFocusTarget)) {
        autoFocusTarget.focus();
        return;
      }

      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0]!.focus();
      } else {
        container.focus();
      }
    };

    const rafId =
      typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
        ? window.requestAnimationFrame(focusInitial)
        : window.setTimeout(focusInitial, 0);

    // Foco síncrono imediato quando o nó já está montado para responder a interações rápidas
    focusInitial();

    const handleKeyDown = (event: KeyboardEvent) => {
      const topId = openDialogStack[openDialogStack.length - 1];
      if (topId !== dialogStackId) return;

      if (event.key === 'Escape') {
        if (!disableEscapeRef.current) {
          event.preventDefault();
          event.stopPropagation();
          onCloseRef.current();
        }
        return;
      }

      if (event.key !== 'Tab') return;

      const container = dialogRef.current;
      if (!container) return;

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }

      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement as HTMLElement | null;

      if (event.shiftKey) {
        if (!active || active === first || !container.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !container.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      if (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId);
      } else {
        window.clearTimeout(rafId);
      }
      document.removeEventListener('keydown', handleKeyDown);

      const idx = openDialogStack.lastIndexOf(dialogStackId);
      if (idx !== -1) {
        openDialogStack.splice(idx, 1);
      }

      scrollLockCount = Math.max(0, scrollLockCount - 1);
      if (scrollLockCount === 0) {
        document.body.style.overflow = previousBodyOverflow;
      }

      const prevEl = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prevEl && prevEl.isConnected) {
        prevEl.focus();
      }
    };
  }, [open, dialogStackId, dialogRef, initialFocusRef]);
}
