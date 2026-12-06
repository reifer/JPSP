import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Globe, Plus } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { createEstudo, EstudoItem, listEstudos } from './ensinoApi';

export function EstudosPage() {
  const { contextoAtivo } = useAuth();
  const qc = useQueryClient();
  const [titulo, setTitulo] = useState('');
  const [selected, setSelected] = useState<EstudoItem | null>(null);

  const { data } = useQuery({
    queryKey: ['ensino', 'estudos'],
    queryFn: () => listEstudos(),
  });

  const mut = useMutation({
    mutationFn: () =>
      createEstudo({
        escopo: contextoAtivo?.modo === 'PRESBITERIO' ? 'PRESBITERIO' : 'LOCAL',
        titulo,
        conteudo_html: `<p>Material de estudo: ${titulo}</p>`,
      }),
    onSuccess: () => {
      setTitulo('');
      void qc.invalidateQueries({ queryKey: ['ensino', 'estudos'] });
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <input
          value={titulo}
          onChange={(e) => setTitulo(e.target.value)}
          placeholder="Título do novo estudo..."
          className="flex-1 min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
        />
        <button
          type="button"
          disabled={titulo.length < 3}
          onClick={() => mut.mutate()}
          className="min-h-[44px] inline-flex items-center gap-1 rounded-xl bg-primary px-4 text-sm font-medium text-white"
        >
          <Plus className="h-4 w-4" /> Publicar
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(data?.data ?? []).map((e) => (
          <button
            key={e.id}
            type="button"
            onClick={() => setSelected(e)}
            className="text-left rounded-2xl bg-white p-4 border border-slate-200 hover:border-primary space-y-2"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="font-semibold text-slate-900 inline-flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-primary" /> {e.titulo}
              </span>
              {e.escopo === 'PRESBITERIO' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 text-indigo-700 px-2.5 py-0.5 text-xs font-medium">
                  <Globe className="h-3 w-3" /> Presbitério
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">{e.categoria_nome ?? 'Sem categoria'}</p>
          </button>
        ))}
      </div>

      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" onClick={() => setSelected(null)}>
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-semibold text-slate-900">{selected.titulo}</h3>
            <div
              className="prose prose-sm max-w-none text-slate-700"
              dangerouslySetInnerHTML={{ __html: selected.conteudo_html ?? '<p>Sem conteúdo.</p>' }}
            />
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="w-full min-h-[44px] rounded-xl bg-slate-900 text-white text-sm font-medium"
            >
              Fechar Leitura
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
