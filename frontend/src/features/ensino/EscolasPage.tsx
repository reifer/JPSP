import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Globe, Plus } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { createEscola, listEscolas } from './ensinoApi';

export function EscolasPage() {
  const { contextoAtivo } = useAuth();
  const qc = useQueryClient();
  const [nome, setNome] = useState('');
  const { data } = useQuery({ queryKey: ['ensino', 'escolas'], queryFn: listEscolas });

  const mut = useMutation({
    mutationFn: () =>
      createEscola({
        escopo: contextoAtivo?.modo === 'PRESBITERIO' ? 'PRESBITERIO' : 'LOCAL',
        nome,
      }),
    onSuccess: () => {
      setNome('');
      void qc.invalidateQueries({ queryKey: ['ensino', 'escolas'] });
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <input
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          placeholder="Nome da nova escola..."
          className="flex-1 min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
        />
        <button
          type="button"
          disabled={nome.length < 2}
          onClick={() => mut.mutate()}
          className="min-h-[44px] inline-flex items-center gap-1 rounded-xl bg-primary px-4 text-sm font-medium text-white"
        >
          <Plus className="h-4 w-4" /> Criar Escola
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(data?.data ?? []).map((esc) => (
          <div key={esc.id} className="rounded-2xl bg-white p-4 border border-slate-200 flex items-center justify-between">
            <div>
              <p className="font-semibold text-slate-900">{esc.nome}</p>
              <p className="text-xs text-slate-500">{esc.total_turmas} turmas</p>
            </div>
            {esc.escopo === 'PRESBITERIO' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 text-indigo-700 px-2.5 py-0.5 text-xs font-medium">
                <Globe className="h-3 w-3" /> Presbitério
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
