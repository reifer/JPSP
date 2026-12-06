import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createMural, listMurais } from './agendaApi';

export function MuraisPage() {
  const qc = useQueryClient();
  const [titulo, setTitulo] = useState('');
  const [texto, setTexto] = useState('');

  const { data } = useQuery({ queryKey: ['agenda', 'murais'], queryFn: listMurais });

  const mut = useMutation({
    mutationFn: () =>
      createMural({
        tipo_item: 'TEXTO',
        titulo,
        conteudo_texto: texto,
      }),
    onSuccess: () => {
      setTitulo('');
      setTexto('');
      void qc.invalidateQueries({ queryKey: ['agenda', 'murais'] });
    },
  });

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
        <input
          value={titulo}
          onChange={(e) => setTitulo(e.target.value)}
          placeholder="Título do aviso"
          className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
        />
        <textarea
          rows={2}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Conteúdo do aviso..."
          className="w-full rounded-xl border border-slate-300 p-3 text-sm"
        />
        <button
          type="button"
          disabled={!texto.trim()}
          onClick={() => mut.mutate()}
          className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium"
        >
          Publicar Aviso
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(data?.data ?? []).map((m) => (
          <div key={m.id} className="rounded-2xl bg-white p-4 border border-slate-200 space-y-1">
            <h3 className="font-semibold text-slate-900">{m.titulo ?? 'Aviso'}</h3>
            {m.conteudo_texto && <p className="text-sm text-slate-700">{m.conteudo_texto}</p>}
            {m.imagem_url && <img src={m.imagem_url} alt={m.titulo ?? 'Aviso'} className="rounded-xl mt-2" />}
          </div>
        ))}
      </div>
    </div>
  );
}
