import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, Copy, Eye, Globe, Lock, Pencil, Trash2 } from 'lucide-react';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { useAuth } from '../../contexts/AuthContext';
import { API_BASE_URL, apiFetch } from '../../lib/api-client';
import { IgrejaResumo } from '../../types/auth';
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
  const [modalOpen, setModalOpen] = useState(false);
  const [titulo, setTitulo] = useState('');
  const [inicio, setInicio] = useState(() => toLocalDateTimeInput(new Date()));
  const [fim, setFim] = useState(() => toLocalDateTimeInput(new Date(Date.now() + 3600_000)));
  const [descricao, setDescricao] = useState('');
  const [repetirEvento, setRepetirEvento] = useState(false);
  const [rrule, setRrule] = useState('');
  const [escopoAtiv, setEscopoAtiv] = useState<'PRESBITERIO' | 'LOCAL'>('PRESBITERIO');
  const [igrejaAtivId, setIgrejaAtivId] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [viewItem, setViewItem] = useState<CalendarioItem | null>(null);
  const [editAtiv, setEditAtiv] = useState<{ id: string; titulo: string } | null>(null);
  const [deleteAtiv, setDeleteAtiv] = useState<CalendarioItem | null>(null);

  const [catNome, setCatNome] = useState('');
  const [editCat, setEditCat] = useState<{ id: string; nome: string } | null>(null);
  const [deleteCat, setDeleteCat] = useState<{ id: string; nome: string } | null>(null);

  const rangeStart = new Date(Date.now() - 7 * 86400_000).toISOString();
  const rangeEnd = new Date(Date.now() + 30 * 86400_000).toISOString();

  const { data, isLoading } = useQuery({
    queryKey: ['agenda', 'calendario', incluirGrupos],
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
        rrule: repetirEvento && rrule.trim() ? rrule.trim() : null,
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
      setRrule('');
      setCreateError(null);
      void qc.invalidateQueries({ queryKey: ['agenda', 'calendario'] });
    },
    onError: (err: Error) => {
      setCreateError(err.message || 'Erro ao criar atividade.');
    },
  });

  const updateAtivMut = useMutation({
    mutationFn: () => updateAtividade(editAtiv!.id, { titulo: editAtiv!.titulo }),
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

  const slug = contextoAtivo?.igreja_slug ?? 'igreja-01';
  const resolvedApiBase =
    API_BASE_URL.startsWith('/') && typeof window !== 'undefined'
      ? `${window.location.origin}${API_BASE_URL}`
      : API_BASE_URL;
  const icsUrl = `${resolvedApiBase}/public/${slug}/agenda.ics`;

  function handleCopyIcs() {
    void navigator.clipboard.writeText(icsUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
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
            onClick={handleCopyIcs}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700"
          >
            <Copy className="h-4 w-4" />
            {copied ? 'Link .ics copiado!' : 'Assinar Calendário (.ics)'}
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

      {isLoading ? (
        <p className="text-sm text-slate-500 py-8 text-center">Carregando calendário...</p>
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
                      <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-indigo-50 text-indigo-700 px-2 py-0.5 text-xs font-medium">
                        <Globe className="h-3 w-3" /> Presbitério
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {item.inicio_em ? new Date(item.inicio_em).toLocaleString('pt-BR') : 'Recorrente'}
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
                        onClick={() => setEditAtiv({ id: item.id, titulo: item.titulo })}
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
            <input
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
                      <input
                        value={editCat.nome}
                        onChange={(e) => setEditCat({ ...editCat, nome: e.target.value })}
                        className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => updateCatMut.mutate()}
                        className="min-h-[44px] px-3 rounded-xl bg-primary text-white text-xs"
                      >
                        Salvar
                      </button>
                    </div>
                  ) : (
                    <>
                      <span>{c.nome}</span>
                      {canMutateCat ? (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditCat({ id: c.id, nome: c.nome })}
                            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteCat({ id: c.id, nome: c.nome })}
                            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 text-red-700"
                          >
                            <Trash2 className="h-4 w-4" />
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

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-5 space-y-3"
          >
            <h3 className="font-semibold text-slate-900">Nova Atividade</h3>
            {createError && (
              <div
                role="alert"
                className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700"
              >
                {createError}
              </div>
            )}
            <input
              required
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Título da atividade"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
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
                        {ig.nome_igreja || ig.nome_juventude}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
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
            <input
              type="datetime-local"
              value={fim}
              onChange={(e) => setFim(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <div className="space-y-1">
              <label htmlFor="ativ-descricao" className="block text-xs font-medium text-slate-700">
                Descrição (opcional)
              </label>
              <textarea
                id="ativ-descricao"
                rows={3}
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
                placeholder="Detalhes da atividade (opcional)"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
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
              <input
                value={rrule}
                onChange={(e) => setRrule(e.target.value)}
                placeholder="Regra RRULE (ex: FREQ=WEEKLY;BYDAY=SA)"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            )}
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
                disabled={createMut.isPending}
                className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium"
              >
                Salvar
              </button>
            </div>
          </form>
        </div>
      )}

      {viewItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" onClick={() => setViewItem(null)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-5 space-y-2 text-sm" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold text-slate-900 text-base">{viewItem.titulo}</h3>
            <p><strong>Origem:</strong> {formatOrigemLabel(viewItem.origem)}</p>
            <p><strong>Escopo:</strong> {viewItem.escopo}</p>
            <p><strong>Início:</strong> {viewItem.inicio_em ? new Date(viewItem.inicio_em).toLocaleString('pt-BR') : 'Recorrente'}</p>
            {viewItem.local && <p><strong>Local:</strong> {viewItem.local}</p>}
            <div className="flex justify-end pt-2">
              <button type="button" onClick={() => setViewItem(null)} className="min-h-[44px] px-4 rounded-xl border border-slate-300">
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {editAtiv && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateAtivMut.mutate();
            }}
            className="w-full max-w-md rounded-2xl bg-white p-5 space-y-3"
          >
            <h3 className="font-semibold text-slate-900">Editar Atividade</h3>
            <input
              required
              value={editAtiv.titulo}
              onChange={(e) => setEditAtiv({ ...editAtiv, titulo: e.target.value })}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditAtiv(null)} className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm">
                Cancelar
              </button>
              <button type="submit" className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium">
                Salvar
              </button>
            </div>
          </form>
        </div>
      )}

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
