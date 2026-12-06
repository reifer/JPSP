import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import { createCelulaCategoria, listCelulaCategorias } from './celulasApi';

export function CelulaCategoriasPage() {
  const qc = useQueryClient();
  const [nome, setNome] = useState('');
  const { data } = useQuery({ queryKey: ['celulas', 'categorias'], queryFn: listCelulaCategorias });

  const mut = useMutation({
    mutationFn: () => createCelulaCategoria({ nome }),
    onSuccess: () => {
      setNome('');
      void qc.invalidateQueries({ queryKey: ['celulas', 'categorias'] });
    },
  });

  return (
    <div className="rounded-2xl bg-white p-5 border border-slate-200 space-y-4">
      <div className="flex gap-2">
        <input
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          placeholder="Nova categoria customizada"
          className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
        />
        <button
          type="button"
          onClick={() => mut.mutate()}
          className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium"
        >
          Criar
        </button>
      </div>

      <ul className="divide-y divide-slate-100 text-sm">
        {(data?.data ?? []).map((c) => (
          <li key={c.id} className="py-3 flex items-center justify-between">
            <div>
              <span className="font-medium text-slate-900">{c.nome}</span>
              <span className="ml-2 text-xs text-slate-500">({c.total_celulas} células)</span>
            </div>
            {c.is_sistema && (
              <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                <Lock className="h-3.5 w-3.5" /> Nativa
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
