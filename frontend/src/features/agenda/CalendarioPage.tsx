import { FormEvent, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, ChevronLeft, ChevronRight, Copy, Eye, Globe, Lock, Pencil, Trash2 } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { FormField } from '../../components/ui/FormField';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { useAuth } from '../../contexts/AuthContext';
import { API_BASE_URL, apiFetch } from '../../lib/api-client';
import {
  ESCOPO_RECURSO_LABELS,
  formatEnumLabel,
  formatIgrejaSelectLabel,
} from '../../lib/enum-labels';
import { formatDateOnlyPtBr, SAO_PAULO_TIMEZONE, todayLocalISO } from '../../lib/formatDate';
import { IgrejaResumo } from '../../types/auth';
import {
  buildRruleString,
  createDefaultRruleState,
  RecorrenciaRruleBuilder,
  RruleBuilderState,
} from './RecorrenciaRruleBuilder';
import {
  CalendarioItem,
  createAgendaCategoria,
  createAtividade,
  deleteAgendaCategoria,
  deleteAtividade,
  getCalendario,
  listAgendaCategorias,
  updateAgendaCategoria,
  updateAtividade,
} from './agendaApi';

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function shiftMonthISO(yearMonth: string, deltaMonths: number): string {
  const match = yearMonth.match(/^(\d{4})-(\d{2})$/);
  if (!match) return todayLocalISO().slice(0, 7);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const target = new Date(Date.UTC(year, month - 1 + deltaMonths, 1));
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}`;
}

function shiftIsoDateLocal(isoDate: string, deltaDays: number): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return todayLocalISO();
  const target = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays));
  return target.toISOString().slice(0, 10);
}

function getLastDayOfMonth(yearMonth: string): string {
  const [yStr, mStr] = yearMonth.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return '30';
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return String(lastDay).padStart(2, '0');
}

function formatMonthLabelPtBr(yearMonth: string): string {
  const match = yearMonth.match(/^(\d{4})-(\d{2})$/);
  if (!match) return yearMonth;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 15));
  return new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function CalendarioPage() {
  const { contextoAtivo } = useAuth();
  const qc = useQueryClient();
  const isGlobal = contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL';
  const isPresbiterioMode = isGlobal && contextoAtivo?.modo === 'PRESBITERIO';
  const canManage = isGlobal || contextoAtivo?.papel_codigo === 'ADMIN_LOCAL';

  const formatOrigemLabel = (origem: string): string => {
    switch (origem) {
      case 'CELULA':
        return 'Grupo';
      case 'EVENTO':
        return 'Evento';
      case 'ATIVIDADE':
        return 'Atividade';
      default:
        return origem;
    }
  };

  const [incluirGrupos, setIncluirGrupos] = useState(false);
  const [modoPeriodo, setModoPeriodo] = useState<'mes' | 'proximos_30d' | 'personalizado'>('mes');
  const [mesReferencia, setMesReferencia] = useState(() => todayLocalISO().slice(0, 7));
  const [dataInicioCustom, setDataInicioCustom] = useState(() => `${todayLocalISO().slice(0, 7)}-01`);
  const [dataFimCustom, setDataFimCustom] = useState(() => {
    const ym = todayLocalISO().slice(0, 7);
    return `${ym}-${getLastDayOfMonth(ym)}`;
  });
  const [modalOpen, setModalOpen] = useState(false);
  const [titulo, setTitulo] = useState('');
  const [inicio, setInicio] = useState(() => toLocalDateTimeInput(new Date()));
  const [fim, setFim] = useState(() => toLocalDateTimeInput(new Date(Date.now() + 3600_000)));
  const [descricao, setDescricao] = useState('');
  const [repetirEvento, setRepetirEvento] = useState(false);
  const [rruleState, setRruleState] = useState<RruleBuilderState>(() => createDefaultRruleState());
  const [escopoAtiv, setEscopoAtiv] = useState<'PRESBITERIO' | 'LOCAL'>('PRESBITERIO');
  const [igrejaAtivId, setIgrejaAtivId] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [icsFallbackOpen, setIcsFallbackOpen] = useState(false);

  const [viewItem, setViewItem] = useState<CalendarioItem | null>(null);
  const [editAtiv, setEditAtiv] = useState<{
    id: string;
    titulo: string;
    inicio_em: string;
    fim_em: string;
    local: string;
    descricao: string;
  } | null>(null);
  const [deleteAtiv, setDeleteAtiv] = useState<CalendarioItem | null>(null);

  const [catNome, setCatNome] = useState('');
  const [editCat, setEditCat] = useState<{ id: string; nome: string } | null>(null);
  const [deleteCat, setDeleteCat] = useState<{ id: string; nome: string } | null>(null);

  const { rangeStart, rangeEnd, labelPeriodo } = useMemo(() => {
    if (modoPeriodo === 'proximos_30d') {
      const hoje = todayLocalISO();
      const inicioIso = shiftIsoDateLocal(hoje, -7);
      const fimIso = shiftIsoDateLocal(hoje, 30);
      return {
        rangeStart: new Date(`${inicioIso}T00:00:00-03:00`).toISOString(),
        rangeEnd: new Date(`${fimIso}T23:59:59.999-03:00`).toISOString(),
        labelPeriodo: `${formatDateOnlyPtBr(inicioIso)} a ${formatDateOnlyPtBr(fimIso)}`,
      };
    }

    if (modoPeriodo === 'personalizado') {
      const inicioValido = /^\d{4}-\d{2}-\d{2}$/.test(dataInicioCustom)
        ? dataInicioCustom
        : `${todayLocalISO().slice(0, 7)}-01`;
      const fimBase = /^\d{4}-\d{2}-\d{2}$/.test(dataFimCustom) ? dataFimCustom : inicioValido;
      const fimValido = fimBase >= inicioValido ? fimBase : inicioValido;
      return {
        rangeStart: new Date(`${inicioValido}T00:00:00-03:00`).toISOString(),
        rangeEnd: new Date(`${fimValido}T23:59:59.999-03:00`).toISOString(),
        labelPeriodo: `${formatDateOnlyPtBr(inicioValido)} a ${formatDateOnlyPtBr(fimValido)}`,
      };
    }

    const ym = /^\d{4}-\d{2}$/.test(mesReferencia) ? mesReferencia : todayLocalISO().slice(0, 7);
    const ultimoDia = getLastDayOfMonth(ym);
    return {
      rangeStart: new Date(`${ym}-01T00:00:00-03:00`).toISOString(),
      rangeEnd: new Date(`${ym}-${ultimoDia}T23:59:59.999-03:00`).toISOString(),
      labelPeriodo: formatMonthLabelPtBr(ym),
    };
  }, [modoPeriodo, mesReferencia, dataInicioCustom, dataFimCustom]);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['agenda', 'calendario', modoPeriodo, rangeStart, rangeEnd, incluirGrupos],
    queryFn: () => getCalendario(rangeStart, rangeEnd, { incluirCelulas: incluirGrupos }),
  });

  const { data: igrejasData } = useQuery({
    queryKey: ['core', 'igrejas', 'agenda-modal'],
    queryFn: () => apiFetch<{ data: IgrejaResumo[] }>('/igrejas?ativo=true'),
    enabled: isPresbiterioMode,
  });

  const { data: catsData } = useQuery({
    queryKey: ['agenda', 'categorias'],
    queryFn: listAgendaCategorias,
  });

  const createMut = useMutation({
    mutationFn: () =>
      createAtividade({
        titulo: titulo.trim(),
        inicio_em: new Date(inicio).toISOString(),
        fim_em: new Date(fim).toISOString(),
        descricao: descricao.trim() || null,
        rrule: repetirEvento ? buildRruleString(rruleState) : null,
        ...(isPresbiterioMode
          ? {
              escopo: escopoAtiv,
              igreja_id: escopoAtiv === 'LOCAL' ? igrejaAtivId || null : null,
            }
          : {}),
      }),
    onSuccess: () => {
      setModalOpen(false);
      setTitulo('');
      setDescricao('');
      setRepetirEvento(false);
      setRruleState(createDefaultRruleState());
      setCreateError(null);
      void qc.invalidateQueries({ queryKey: ['agenda', 'calendario'] });
    },
    onError: (err: Error) => {
      setCreateError(err.message || 'Erro ao criar atividade.');
    },
  });

  const updateAtivMut = useMutation({
    mutationFn: () =>
      updateAtividade(editAtiv!.id, {
        titulo: editAtiv!.titulo.trim(),
        ...(editAtiv!.inicio_em ? { inicio_em: new Date(editAtiv!.inicio_em).toISOString() } : {}),
        ...(editAtiv!.fim_em ? { fim_em: new Date(editAtiv!.fim_em).toISOString() } : {}),
        local: editAtiv!.local.trim() || null,
        descricao: editAtiv!.descricao.trim() || null,
      }),
    onSuccess: () => {
      setEditAtiv(null);
      void qc.invalidateQueries({ queryKey: ['agenda', 'calendario'] });
    },
  });

  const deleteAtivMut = useMutation({
    mutationFn: (id: string) => deleteAtividade(id),
    onSuccess: () => {
      setDeleteAtiv(null);
      void qc.invalidateQueries({ queryKey: ['agenda', 'calendario'] });
    },
  });

  const createCatMut = useMutation({
    mutationFn: () => createAgendaCategoria({ nome: catNome }),
    onSuccess: () => {
      setCatNome('');
      void qc.invalidateQueries({ queryKey: ['agenda', 'categorias'] });
    },
  });

  const updateCatMut = useMutation({
    mutationFn: () => updateAgendaCategoria(editCat!.id, { nome: editCat!.nome }),
    onSuccess: () => {
      setEditCat(null);
      void qc.invalidateQueries({ queryKey: ['agenda', 'categorias'] });
    },
  });

  const deleteCatMut = useMutation({
    mutationFn: (id: string) => deleteAgendaCategoria(id),
    onSuccess: () => {
      setDeleteCat(null);
      void qc.invalidateQueries({ queryKey: ['agenda', 'categorias'] });
    },
  });

  const icsSlug = isPresbiterioMode ? 'presbiterio' : (contextoAtivo?.igreja_slug ?? null);
  const resolvedApiBase =
    API_BASE_URL.startsWith('/') && typeof window !== 'undefined'
      ? `${window.location.origin}${API_BASE_URL}`
      : API_BASE_URL;
  const icsUrl = icsSlug ? `${resolvedApiBase}/public/${icsSlug}/agenda.ics` : null;

  async function handleCopyIcs() {
    if (!icsUrl) return;
    setCopied(false);
    setIcsFallbackOpen(false);
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard API indisponível');
      }
      await navigator.clipboard.writeText(icsUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setIcsFallbackOpen(true);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setCreateError(null);
    if (titulo.trim().length < 2) {
      setCreateError('Informe um título com pelo menos 2 caracteres.');
      return;
    }
    const inicioDate = new Date(inicio);
    const fimDate = new Date(fim);
    if (Number.isNaN(inicioDate.getTime()) || Number.isNaN(fimDate.getTime())) {
      setCreateError('Informe datas de início e término válidas.');
      return;
    }
    if (fimDate < inicioDate) {
      setCreateError('A data/hora de término deve ser maior ou igual à de início.');
      return;
    }
    if (isPresbiterioMode && escopoAtiv === 'LOCAL' && !igrejaAtivId) {
      setCreateError('Selecione uma igreja para a atividade local.');
      return;
    }
    createMut.mutate();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!icsUrl}
            onClick={handleCopyIcs}
            title={!icsUrl ? 'Selecione uma igreja para assinar o calendário local' : undefined}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 disabled:opacity-50"
          >
            <Copy className="h-4 w-4" />
            {copied
              ? 'Link .ics copiado!'
              : isPresbiterioMode
              ? 'Assinar Agenda do Presbitério (.ics)'
              : 'Assinar Calendário (.ics)'}
          </button>

          <label className="min-h-[44px] inline-flex items-center gap-2 text-xs sm:text-sm text-slate-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={incluirGrupos}
              onChange={(e) => setIncluirGrupos(e.target.checked)}
              className="rounded border-slate-300 text-primary focus:ring-primary"
            />
            Mostrar grupos recorrentes
          </label>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              setModalOpen(true);
            }}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-white"
          >
            <CalendarPlus className="h-4 w-4" /> Nova Atividade
          </button>
        )}
      </div>

      {icsFallbackOpen && icsUrl && (
        <div role="status" className="rounded-2xl bg-amber-50 border border-amber-200 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-amber-900">
              Não foi possível copiar automaticamente. Copie o link abaixo:
            </span>
            <button
              type="button"
              onClick={() => setIcsFallbackOpen(false)}
              className="min-h-[44px] px-2.5 text-xs font-medium text-amber-900 underline"
            >
              Fechar
            </button>
          </div>
          <input
            type="text"
            readOnly
            aria-label="Link do calendário .ics"
            value={icsUrl}
            onFocus={(e) => e.currentTarget.select()}
            className="w-full min-h-[44px] rounded-xl border border-amber-300 bg-white px-3 text-xs font-mono text-slate-800"
          />
        </div>
      )}

      <div className="rounded-2xl bg-white p-3 sm:p-4 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Período do calendário"
            value={modoPeriodo}
            onChange={(e) => setModoPeriodo(e.target.value as 'mes' | 'proximos_30d' | 'personalizado')}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-700"
          >
            <option value="mes">Por mês</option>
            <option value="proximos_30d">Próximos 30 dias (-7d a +30d)</option>
            <option value="personalizado">Período personalizado</option>
          </select>

          {modoPeriodo === 'mes' && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-label="Mês anterior"
                onClick={() => setMesReferencia((m) => shiftMonthISO(m, -1))}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <input
                type="month"
                aria-label="Mês de referência"
                value={mesReferencia}
                onChange={(e) => {
                  if (e.target.value) setMesReferencia(e.target.value);
                }}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-700"
              />
              <button
                type="button"
                aria-label="Próximo mês"
                onClick={() => setMesReferencia((m) => shiftMonthISO(m, 1))}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setMesReferencia(todayLocalISO().slice(0, 7))}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Hoje
              </button>
            </div>
          )}

          {modoPeriodo === 'personalizado' && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label="Data inicial"
                value={dataInicioCustom}
                onChange={(e) => setDataInicioCustom(e.target.value)}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-700"
              />
              <span className="text-xs text-slate-500">até</span>
              <input
                type="date"
                aria-label="Data final"
                value={dataFimCustom}
                onChange={(e) => setDataFimCustom(e.target.value)}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-700"
              />
            </div>
          )}
        </div>

        <span className="text-xs sm:text-sm font-medium text-slate-600 capitalize">
          {labelPeriodo}
        </span>
      </div>

      {isLoading ? (
        <LoadingState label="Carregando calendário..." />
      ) : isError ? (
        <ErrorState
          title="Não foi possível carregar o calendário."
          error={error}
          onRetry={() => void refetch()}
        />
      ) : (data?.data ?? []).length === 0 ? (
        <EmptyState
          title="Nenhuma atividade neste período."
          description="Altere o período selecionado ou cadastre uma nova atividade."
        />
      ) : (
        <div className="space-y-2">
          {(data?.data ?? []).map((item, idx) => {
            const canMutateAtiv =
              item.origem === 'ATIVIDADE' && canManage && (isGlobal || item.escopo === 'LOCAL');
            return (
              <div
                key={`${item.id}-${idx}`}
                className="rounded-2xl bg-white p-4 border border-slate-200 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-3 w-3 rounded-full shrink-0"
                      style={{ backgroundColor: item.cor_hex ?? '#1E3A8A' }}
                    />
                    <p className="font-medium text-slate-900 truncate">{item.titulo}</p>
                    {item.escopo === 'PRESBITERIO' && (
                      <Badge variant="primary" icon={<Globe className="h-3 w-3" />}>
                        Presbitério
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {item.inicio_em
                      ? new Date(item.inicio_em).toLocaleString('pt-BR', {
                          timeZone: SAO_PAULO_TIMEZONE,
                        })
                      : 'Recorrente'}
                    {item.local ? ` • ${item.local}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setViewItem(item)}
                    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                    aria-label={`Visualizar ${item.titulo}`}
                  >
                    <Eye className="h-4 w-4" />
                  </button>
                  {canMutateAtiv && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setEditAtiv({
                            id: item.id,
                            titulo: item.titulo,
                            inicio_em: item.inicio_em ? toLocalDateTimeInput(new Date(item.inicio_em)) : '',
                            fim_em: item.fim_em ? toLocalDateTimeInput(new Date(item.fim_em)) : '',
                            local: item.local ?? '',
                            descricao: item.descricao ?? '',
                          })
                        }
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                        aria-label={`Editar ${item.titulo}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteAtiv(item)}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 text-red-700"
                        aria-label={`Excluir ${item.titulo}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {canManage && (
        <section className="rounded-2xl bg-white p-4 border border-slate-200 space-y-3">
          <h3 className="font-semibold text-slate-900 text-sm">Categorias da Agenda</h3>
          <div className="flex gap-2">
            <label htmlFor="agenda-nova-cat" className="sr-only">
              Nova categoria de agenda
            </label>
            <input
              id="agenda-nova-cat"
              value={catNome}
              onChange={(e) => setCatNome(e.target.value)}
              placeholder="Nova categoria de agenda"
              className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <button
              type="button"
              disabled={!catNome.trim() || createCatMut.isPending}
              onClick={() => createCatMut.mutate()}
              className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium disabled:opacity-50"
            >
              Criar
            </button>
          </div>
          <ul className="divide-y divide-slate-100 text-sm">
            {(catsData?.data ?? []).map((c) => {
              const canMutateCat = isGlobal || c.escopo === 'LOCAL';
              return (
                <li key={c.id} className="py-2 flex items-center justify-between gap-2">
                  {editCat?.id === c.id ? (
                    <div className="flex flex-1 gap-2">
                      <label htmlFor={`edit-agenda-cat-${c.id}`} className="sr-only">
                        Nome da categoria
                      </label>
                      <input
                        id={`edit-agenda-cat-${c.id}`}
                        value={editCat.nome}
                        onChange={(e) => setEditCat({ ...editCat, nome: e.target.value })}
                        className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                      />
                      <button
                        type="button"
                        disabled={updateCatMut.isPending}
                        onClick={() => updateCatMut.mutate()}
                        className="min-h-[44px] px-3 rounded-xl bg-primary text-white text-xs disabled:opacity-60"
                      >
                        {updateCatMut.isPending ? 'Salvando...' : 'Salvar'}
                      </button>
                    </div>
                  ) : (
                    <>
                      <span>{c.nome}</span>
                      {canMutateCat ? (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            aria-label={`Editar categoria ${c.nome}`}
                            onClick={() => setEditCat({ id: c.id, nome: c.nome })}
                            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                          >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Excluir categoria ${c.nome}`}
                            onClick={() => setDeleteCat({ id: c.id, nome: c.nome })}
                            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 text-red-700"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                          <Lock className="h-3.5 w-3.5" /> Presbitério
                        </span>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Nova Atividade"
        disableEscape={createMut.isPending}
        closeOnBackdropClick={!createMut.isPending}
      >
        <form onSubmit={handleSubmit} className="space-y-3">
          {createError && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700"
            >
              {createError}
            </div>
          )}
          <FormField id="ativ-titulo" label="Título da atividade *" srOnlyLabel>
            <input
              required
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Título da atividade"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
          </FormField>
          {isPresbiterioMode && (
            <div className="space-y-2">
              <select
                aria-label="Escopo da atividade"
                value={escopoAtiv}
                onChange={(e) => setEscopoAtiv(e.target.value as 'PRESBITERIO' | 'LOCAL')}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm bg-white"
              >
                <option value="PRESBITERIO">Presbitério (Todas as igrejas)</option>
                <option value="LOCAL">Igreja Local específica</option>
              </select>
              {escopoAtiv === 'LOCAL' && (
                <select
                  required
                  aria-label="Igreja da atividade"
                  value={igrejaAtivId}
                  onChange={(e) => setIgrejaAtivId(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm bg-white"
                >
                  <option value="">Selecione a igreja...</option>
                  {(igrejasData?.data ?? []).map((ig) => (
                    <option key={ig.id} value={ig.id}>
                      {formatIgrejaSelectLabel(ig)}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
          <FormField id="ativ-inicio" label="Início *">
            <input
              type="datetime-local"
              value={inicio}
              onChange={(e) => {
                const val = e.target.value;
                setInicio(val);
                if (val && fim && new Date(val) > new Date(fim)) {
                  setFim(toLocalDateTimeInput(new Date(new Date(val).getTime() + 3600_000)));
                }
              }}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
          </FormField>
          <FormField id="ativ-fim" label="Término *">
            <input
              type="datetime-local"
              value={fim}
              onChange={(e) => setFim(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
          </FormField>
          <FormField id="ativ-descricao" label="Descrição (opcional)">
            <textarea
              rows={3}
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              placeholder="Detalhes da atividade (opcional)"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </FormField>
          <label className="min-h-[44px] flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={repetirEvento}
              onChange={(e) => setRepetirEvento(e.target.checked)}
              className="rounded border-slate-300 text-primary focus:ring-primary"
            />
            Repetir atividade (opcional)
          </label>
          {repetirEvento && (
            <RecorrenciaRruleBuilder
              idPrefix="ativ-rrule"
              state={rruleState}
              onChange={setRruleState}
            />
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={createMut.isPending}>
              Salvar
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(viewItem)}
        onClose={() => setViewItem(null)}
        title={viewItem?.titulo ?? 'Detalhes da atividade'}
      >
        {viewItem && (
          <div className="space-y-2 text-sm">
            <p><strong>Origem:</strong> {formatOrigemLabel(viewItem.origem)}</p>
            <p><strong>Escopo:</strong> {formatEnumLabel(ESCOPO_RECURSO_LABELS, viewItem.escopo)}</p>
            <p>
              <strong>Início:</strong>{' '}
              {viewItem.inicio_em
                ? new Date(viewItem.inicio_em).toLocaleString('pt-BR', {
                    timeZone: SAO_PAULO_TIMEZONE,
                  })
                : 'Recorrente'}
            </p>
            {viewItem.local && <p><strong>Local:</strong> {viewItem.local}</p>}
            <div className="flex justify-end pt-2">
              <Button variant="secondary" onClick={() => setViewItem(null)}>
                Fechar
              </Button>
            </div>
          </div>
        )}
      </ModalDialog>

      <ModalDialog
        open={Boolean(editAtiv)}
        onClose={() => setEditAtiv(null)}
        title="Editar Atividade"
        disableEscape={updateAtivMut.isPending}
        closeOnBackdropClick={!updateAtivMut.isPending}
      >
        {editAtiv && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateAtivMut.mutate();
            }}
            className="space-y-3"
          >
            <FormField id="edit-ativ-titulo" label="Título da atividade">
              <input
                required
                aria-label="Título da atividade"
                value={editAtiv.titulo}
                onChange={(e) => setEditAtiv({ ...editAtiv, titulo: e.target.value })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </FormField>
            <FormField id="edit-ativ-inicio" label="Início da atividade">
              <input
                type="datetime-local"
                aria-label="Início da atividade"
                value={editAtiv.inicio_em}
                onChange={(e) => setEditAtiv({ ...editAtiv, inicio_em: e.target.value })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </FormField>
            <FormField id="edit-ativ-fim" label="Término da atividade">
              <input
                type="datetime-local"
                aria-label="Término da atividade"
                value={editAtiv.fim_em}
                onChange={(e) => setEditAtiv({ ...editAtiv, fim_em: e.target.value })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </FormField>
            <FormField id="edit-ativ-local" label="Local da atividade">
              <input
                aria-label="Local da atividade"
                placeholder="Local (opcional)"
                value={editAtiv.local}
                onChange={(e) => setEditAtiv({ ...editAtiv, local: e.target.value })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </FormField>
            <FormField id="edit-ativ-descricao" label="Descrição da atividade">
              <textarea
                rows={2}
                aria-label="Descrição da atividade"
                placeholder="Descrição (opcional)"
                value={editAtiv.descricao}
                onChange={(e) => setEditAtiv({ ...editAtiv, descricao: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </FormField>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setEditAtiv(null)}>
                Cancelar
              </Button>
              <Button type="submit" variant="primary" disabled={updateAtivMut.isPending}>
                {updateAtivMut.isPending ? 'Salvando...' : 'Salvar'}
              </Button>
            </div>
          </form>
        )}
      </ModalDialog>

      <ConfirmDeleteModal
        open={Boolean(deleteAtiv)}
        title="Excluir atividade"
        description={`Deseja excluir a atividade "${deleteAtiv?.titulo ?? ''}"?`}
        isLoading={deleteAtivMut.isPending}
        onCancel={() => setDeleteAtiv(null)}
        onConfirm={() => deleteAtiv && deleteAtivMut.mutate(deleteAtiv.id)}
      />

      <ConfirmDeleteModal
        open={Boolean(deleteCat)}
        title="Excluir categoria"
        description={`Deseja excluir a categoria "${deleteCat?.nome ?? ''}"?`}
        isLoading={deleteCatMut.isPending}
        onCancel={() => setDeleteCat(null)}
        onConfirm={() => deleteCat && deleteCatMut.mutate(deleteCat.id)}
      />
    </div>
  );
}
