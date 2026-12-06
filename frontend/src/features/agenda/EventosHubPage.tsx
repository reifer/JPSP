import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Globe, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { createEvento, duplicarEvento, listEventos } from './agendaApi';

export function EventosHubPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<'PUBLICADO' | 'RASCUNHO' | 'ARQUIVADO'>('PUBLICADO');
  const [novoTitulo, setNovoTitulo] = useState('');

  const { data } = useQuery({
    queryKey: ['agenda', 'eventos', status],
    queryFn: () => listEventos(status),
  });

  const createMut = useMutation({
    mutationFn: () =>
      createEvento({
        titulo: novoTitulo,
        inicio_em: new Date(Date.now() + 7 * 86400_000).toISOString(),
        status: 'PUBLICADO',
      }),
    onSuccess: () => {
      setNovoTitulo('');
      void qc.invalidateQueries({ queryKey: ['agenda', 'eventos'] });
    },
  });

  const dupMut = useMutation({
    mutationFn: (id: string) => duplicarEvento(id),
    onSuccess: () => {
      setStatus('RASCUNHO');
      void qc.invalidateQueries({ queryKey: ['agenda', 'eventos'] });
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          {(['PUBLICADO', 'RASCUNHO', 'ARQUIVADO'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatus(st)}
              className={`min-h-[44px] px-3.5 rounded-xl text-sm font-medium ${
                status === st ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <input
            value={novoTitulo}
            onChange={(e) => setNovoTitulo(e.target.value)}
            placeholder="Novo evento rápido..."
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
          />
          <button
            type="button"
            disabled={novoTitulo.length < 2}
            onClick={() => createMut.mutate()}
            className="min-h-[44px] inline-flex items-center gap-1 rounded-xl bg-primary px-4 text-sm font-medium text-white"
          >
            <Plus className="h-4 w-4" /> Criar
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(data?.data ?? []).map((ev) => (
          <div key={ev.id} className="rounded-2xl bg-white p-4 border border-slate-200 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <Link to={`/agenda/eventos/${ev.id}`} className="font-semibold text-slate-900 hover:text-primary">
                {ev.titulo}
              </Link>
              {ev.escopo === 'PRESBITERIO' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 text-indigo-700 px-2.5 py-0.5 text-xs font-medium">
                  <Globe className="h-3 w-3" /> Presbitério
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              {new Date(ev.inicio_em).toLocaleString('pt-BR')} • {ev.local_nome ?? 'Local ainda não definido'}
            </p>
            <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
              <span className="text-slate-600">
                {ev.vagas_ocupadas} inscritos {ev.limite_vagas ? `/ ${ev.limite_vagas}` : ''}
              </span>
              <button
                type="button"
                onClick={() => dupMut.mutate(ev.id)}
                className="min-h-[44px] inline-flex items-center gap-1 text-slate-700 font-medium"
              >
                <Copy className="h-3.5 w-3.5" /> Duplicar
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
