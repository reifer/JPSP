import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Minus, Plus, Trash2, UserPlus, X } from 'lucide-react';
import { todayLocalISO } from '../../lib/formatDate';
import { enqueueChamadaOffline } from '../../lib/offline-db';
import { listEstudos } from '../ensino/ensinoApi';
import {
  CelulaMembroItem,
  CelulaReuniaoItem,
  CelulaReuniaoVisitanteItem,
  createReuniao,
  updateReuniao,
} from './celulasApi';

function toNotaStr(val: number | null | undefined): string {
  return val !== undefined && val !== null ? String(val) : '';
}

function isNotaValida(val: string): boolean {
  const trimmed = val.trim();
  if (!/^\d+$/.test(trimmed)) return false;
  const num = Number(trimmed);
  return Number.isInteger(num) && num >= 0 && num <= 10;
}

function isOfflineOrNetworkError(err?: unknown): boolean {
  return (typeof navigator !== 'undefined' && !navigator.onLine) || err instanceof TypeError;
}

const MAX_AVALIACAO_CHARS = 2000;

export function CelulaChamadaDrawer({
  celulaId,
  membros,
  reuniaoInicial,
  onClose,
}: {
  celulaId: string;
  membros: CelulaMembroItem[];
  reuniaoInicial?: CelulaReuniaoItem | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [dataReuniao, setDataReuniao] = useState(() =>
    reuniaoInicial?.data_reuniao
      ? reuniaoInicial.data_reuniao.slice(0, 10)
      : todayLocalISO()
  );
  const [tema, setTema] = useState(() => reuniaoInicial?.tema ?? '');
  const [estudoId, setEstudoId] = useState(() => reuniaoInicial?.estudo_id ?? '');
  const [valorTotal, setValorTotal] = useState(() =>
    reuniaoInicial?.valor_total !== undefined ? String(reuniaoInicial.valor_total) : '0.00'
  );
  const [visitantes, setVisitantes] = useState<CelulaReuniaoVisitanteItem[]>(
    () => reuniaoInicial?.visitantes ?? []
  );
  const [qtdVisitantesAvulsos, setQtdVisitantesAvulsos] = useState(() =>
    reuniaoInicial && (reuniaoInicial.visitantes?.length ?? 0) === 0
      ? reuniaoInicial.qtd_visitantes
      : 0
  );
  const [presencas, setPresencas] = useState<Record<string, boolean>>(() => {
    const mapInicial = new Map(
      (reuniaoInicial?.presencas ?? []).map((p) => [p.pessoa_id, p.presente])
    );
    return Object.fromEntries(
      membros.map((m) => [m.pessoa_id, mapInicial.get(m.pessoa_id) ?? false])
    );
  });

  // Campos estruturados de avaliação (0 a 10) e observações
  const [recepcaoDesc, setRecepcaoDesc] = useState(() => reuniaoInicial?.recepcao_descricao ?? '');
  const [recepcaoNota, setRecepcaoNota] = useState(() => toNotaStr(reuniaoInicial?.recepcao_nota));
  const [quebraGeloDesc, setQuebraGeloDesc] = useState(
    () => reuniaoInicial?.quebra_gelo_descricao ?? ''
  );
  const [quebraGeloNota, setQuebraGeloNota] = useState(() =>
    toNotaStr(reuniaoInicial?.quebra_gelo_nota)
  );
  const [musicaDesc, setMusicaDesc] = useState(() => reuniaoInicial?.musica_descricao ?? '');
  const [musicaNota, setMusicaNota] = useState(() => toNotaStr(reuniaoInicial?.musica_nota));
  const [mensagemDesc, setMensagemDesc] = useState(() => reuniaoInicial?.mensagem_descricao ?? '');
  const [mensagemNota, setMensagemNota] = useState(() => toNotaStr(reuniaoInicial?.mensagem_nota));
  const [comunhaoDesc, setComunhaoDesc] = useState(() => reuniaoInicial?.comunhao_descricao ?? '');
  const [comunhaoNota, setComunhaoNota] = useState(() => toNotaStr(reuniaoInicial?.comunhao_nota));
  const [avaliacaoGrupoNota, setAvaliacaoGrupoNota] = useState(() =>
    toNotaStr(reuniaoInicial?.avaliacao_grupo_nota)
  );
  const [avaliacaoLiderNota, setAvaliacaoLiderNota] = useState(() =>
    toNotaStr(reuniaoInicial?.avaliacao_lider_nota)
  );
  const [notaGeral, setNotaGeral] = useState(() => toNotaStr(reuniaoInicial?.nota_geral));
  const [observacoes, setObservacoes] = useState(() => reuniaoInicial?.observacoes ?? '');
  const [validationError, setValidationError] = useState('');

  const [visitanteOpen, setVisitanteOpen] = useState(false);
  const [visNome, setVisNome] = useState('');
  const [visContato, setVisContato] = useState('');

  const totalParticipantes = Object.values(presencas).filter(Boolean).length;
  const totalVisitantes =
    visitantes.length > 0 ? visitantes.length : qtdVisitantesAvulsos;
  const totalGeral = totalParticipantes + totalVisitantes;

  const { data: estudosData } = useQuery({
    queryKey: ['ensino', 'estudos', 'select'],
    queryFn: () => listEstudos({ per_page: 100 }),
  });

  const saveMut = useMutation({
    mutationFn: async () => {
      const payload = {
        data_reuniao: dataReuniao,
        tema: tema.trim() || null,
        estudo_id: estudoId || null,
        valor_total: Number(valorTotal) || 0,
        qtd_visitantes: totalVisitantes,
        visitantes,
        presencas: Object.entries(presencas).map(([pessoa_id, presente]) => ({
          pessoa_id,
          presente,
        })),
        recepcao_descricao: recepcaoDesc.trim(),
        recepcao_nota: Number(recepcaoNota),
        quebra_gelo_descricao: quebraGeloDesc.trim(),
        quebra_gelo_nota: Number(quebraGeloNota),
        musica_descricao: musicaDesc.trim(),
        musica_nota: Number(musicaNota),
        mensagem_descricao: mensagemDesc.trim(),
        mensagem_nota: Number(mensagemNota),
        comunhao_descricao: comunhaoDesc.trim(),
        comunhao_nota: Number(comunhaoNota),
        avaliacao_grupo_nota: Number(avaliacaoGrupoNota),
        avaliacao_lider_nota: Number(avaliacaoLiderNota),
        nota_geral: Number(notaGeral),
        observacoes: observacoes.trim(),
      };
      if (reuniaoInicial) {
        return updateReuniao(celulaId, reuniaoInicial.id, payload);
      }

      const enqueueOffline = async () => {
        await enqueueChamadaOffline({
          local_id: crypto.randomUUID(),
          celula_id: celulaId,
          ...payload,
          criado_em: new Date().toISOString(),
        });
        return { offline: true as const };
      };

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return enqueueOffline();
      }

      try {
        return await createReuniao(celulaId, payload);
      } catch (err) {
        if (isOfflineOrNetworkError(err)) {
          return enqueueOffline();
        }
        throw err;
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['celulas'] });
      onClose();
    },
    onError: (err: Error) => {
      setValidationError(err.message || 'Erro ao salvar reunião.');
    },
  });

  function handleAddVisitante() {
    if (visNome.trim().length < 2) return;
    setVisitantes((prev) => [
      ...prev,
      {
        nome: visNome.trim(),
        contato: visContato.trim() || null,
      },
    ]);
    setVisNome('');
    setVisContato('');
    setVisitanteOpen(false);
  }

  function handleSave(e: FormEvent) {
    e.preventDefault();
    setValidationError('');

    if (totalParticipantes < 1) {
      setValidationError('Marque ao menos um participante presente na lista de presença.');
      return;
    }

    const textosObrigatorios = [
      recepcaoDesc,
      quebraGeloDesc,
      musicaDesc,
      mensagemDesc,
      comunhaoDesc,
      observacoes,
    ];
    const notasObrigatorias = [
      recepcaoNota,
      quebraGeloNota,
      musicaNota,
      mensagemNota,
      comunhaoNota,
      avaliacaoGrupoNota,
      avaliacaoLiderNota,
      notaGeral,
    ];

      if (
        textosObrigatorios.some((t) => t.trim().length === 0) ||
        notasObrigatorias.some((n) => !isNotaValida(n))
      ) {
        const pendentes: string[] = [];
        if (recepcaoDesc.trim().length === 0) pendentes.push('Recepção (descrição)');
        if (!isNotaValida(recepcaoNota)) pendentes.push('Recepção (nota 0–10)');
        if (quebraGeloDesc.trim().length === 0) pendentes.push('Quebra-gelo (descrição)');
        if (!isNotaValida(quebraGeloNota)) pendentes.push('Quebra-gelo (nota 0–10)');
        if (musicaDesc.trim().length === 0) pendentes.push('Música (descrição)');
        if (!isNotaValida(musicaNota)) pendentes.push('Música (nota 0–10)');
        if (mensagemDesc.trim().length === 0) pendentes.push('Mensagem (descrição)');
        if (!isNotaValida(mensagemNota)) pendentes.push('Mensagem (nota 0–10)');
        if (comunhaoDesc.trim().length === 0) pendentes.push('Comunhão (descrição)');
        if (!isNotaValida(comunhaoNota)) pendentes.push('Comunhão (nota 0–10)');
        if (!isNotaValida(avaliacaoGrupoNota)) pendentes.push('Avaliação do Grupo (0–10)');
        if (!isNotaValida(avaliacaoLiderNota)) pendentes.push('Avaliação do Líder (0–10)');
        if (!isNotaValida(notaGeral)) pendentes.push('Nota Geral (0–10)');
        if (observacoes.trim().length === 0) pendentes.push('Observações');
        setValidationError(
          `Preencha todos os campos de avaliação, notas (0 a 10) e observações antes de salvar: ${pendentes.join(', ')}.`
        );
        return;
      }

    saveMut.mutate();
  }

  const secoesAvaliacao = [
    {
      id: 'recepcao',
      label: 'Recepção',
      desc: recepcaoDesc,
      setDesc: setRecepcaoDesc,
      nota: recepcaoNota,
      setNota: setRecepcaoNota,
    },
    {
      id: 'quebra-gelo',
      label: 'Quebra-gelo',
      desc: quebraGeloDesc,
      setDesc: setQuebraGeloDesc,
      nota: quebraGeloNota,
      setNota: setQuebraGeloNota,
    },
    {
      id: 'musica',
      label: 'Música',
      desc: musicaDesc,
      setDesc: setMusicaDesc,
      nota: musicaNota,
      setNota: setMusicaNota,
    },
    {
      id: 'mensagem',
      label: 'Mensagem',
      desc: mensagemDesc,
      setDesc: setMensagemDesc,
      nota: mensagemNota,
      setNota: setMensagemNota,
    },
    {
      id: 'comunhao',
      label: 'Comunhão',
      desc: comunhaoDesc,
      setDesc: setComunhaoDesc,
      nota: comunhaoNota,
      setNota: setComunhaoNota,
    },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-end md:items-center justify-center">
      <form
        onSubmit={handleSave}
        noValidate
        className="w-full max-w-2xl rounded-t-2xl md:rounded-2xl bg-white max-h-[90vh] flex flex-col"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
          <h3 className="font-semibold text-slate-900">
            {reuniaoInicial ? 'Editar Reunião' : 'Adicionar Reunião'}
          </h3>
          <button
            type="button"
            aria-label="Fechar modal de reunião"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="reuniao-data" className="block text-xs font-medium text-slate-600 mb-1">
                Data da reunião *
              </label>
              <input
                id="reuniao-data"
                type="date"
                required
                value={dataReuniao}
                onChange={(e) => setDataReuniao(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="reuniao-assunto" className="block text-xs font-medium text-slate-600 mb-1">
                Assunto
              </label>
              <input
                id="reuniao-assunto"
                value={tema}
                onChange={(e) => setTema(e.target.value)}
                placeholder="Assunto / tema da reunião"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="reuniao-estudo" className="block text-xs font-medium text-slate-600 mb-1">
                Estudo / Tema (Ensino)
              </label>
              <select
                id="reuniao-estudo"
                aria-label="Estudo / Tema (Ensino)"
                value={estudoId}
                onChange={(e) => setEstudoId(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
              >
                <option value="">Nenhum estudo vinculado</option>
                {(estudosData?.data ?? []).map((est) => (
                  <option key={est.id} value={est.id}>
                    {est.titulo}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="reuniao-valor" className="block text-xs font-medium text-slate-600 mb-1">
                Valor total (R$)
              </label>
              <input
                id="reuniao-valor"
                type="number"
                step="0.01"
                min="0"
                value={valorTotal}
                onChange={(e) => setValorTotal(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
          </div>

          {/* Lista de presença */}
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Lista de presença ({totalParticipantes}/{membros.length}) *
            </p>
            {membros.map((m) => {
              const isPresent = presencas[m.pessoa_id] ?? false;
              return (
                <label
                  key={m.pessoa_id}
                  className={`w-full min-h-[48px] px-4 py-2 rounded-xl border flex items-center justify-between text-sm font-medium transition cursor-pointer ${
                    isPresent
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                      : 'bg-slate-50 border-slate-200 text-slate-500'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={isPresent}
                      onChange={() =>
                        setPresencas((prev) => ({ ...prev, [m.pessoa_id]: !isPresent }))
                      }
                      className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                    />
                    <span>{m.nome_completo}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold">
                    <Check className="h-4 w-4" /> {isPresent ? 'Presente' : 'Ausente'}
                  </span>
                </label>
              );
            })}
          </div>

          {/* Avaliação Estruturada da Reunião (0 a 10) */}
          <div className="space-y-3 rounded-xl border border-slate-200 p-3.5 bg-slate-50/50">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Avaliação da Reunião (obrigatório — notas de 0 a 10)
            </p>

            {secoesAvaliacao.map((sec) => (
              <div key={sec.id} className="grid grid-cols-1 sm:grid-cols-[1fr_130px] gap-2.5 items-start">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label
                      htmlFor={`reuniao-${sec.id}-desc`}
                      className="block text-xs font-medium text-slate-700"
                    >
                      {sec.label} *
                    </label>
                    <span className="text-[11px] text-slate-400">
                      {sec.desc.length}/{MAX_AVALIACAO_CHARS}
                    </span>
                  </div>
                  <input
                    id={`reuniao-${sec.id}-desc`}
                    maxLength={MAX_AVALIACAO_CHARS}
                    value={sec.desc}
                    onChange={(e) => sec.setDesc(e.target.value)}
                    placeholder={`Descreva como foi: ${sec.label}`}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`reuniao-${sec.id}-nota`}
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Nota {sec.label} (0-10) *
                  </label>
                  <input
                    id={`reuniao-${sec.id}-nota`}
                    type="number"
                    min={0}
                    max={10}
                    step={1}
                    value={sec.nota}
                    onChange={(e) => sec.setNota(e.target.value)}
                    placeholder="0 a 10"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>
              </div>
            ))}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <div>
                <label
                  htmlFor="reuniao-aval-grupo"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Avaliação do Grupo (0-10) *
                </label>
                <input
                  id="reuniao-aval-grupo"
                  type="number"
                  min={0}
                  max={10}
                  step={1}
                  value={avaliacaoGrupoNota}
                  onChange={(e) => setAvaliacaoGrupoNota(e.target.value)}
                  placeholder="0 a 10"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="reuniao-aval-lider"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Avaliação do Líder (0-10) *
                </label>
                <input
                  id="reuniao-aval-lider"
                  type="number"
                  min={0}
                  max={10}
                  step={1}
                  value={avaliacaoLiderNota}
                  onChange={(e) => setAvaliacaoLiderNota(e.target.value)}
                  placeholder="0 a 10"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="reuniao-nota-geral"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Nota Geral (0-10) *
                </label>
                <input
                  id="reuniao-nota-geral"
                  type="number"
                  min={0}
                  max={10}
                  step={1}
                  value={notaGeral}
                  onChange={(e) => setNotaGeral(e.target.value)}
                  placeholder="0 a 10"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label
                  htmlFor="reuniao-observacoes"
                  className="block text-xs font-medium text-slate-700"
                >
                  Observações *
                </label>
                <span className="text-[11px] text-slate-400">
                  {observacoes.length}/{MAX_AVALIACAO_CHARS}
                </span>
              </div>
              <textarea
                id="reuniao-observacoes"
                rows={2}
                maxLength={MAX_AVALIACAO_CHARS}
                value={observacoes}
                onChange={(e) => setObservacoes(e.target.value)}
                placeholder="Observações gerais da reunião..."
                className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm"
              />
            </div>
          </div>

          {/* Visitantes */}
          <div className="rounded-xl bg-slate-50 p-3 border border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-slate-700">
                Visitantes ({totalVisitantes})
              </span>
              <div className="flex items-center gap-2">
                {visitantes.length === 0 && (
                  <>
                    <button
                      type="button"
                      aria-label="Diminuir visitantes"
                      onClick={() => setQtdVisitantesAvulsos((q) => Math.max(0, q - 1))}
                      className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-300 bg-white inline-flex items-center justify-center"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="w-6 text-center font-semibold">{qtdVisitantesAvulsos}</span>
                    <button
                      type="button"
                      aria-label="Aumentar visitantes"
                      onClick={() => setQtdVisitantesAvulsos((q) => q + 1)}
                      className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-300 bg-white inline-flex items-center justify-center"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setVisitanteOpen((v) => !v)}
                  className="min-h-[44px] px-3 rounded-xl bg-slate-900 text-white text-xs font-medium inline-flex items-center gap-1"
                >
                  <UserPlus className="h-4 w-4" /> + Adicionar visitante
                </button>
              </div>
            </div>

            {visitantes.length > 0 && (
              <div className="space-y-1.5">
                {visitantes.map((v, idx) => (
                  <div
                    key={`${v.nome}-${idx}`}
                    className="flex items-center justify-between rounded-lg bg-white border border-slate-200 px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-medium text-slate-900">{v.nome}</p>
                      {v.contato && <p className="text-slate-500">{v.contato}</p>}
                    </div>
                    <button
                      type="button"
                      aria-label={`Remover visitante ${v.nome}`}
                      onClick={() =>
                        setVisitantes((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {visitanteOpen && (
              <div className="rounded-xl border border-slate-300 p-3 space-y-2 bg-white">
                <input
                  value={visNome}
                  onChange={(e) => setVisNome(e.target.value)}
                  placeholder="Nome do visitante"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                />
                <input
                  value={visContato}
                  onChange={(e) => setVisContato(e.target.value)}
                  placeholder="Contato / WhatsApp (opcional)"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                />
                <button
                  type="button"
                  disabled={visNome.trim().length < 2}
                  onClick={handleAddVisitante}
                  className="w-full min-h-[44px] rounded-xl bg-primary text-white text-sm font-medium disabled:opacity-50"
                >
                  Confirmar Visitante
                </button>
              </div>
            )}
          </div>

          <div className="rounded-xl bg-slate-100 px-3 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-700">
            <span>Participantes: {totalParticipantes}</span>
            <span>Visitantes: {totalVisitantes}</span>
            <span>Total: {totalGeral}</span>
          </div>
        </div>

        <div className="p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] md:pb-4 border-t border-slate-200 space-y-2">
          {(validationError || saveMut.isError) && (
            <p
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
            >
              {validationError ||
                (saveMut.error instanceof Error
                  ? saveMut.error.message
                  : 'Erro ao salvar reunião.')}
            </p>
          )}
          <button
            type="submit"
            disabled={saveMut.isPending}
            className="w-full min-h-[48px] rounded-xl bg-primary text-white text-sm font-semibold disabled:opacity-50"
          >
            {saveMut.isPending
              ? 'Salvando...'
              : reuniaoInicial
                ? 'Salvar Alterações'
                : 'Salvar Reunião'}
          </button>
        </div>
      </form>
    </div>
  );
}
