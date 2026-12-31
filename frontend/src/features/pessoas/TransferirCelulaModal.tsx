import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { FormField } from '../../components/ui/FormField';
import { ModalDialog } from '../../components/ui/ModalDialog';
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

  const celulasDisponiveis = (celulasData?.data ?? []).filter((c) => c.id !== celulaAtualId);

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Transferir de Grupo"
      description={
        <>
          Selecione o novo grupo dentro da mesma igreja para <strong>{pessoaNome}</strong>.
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
        <FormField id="transfer-celula-destino" label="Grupo de Destino *">
          <select
            value={celulaDestinoId}
            onChange={(e) => setCelulaDestinoId(e.target.value)}
            disabled={isLoading}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm bg-white"
          >
            <option value="">
              {isLoading ? 'Carregando grupos...' : 'Selecione o grupo destino...'}
            </option>
            {celulasDisponiveis.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </select>
        </FormField>

        <FormField id="transfer-celula-funcao" label="Função no Grupo">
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
        </FormField>

        <FormField id="transfer-celula-motivo" label="Motivo (opcional)">
          <textarea
            rows={2}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Ex.: Mudança de bairro ou remanejamento..."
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
          disabled={!celulaDestinoId || transferMut.isPending}
          onClick={() => transferMut.mutate()}
        >
          {transferMut.isPending ? 'Transferindo...' : 'Confirmar Transferência'}
        </Button>
      </div>
    </ModalDialog>
  );
}
