import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { listCelulas } from '../grupos/celulasApi';
import { transferirCelula } from './pessoasApi';

interface TransferirCelulaModalProps {
  open: boolean;
  pessoaId: string;
  pessoaNome: string;
  igrejaId: string;
  celulaAtualId?: string;
  onClose: () => void;
  onSuccess?: () => void;
}

export function TransferirCelulaModal({
  open,
  pessoaId,
  pessoaNome,
  igrejaId,
  celulaAtualId,
  onClose,
  onSuccess,
}: TransferirCelulaModalProps) {
  const qc = useQueryClient();
  const [celulaDestinoId, setCelulaDestinoId] = useState('');
  const [funcao, setFuncao] = useState<'MEMBRO' | 'LIDER' | 'CO_LIDER' | 'ANFITRIAO' | 'VISITANTE'>('MEMBRO');
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);

  const { data: celulasData, isLoading } = useQuery({
    queryKey: ['celulas', 'transfer', igrejaId],
    queryFn: () => listCelulas({ igrejaId, per_page: '100' }),
    enabled: open && Boolean(igrejaId),
  });

  const transferMut = useMutation({
    mutationFn: () =>
      transferirCelula(pessoaId, {
        celula_destino_id: celulaDestinoId,
        funcao,
        motivo: motivo.trim() || undefined,
      }),
    onSuccess: () => {
      setCelulaDestinoId('');
      setMotivo('');
      setError(null);
      void qc.invalidateQueries({ queryKey: ['celulas'] });
      void qc.invalidateQueries({ queryKey: ['pessoas'] });
      onSuccess?.();
      onClose();
    },
    onError: (err: Error) => setError(err.message),
  });

  if (!open) return null;

  const celulasDisponiveis = (celulasData?.data ?? []).filter((c) => c.id !== celulaAtualId);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div>
          <h3 className="text-base font-semibold text-slate-900">Transferir de Célula</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Selecione a nova célula dentro da mesma igreja para <strong>{pessoaNome}</strong>.
          </p>
        </div>

        {error && (
          <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Célula de Destino *</label>
            <select
              value={celulaDestinoId}
              onChange={(e) => setCelulaDestinoId(e.target.value)}
              disabled={isLoading}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm bg-white"
            >
              <option value="">
                {isLoading ? 'Carregando células...' : 'Selecione a célula destino...'}
              </option>
              {celulasDisponiveis.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Função na Célula</label>
            <select
              value={funcao}
              onChange={(e) => setFuncao(e.target.value as typeof funcao)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm bg-white"
            >
              <option value="MEMBRO">Membro</option>
              <option value="LIDER">Líder</option>
              <option value="CO_LIDER">Co-líder</option>
              <option value="ANFITRIAO">Anfitrião</option>
              <option value="VISITANTE">Visitante</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Motivo (opcional)</label>
            <textarea
              rows={2}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ex.: Mudança de bairro ou remanejamento..."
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
            disabled={!celulaDestinoId || transferMut.isPending}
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
