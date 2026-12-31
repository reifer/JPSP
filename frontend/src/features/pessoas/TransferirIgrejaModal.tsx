import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { FormField } from '../../components/ui/FormField';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { apiFetch } from '../../lib/api-client';
import { formatIgrejaSelectLabel } from '../../lib/enum-labels';
import { IgrejaResumo } from '../../types/auth';
import { transferirPessoa } from './pessoasApi';

interface TransferirIgrejaModalProps {
  open: boolean;
  pessoaId: string;
  pessoaNome: string;
  igrejaAtualId: string;
  onClose: () => void;
  onTransferred?: () => void;
}

export function TransferirIgrejaModal({
  open,
  pessoaId,
  pessoaNome,
  igrejaAtualId,
  onClose,
  onTransferred,
}: TransferirIgrejaModalProps) {
  const qc = useQueryClient();
  const [igrejaDestinoId, setIgrejaDestinoId] = useState('');
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setIgrejaDestinoId('');
      setMotivo('');
      setError(null);
    }
  }, [open, pessoaId]);

  const { data: igrejasData, isLoading } = useQuery({
    queryKey: ['core', 'igrejas', 'transfer'],
    queryFn: () => apiFetch<{ data: IgrejaResumo[] }>('/igrejas?ativo=true'),
    enabled: open,
  });

  const transferMut = useMutation({
    mutationFn: () =>
      transferirPessoa(pessoaId, {
        igreja_destino_id: igrejaDestinoId,
        motivo: motivo.trim(),
      }),
    onSuccess: () => {
      setError(null);
      void qc.invalidateQueries({ queryKey: ['pessoas'] });
      void qc.invalidateQueries({ queryKey: ['celulas'] });
      onTransferred?.();
      onClose();
    },
    onError: (err: Error) => {
      setError(err.message || 'Não foi possível transferir a pessoa de igreja.');
    },
  });

  const igrejasDisponiveis = (igrejasData?.data ?? []).filter((ig) => ig.id !== igrejaAtualId);
  const motivoValido = motivo.trim().length >= 5;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Transferir de Igreja"
      description={
        <>
          Selecione a igreja de destino para <strong>{pessoaNome}</strong>. Os vínculos locais e papéis na igreja atual serão encerrados.
        </>
      }
      disableEscape={transferMut.isPending}
      closeOnBackdropClick={!transferMut.isPending}
    >
      {error && (
        <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="space-y-3">
        <FormField id="transfer-igreja-destino" label="Igreja de Destino *">
          <select
            value={igrejaDestinoId}
            onChange={(e) => setIgrejaDestinoId(e.target.value)}
            disabled={isLoading}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm bg-white"
          >
            <option value="">
              {isLoading ? 'Carregando igrejas...' : 'Selecione a igreja destino...'}
            </option>
            {igrejasDisponiveis.map((ig) => (
              <option key={ig.id} value={ig.id}>
                {formatIgrejaSelectLabel(ig)}
              </option>
            ))}
          </select>
        </FormField>

        <FormField id="transfer-igreja-motivo" label="Motivo da Transferência *">
          <textarea
            rows={3}
            required
            minLength={5}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Descreva o motivo (mínimo 5 caracteres)..."
            className="w-full rounded-xl border border-slate-300 p-3 text-sm"
          />
        </FormField>
      </div>

      <div className="flex justify-end gap-2 pt-2">
        <Button variant="secondary" onClick={onClose} disabled={transferMut.isPending}>
          Cancelar
        </Button>
        <Button
          variant="primary"
          disabled={!igrejaDestinoId || !motivoValido || transferMut.isPending}
          onClick={() => transferMut.mutate()}
        >
          {transferMut.isPending ? 'Transferindo...' : 'Confirmar Transferência'}
        </Button>
      </div>
    </ModalDialog>
  );
}
