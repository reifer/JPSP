import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import { createCargo, createCategoria, listCargos, listCategorias } from './pessoasApi';

export function PessoaTaxonomiasPage() {
  const qc = useQueryClient();
  const [nomeCat, setNomeCat] = useState('');
  const [nomeCargo, setNomeCargo] = useState('');

  const { data: cats } = useQuery({ queryKey: ['pessoas', 'categorias'], queryFn: listCategorias });
  const { data: cargos } = useQuery({ queryKey: ['pessoas', 'cargos'], queryFn: listCargos });

  const catMut = useMutation({
    mutationFn: () => createCategoria({ escopo: 'LOCAL', nome: nomeCat }),
    onSuccess: () => {
      setNomeCat('');
      void qc.invalidateQueries({ queryKey: ['pessoas', 'categorias'] });
    },
  });

  const cargoMut = useMutation({
    mutationFn: () => createCargo({ escopo: 'LOCAL', nome: nomeCargo }),
    onSuccess: () => {
      setNomeCargo('');
      void qc.invalidateQueries({ queryKey: ['pessoas', 'cargos'] });
    },
  });

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <section className="rounded-2xl bg-white p-5 border border-slate-200 space-y-3">
        <h3 className="font-semibold text-slate-900">Categorias</h3>
        <div className="flex gap-2">
          <input
            value={nomeCat}
            onChange={(e) => setNomeCat(e.target.value)}
            placeholder="Nova categoria local"
            className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
          <button
            type="button"
            onClick={() => catMut.mutate()}
            className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium"
          >
            Criar
          </button>
        </div>
        <ul className="divide-y divide-slate-100 text-sm">
          {(cats?.data ?? []).map((c) => (
            <li key={c.id} className="py-2 flex items-center justify-between">
              <span>{c.nome}</span>
              {c.escopo === 'PRESBITERIO' && (
                <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                  <Lock className="h-3.5 w-3.5" /> Presbitério
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl bg-white p-5 border border-slate-200 space-y-3">
        <h3 className="font-semibold text-slate-900">Cargos Ministeriais</h3>
        <div className="flex gap-2">
          <input
            value={nomeCargo}
            onChange={(e) => setNomeCargo(e.target.value)}
            placeholder="Novo cargo local"
            className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
          <button
            type="button"
            onClick={() => cargoMut.mutate()}
            className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium"
          >
            Criar
          </button>
        </div>
        <ul className="divide-y divide-slate-100 text-sm">
          {(cargos?.data ?? []).map((c) => (
            <li key={c.id} className="py-2 flex items-center justify-between">
              <span>{c.nome}</span>
              {c.escopo === 'PRESBITERIO' && (
                <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                  <Lock className="h-3.5 w-3.5" /> Presbitério
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
