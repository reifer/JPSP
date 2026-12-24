import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../../lib/api-client';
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

  if (!open) return null;

  const igrejasDisponiveis = (igrejasData?.data ?? []).filter((ig) => ig.id !== igrejaAtualId);
  const motivoValido = motivo.trim().length >= 5;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="transferir-igreja-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div>
          <h3 id="transferir-igreja-title" className="text-base font-semibold text-slate-900">
            Transferir de Igreja
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Selecione a igreja de destino para <strong>{pessoaNome}</strong>. Os vínculos locais e papéis na igreja atual serão encerrados.
          </p>
        </div>

        {error && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label
              htmlFor="transfer-igreja-destino"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Igreja de Destino *
            </label>
            <select
              id="transfer-igreja-destino"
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
                  {ig.nome_igreja || ig.nome_juventude}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="transfer-igreja-motivo"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Motivo da Transferência *
            </label>
            <textarea
              id="transfer-igreja-motivo"
              rows={3}
              required
              minLength={5}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Descreva o motivo (mínimo 5 caracteres)..."
              className="w-full rounded-xl border border-slate-300 p-3 text-sm"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={transferMut.isPending}
            className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm font-medium text-slate-700"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!igrejaDestinoId || !motivoValido || transferMut.isPending}
            onClick={() => transferMut.mutate()}
            className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium disabled:opacity-50"
          >
            {transferMut.isPending ? 'Transferindo...' : 'Confirmar Transferência'}
          </button>
        </div>
      </div>
    </div>
  );
}
