import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, Copy, Globe } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { createAtividade, getCalendario } from './agendaApi';

export function CalendarioPage() {
  const { contextoAtivo } = useAuth();
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [titulo, setTitulo] = useState('');
  const [inicio, setInicio] = useState(() => new Date().toISOString().slice(0, 16));
  const [fim, setFim] = useState(() => new Date(Date.now() + 3600_000).toISOString().slice(0, 16));
  const [rrule, setRrule] = useState('');
  const [copied, setCopied] = useState(false);

  const rangeStart = new Date(Date.now() - 7 * 86400_000).toISOString();
  const rangeEnd = new Date(Date.now() + 30 * 86400_000).toISOString();

  const { data, isLoading } = useQuery({
    queryKey: ['agenda', 'calendario'],
    queryFn: () => getCalendario(rangeStart, rangeEnd),
  });

  const createMut = useMutation({
    mutationFn: () =>
      createAtividade({
        titulo,
        inicio_em: new Date(inicio).toISOString(),
        fim_em: new Date(fim).toISOString(),
        rrule: rrule || null,
      }),
    onSuccess: () => {
      setModalOpen(false);
      setTitulo('');
      void qc.invalidateQueries({ queryKey: ['agenda', 'calendario'] });
    },
  });

  const slug = contextoAtivo?.igreja_slug ?? 'igreja-01';
  const icsUrl = `${import.meta.env.VITE_API_URL ?? 'http://localhost:3001/api/v1'}/public/${slug}/agenda.ics`;

  function handleCopyIcs() {
    void navigator.clipboard.writeText(icsUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    createMut.mutate();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleCopyIcs}
          className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700"
        >
          <Copy className="h-4 w-4" />
          {copied ? 'Link .ics copiado!' : 'Assinar Calendário (.ics)'}
        </button>

        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-white"
        >
          <CalendarPlus className="h-4 w-4" /> Nova Atividade
        </button>
      </div>

      {isLoading ? (
        <p className="text-sm text-slate-500 py-8 text-center">Carregando calendário...</p>
      ) : (
        <div className="space-y-2">
          {(data?.data ?? []).map((item, idx) => (
            <div
              key={`${item.id}-${idx}`}
              className="rounded-2xl bg-white p-4 border border-slate-200 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className="h-3 w-3 rounded-full shrink-0"
                    style={{ backgroundColor: item.cor_hex ?? '#1E3A8A' }}
                  />
                  <p className="font-medium text-slate-900 truncate">{item.titulo}</p>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {item.inicio_em ? new Date(item.inicio_em).toLocaleString('pt-BR') : 'Recorrente'}
                  {item.local ? ` • ${item.local}` : ''}
                </p>
              </div>
              {item.escopo === 'PRESBITERIO' && (
                <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-indigo-50 text-indigo-700 px-2.5 py-0.5 text-xs font-medium">
                  <Globe className="h-3 w-3" /> Presbitério
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleSubmit} className="w-full max-w-md rounded-2xl bg-white p-5 space-y-3">
            <h3 className="font-semibold text-slate-900">Nova Atividade</h3>
            <input
              required
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Título da atividade"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <input
              type="datetime-local"
              value={inicio}
              onChange={(e) => setInicio(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <input
              type="datetime-local"
              value={fim}
              onChange={(e) => setFim(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <select
              value={rrule}
              onChange={(e) => setRrule(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            >
              <option value="">Não se repete</option>
              <option value="FREQ=WEEKLY;COUNT=12">Semanal (12x)</option>
              <option value="FREQ=MONTHLY;COUNT=6">Mensal (6x)</option>
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium"
              >
                Salvar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
