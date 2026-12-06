import { FormEvent, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Minus, Plus, UserPlus, X } from 'lucide-react';
import { CelulaMembroItem, createReuniao, createVisitanteCelula } from './celulasApi';

export function CelulaChamadaDrawer({
  celulaId,
  membros,
  onClose,
}: {
  celulaId: string;
  membros: CelulaMembroItem[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [dataReuniao, setDataReuniao] = useState(() => new Date().toISOString().slice(0, 10));
  const [tema, setTema] = useState('');
  const [qtdVisitantes, setQtdVisitantes] = useState(0);
  const [presencas, setPresencas] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(membros.map((m) => [m.pessoa_id, true]))
  );
  const [visitanteOpen, setVisitanteOpen] = useState(false);
  const [visNome, setVisNome] = useState('');
  const [visTel, setVisTel] = useState('');

  const saveMut = useMutation({
    mutationFn: () =>
      createReuniao(celulaId, {
        data_reuniao: dataReuniao,
        tema: tema || null,
        qtd_visitantes: qtdVisitantes,
        presencas: Object.entries(presencas).map(([pessoa_id, presente]) => ({
          pessoa_id,
          presente,
        })),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['celulas'] });
      onClose();
    },
  });

  const visMut = useMutation({
    mutationFn: () =>
      createVisitanteCelula(celulaId, {
        nome_completo: visNome,
        telefone: visTel,
        genero: 'NAO_INFORMADO',
        lgpd_consent: true,
      }),
    onSuccess: () => {
      setVisitanteOpen(false);
      setVisNome('');
      setVisTel('');
      setQtdVisitantes((q) => q + 1);
      void qc.invalidateQueries({ queryKey: ['celulas', 'detail', celulaId] });
    },
  });

  function handleSave(e: FormEvent) {
    e.preventDefault();
    saveMut.mutate();
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-end md:items-center justify-center">
      <form
        onSubmit={handleSave}
        className="w-full max-w-lg rounded-t-2xl md:rounded-2xl bg-white max-h-[90vh] flex flex-col"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
          <h3 className="font-semibold text-slate-900">Lançar Frequência</h3>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <input
              type="date"
              required
              value={dataReuniao}
              onChange={(e) => setDataReuniao(e.target.value)}
              className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <input
              value={tema}
              onChange={(e) => setTema(e.target.value)}
              placeholder="Tema da reunião"
              className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
          </div>

          <div className="space-y-2">
            {membros.map((m) => {
              const isPresent = presencas[m.pessoa_id] ?? true;
              return (
                <button
                  key={m.pessoa_id}
                  type="button"
                  onClick={() =>
                    setPresencas((prev) => ({ ...prev, [m.pessoa_id]: !isPresent }))
                  }
                  className={`w-full min-h-[48px] px-4 py-2 rounded-xl border flex items-center justify-between text-sm font-medium transition ${
                    isPresent
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                      : 'bg-slate-50 border-slate-200 text-slate-500'
                  }`}
                >
                  <span>{m.nome_completo}</span>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold">
                    <Check className="h-4 w-4" /> {isPresent ? 'Presente' : 'Ausente'}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="rounded-xl bg-slate-50 p-3 border border-slate-200 flex items-center justify-between">
            <span className="text-sm font-medium text-slate-700">Visitantes</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setQtdVisitantes((q) => Math.max(0, q - 1))}
                className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-300 bg-white inline-flex items-center justify-center"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="w-8 text-center font-semibold">{qtdVisitantes}</span>
              <button
                type="button"
                onClick={() => setQtdVisitantes((q) => q + 1)}
                className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-300 bg-white inline-flex items-center justify-center"
              >
                <Plus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setVisitanteOpen(true)}
                className="min-h-[44px] px-3 rounded-xl bg-slate-900 text-white text-xs font-medium inline-flex items-center gap-1"
              >
                <UserPlus className="h-4 w-4" /> Novo
              </button>
            </div>
          </div>

          {visitanteOpen && (
            <div className="rounded-xl border border-slate-300 p-3 space-y-2 bg-white">
              <input
                value={visNome}
                onChange={(e) => setVisNome(e.target.value)}
                placeholder="Nome do visitante"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
              <input
                value={visTel}
                onChange={(e) => setVisTel(e.target.value)}
                placeholder="WhatsApp (DDD + número)"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
              <button
                type="button"
                onClick={() => visMut.mutate()}
                className="w-full min-h-[44px] rounded-xl bg-primary text-white text-sm font-medium"
              >
                Cadastrar Visitante
              </button>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-slate-200">
          <button
            type="submit"
            disabled={saveMut.isPending}
            className="w-full min-h-[48px] rounded-xl bg-primary text-white text-sm font-semibold"
          >
            {saveMut.isPending ? 'Salvando...' : 'Salvar Chamada'}
          </button>
        </div>
      </form>
    </div>
  );
}
