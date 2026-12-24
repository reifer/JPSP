import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, GitMerge, Search, X } from 'lucide-react';
import { aprovarPendente, listPendentes, listPessoas, PessoaItem } from './pessoasApi';

interface AprovarPendenteModalProps {
  open: boolean;
  pessoa: PessoaItem | null;
  onClose: () => void;
  onApproved?: () => void;
}

export function AprovarPendenteModal({
  open,
  pessoa,
  onClose,
  onApproved,
}: AprovarPendenteModalProps) {
  const qc = useQueryClient();
  const [acao, setAcao] = useState<'APROVAR_NOVO' | 'MESCLAR'>('APROVAR_NOVO');
  const [statusFinal, setStatusFinal] = useState<'ATIVO' | 'VISITANTE'>('ATIVO');
  const [targetPessoaId, setTargetPessoaId] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open && pessoa) {
      setAcao('APROVAR_NOVO');
      setStatusFinal('ATIVO');
      setTargetPessoaId('');
      setSearchTerm('');
      setError(null);
    }
  }, [open, pessoa?.id]);

  const pendentesQuery = useQuery({
    queryKey: ['pessoas', 'pendentes', 'dedup'],
    queryFn: listPendentes,
    enabled: open && Boolean(pessoa) && !pessoa?.possiveis_duplicatas,
  });

  const searchQuery = useQuery({
    queryKey: ['pessoas', 'merge-candidates', pessoa?.igreja_id, searchTerm],
    queryFn: () =>
      listPessoas({
        status: 'ATIVO',
        igrejaId: pessoa?.igreja_id,
        q: searchTerm.trim() || undefined,
        perPage: 25,
      }),
    enabled: open && Boolean(pessoa) && acao === 'MESCLAR',
  });

  const autoDuplicates = useMemo(() => {
    if (!pessoa) return [];
    if (pessoa.possiveis_duplicatas) return pessoa.possiveis_duplicatas;
    const match = (pendentesQuery.data?.data ?? []).find((item) => item.id === pessoa.id);
    return match?.possiveis_duplicatas ?? [];
  }, [pessoa, pendentesQuery.data]);

  const candidates = useMemo(() => {
    if (!pessoa) return [];
    const byId = new Map<
      string,
      { id: string; nome_completo: string; email: string | null; telefone: string | null; status: string; auto?: boolean }
    >();
    for (const dup of autoDuplicates) {
      if (dup.id !== pessoa.id) {
        byId.set(dup.id, { ...dup, auto: true });
      }
    }
    for (const p of searchQuery.data?.data ?? []) {
      if (p.id !== pessoa.id && !byId.has(p.id)) {
        byId.set(p.id, {
          id: p.id,
          nome_completo: p.nome_completo,
          email: p.email,
          telefone: p.telefone,
          status: p.status,
          auto: false,
        });
      }
    }
    return Array.from(byId.values());
  }, [pessoa, autoDuplicates, searchQuery.data]);

  const mut = useMutation({
    mutationFn: () => {
      if (!pessoa) throw new Error('Cadastro pendente inválido.');
      if (acao === 'MESCLAR') {
        if (!targetPessoaId) {
          throw new Error('Selecione o cadastro existente para mesclar.');
        }
        return aprovarPendente(pessoa.id, { acao: 'MESCLAR', targetPessoaId });
      }
      return aprovarPendente(pessoa.id, { acao: 'APROVAR_NOVO', status_final: statusFinal });
    },
    onSuccess: () => {
      setError(null);
      void qc.invalidateQueries({ queryKey: ['pessoas'] });
      onApproved?.();
      onClose();
    },
    onError: (err: Error) => {
      setError(err.message || 'Erro ao processar aprovação.');
    },
  });

  if (!open || !pessoa) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="aprovar-pendente-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 id="aprovar-pendente-title" className="text-base font-semibold text-slate-900">
              Revisar Autocadastro Pendente
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Escolha aprovar como novo cadastro ou mesclar com uma pessoa já cadastrada.
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar revisão"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
          <p className="text-sm font-semibold text-slate-900">{pessoa.nome_completo}</p>
          <p className="text-slate-600">
            E-mail: {pessoa.email ?? '—'} • Telefone: {pessoa.telefone ?? '—'}
          </p>
          {pessoa.cpf && <p className="text-slate-600">CPF: {pessoa.cpf}</p>}
        </div>

        {error && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
            {error}
          </div>
        )}

        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Ação de Revisão
          </legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label
              className={`min-h-[44px] flex items-center gap-2 rounded-xl border px-3 py-2 text-sm cursor-pointer ${
                acao === 'APROVAR_NOVO'
                  ? 'border-primary bg-primary/10 text-primary font-medium'
                  : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              <input
                type="radio"
                name="acao-revisao"
                value="APROVAR_NOVO"
                checked={acao === 'APROVAR_NOVO'}
                onChange={() => setAcao('APROVAR_NOVO')}
              />
              <Check className="h-4 w-4 shrink-0" />
              <span>Aprovar como Novo</span>
            </label>
            <label
              className={`min-h-[44px] flex items-center gap-2 rounded-xl border px-3 py-2 text-sm cursor-pointer ${
                acao === 'MESCLAR'
                  ? 'border-primary bg-primary/10 text-primary font-medium'
                  : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              <input
                type="radio"
                name="acao-revisao"
                value="MESCLAR"
                checked={acao === 'MESCLAR'}
                onChange={() => setAcao('MESCLAR')}
              />
              <GitMerge className="h-4 w-4 shrink-0" />
              <span>Mesclar Existente</span>
            </label>
          </div>
        </fieldset>

        {acao === 'APROVAR_NOVO' ? (
          <div className="space-y-1.5">
            <label htmlFor="aprovar-status-final" className="block text-xs font-medium text-slate-700">
              Status final após aprovação
            </label>
            <select
              id="aprovar-status-final"
              value={statusFinal}
              onChange={(e) => setStatusFinal(e.target.value as 'ATIVO' | 'VISITANTE')}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="ATIVO">Ativo (Membro)</option>
              <option value="VISITANTE">Visitante</option>
            </select>
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <label htmlFor="mesclar-busca" className="block text-xs font-medium text-slate-700 mb-1">
                Buscar cadastro destino na igreja
              </label>
              <div className="relative">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="mesclar-busca"
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filtrar por nome, e-mail ou telefone..."
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 pl-9 pr-3 text-sm"
                />
              </div>
            </div>

            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {candidates.length === 0 ? (
                <p className="text-xs text-slate-500 py-3 text-center border border-dashed border-slate-200 rounded-xl">
                  Nenhum candidato encontrado. Digite acima para buscar.
                </p>
              ) : (
                candidates.map((cand) => (
                  <label
                    key={cand.id}
                    className={`min-h-[44px] flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs cursor-pointer ${
                      targetPessoaId === cand.id
                        ? 'border-primary bg-primary/10 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="radio"
                        name="target-pessoa-mesclar"
                        value={cand.id}
                        checked={targetPessoaId === cand.id}
                        onChange={() => setTargetPessoaId(cand.id)}
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">{cand.nome_completo}</p>
                        <p className="text-slate-500 truncate">
                          {cand.email ?? 'Sem e-mail'} • {cand.telefone ?? 'Sem telefone'}
                        </p>
                      </div>
                    </div>
                    {cand.auto && (
                      <span className="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-semibold shrink-0">
                        Possível duplicata
                      </span>
                    )}
                  </label>
                ))
              )}
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={mut.isPending}
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm font-medium text-slate-700"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={mut.isPending || (acao === 'MESCLAR' && !targetPessoaId)}
            onClick={() => mut.mutate()}
            className="min-h-[44px] px-4 rounded-xl bg-emerald-600 text-white text-sm font-medium disabled:opacity-50"
          >
            {mut.isPending
              ? 'Processando...'
              : acao === 'MESCLAR'
              ? 'Confirmar Mesclagem'
              : 'Confirmar Aprovação'}
          </button>
        </div>
      </div>
    </div>
  );
}
