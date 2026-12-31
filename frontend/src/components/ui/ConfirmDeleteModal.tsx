import { useEffect, useState } from 'react';
import { Button } from './Button';
import { FormField } from './FormField';
import { ModalDialog } from './ModalDialog';

interface ConfirmDeleteModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  requireConfirmationText?: string;
  isLoading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDeleteModal({
  open,
  title,
  description,
  confirmLabel = 'Excluir',
  requireConfirmationText,
  isLoading = false,
  onConfirm,
  onCancel,
}: ConfirmDeleteModalProps) {
  const [typedText, setTypedText] = useState('');

  useEffect(() => {
    if (!open) {
      setTypedText('');
    }
  }, [open]);

  const isConfirmationValid =
    !requireConfirmationText ||
    typedText.trim().toUpperCase() === requireConfirmationText.trim().toUpperCase();

  return (
    <ModalDialog
      open={open}
      onClose={onCancel}
      title={title}
      description={description}
      disableEscape={isLoading}
      closeOnBackdropClick={!isLoading}
    >
      {requireConfirmationText && (
        <FormField
          label={
            <>
              Digite <strong>{requireConfirmationText}</strong> para confirmar:
            </>
          }
          className="space-y-1.5"
        >
          <input
            type="text"
            value={typedText}
            onChange={(e) => setTypedText(e.target.value)}
            placeholder={requireConfirmationText}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </FormField>
      )}
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="secondary" onClick={onCancel} disabled={isLoading}>
          Cancelar
        </Button>
        <Button
          variant="danger"
          onClick={onConfirm}
          disabled={isLoading || !isConfirmationValid}
        >
          {isLoading ? 'Processando...' : confirmLabel}
        </Button>
      </div>
    </ModalDialog>
  );
}
