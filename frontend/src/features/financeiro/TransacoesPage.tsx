import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Filter, Plus, ArrowLeftRight, Upload, Trash2, CheckCircle2, Eye, Pencil } from 'lucide-react';
import { ChangeEvent, useRef, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { DrawerDialog } from '../../components/ui/DrawerDialog';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { FormField } from '../../components/ui/FormField';
import { ModalDialog } from '../../components/ui/ModalDialog';
import {
  formatEnumLabel,
  STATUS_TRANSACAO_LABELS,
  TIPO_TRANSACAO_LABELS,
} from '../../lib/enum-labels';
import { formatDateOnlyPtBr, todayLocalISO } from '../../lib/formatDate';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { financeiroApi, TransacaoFinanceira } from './financeiroApi';
import { formatBRL } from './formatBRL';

export function TransacoesPage() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const debouncedQ = useDebouncedValue(q, 300);
  const [tipoFiltro, setTipoFiltro] = useState<string>('');
  const [statusFiltro, setStatusFiltro] = useState<string>('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(50);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [viewItem, setViewItem] = useState<TransacaoFinanceira | null>(null);
  const [editingItem, setEditingItem] = useState<{
    id: string;
    tipo: TransacaoFinanceira['tipo'];
    descricao: string;
    valor: string;
    data_vencimento: string;
    status: 'PAGO' | 'PENDENTE';
    conta_id: string;
    categoria_id: string;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TransacaoFinanceira | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [modalTipo, setModalTipo] = useState<'RECEITA' | 'DESPESA' | null>(null);
  const [modalTransf, setModalTransf] = useState(false);
  const [modalImport, setModalImport] = useState(false);

  // Form estados
  const [desc, setDesc] = useState('');
  const [valor, setValor] = useState('');
  const [dataVenc, setDataVenc] = useState(() => todayLocalISO());
  const [statusForm, setStatusForm] = useState<'PAGO' | 'PENDENTE'>('PAGO');
  const [contaId, setContaId] = useState('');
  const [categoriaId, setCategoriaId] = useState('');

  // Transferência
  const [contaOrig, setContaOrig] = useState('');
  const [contaDest, setContaDest] = useState('');
  const [transfValor, setTransfValor] = useState('');

  // Importação
  const [importFormato, setImportFormato] = useState<'CSV' | 'OFX'>('CSV');
  const [importContaId, setImportContaId] = useState('');
  const [importConteudo, setImportConteudo] = useState('');
  const [importPreview, setImportPreview] = useState<Array<{ linha: number; data: string; descricao: string; valor: number; tipo: string; duplicada: boolean }> | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importLoading, setImportLoading] = useState(false);
  const importSubmittingRef = useRef(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const params = new URLSearchParams({ page: String(page), per_page: String(perPage) });
  if (debouncedQ.trim()) params.set('q', debouncedQ.trim());
  if (tipoFiltro) params.set('tipos', tipoFiltro);
  if (statusFiltro) params.set('status', statusFiltro);

  const transacoesQuery = useQuery({
    queryKey: ['financeiro', 'transacoes', page, perPage, debouncedQ, tipoFiltro, statusFiltro],
    queryFn: () => financeiroApi.listTransacoes(params),
  });
  const contasQuery = useQuery({ queryKey: ['financeiro', 'contas'], queryFn: financeiroApi.listContas });
  const catsQuery = useQuery({ queryKey: ['financeiro', 'categorias'], queryFn: financeiroApi.listCategorias });

  const createMut = useMutation({
    mutationFn: (payload: Record<string, unknown>) => financeiroApi.createTransacao(payload),
    onSuccess: () => {
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ['financeiro'] });
      setModalTipo(null);
      setDesc('');
      setValor('');
      setContaId('');
      setCategoriaId('');
      setStatusForm('PAGO');
      setDataVenc(todayLocalISO());
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao salvar transação.'),
  });

  function openTransacaoModal(tipo: 'RECEITA' | 'DESPESA') {
    setActionError(null);
    setModalTipo(tipo);
    setDesc('');
    setValor('');
    setDataVenc(todayLocalISO());
    setStatusForm('PAGO');
    setContaId('');
    setCategoriaId('');
  }

  function switchModalTipo(nextTipo: 'RECEITA' | 'DESPESA') {
    setModalTipo(nextTipo);
    setCategoriaId('');
  }

  async function handleImportFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    try {
      const content = await file.text();
      if (file.name.toLowerCase().endsWith('.ofx')) {
        setImportFormato('OFX');
      } else if (file.name.toLowerCase().endsWith('.csv')) {
        setImportFormato('CSV');
      }
      setImportConteudo(content);
      setImportPreview(null);
    } catch {
      setImportError('Não foi possível ler o arquivo selecionado.');
    } finally {
      e.target.value = '';
    }
  }

  const transfMut = useMutation({
    mutationFn: financeiroApi.createTransferencia,
    onSuccess: () => {
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ['financeiro'] });
      setModalTransf(false);
      setTransfValor('');
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao realizar transferência.'),
  });

  const batchMut = useMutation({
    mutationFn: financeiroApi.batchStatus,
    onSuccess: () => {
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ['financeiro'] });
      setSelectedIds([]);
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao atualizar transações em lote.'),
  });

  const updateMut = useMutation({
    mutationFn: () =>
      financeiroApi.updateTransacao(editingItem!.id, {
        descricao: editingItem!.descricao,
        valor: Number(editingItem!.valor),
        data_competencia: editingItem!.data_vencimento,
        data_vencimento: editingItem!.data_vencimento,
        data_pagamento: editingItem!.status === 'PAGO' ? editingItem!.data_vencimento : null,
        status: editingItem!.status,
        conta_id: editingItem!.conta_id || null,
        categoria_id: editingItem!.categoria_id || null,
      }),
    onSuccess: () => {
      setActionError(null);
      setEditingItem(null);
      void qc.invalidateQueries({ queryKey: ['financeiro'] });
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao atualizar transação.'),
  });

  const deleteMut = useMutation({
    mutationFn: financeiroApi.deleteTransacao,
    onSuccess: () => {
      setActionError(null);
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['financeiro'] });
    },
    onError: (err: Error) => {
      setDeleteTarget(null);
      setActionError(err.message || 'Erro ao excluir transação.');
    },
  });

  const items = transacoesQuery.data?.data ?? [];
  const resumo = transacoesQuery.data?.resumo;
  const meta = transacoesQuery.data?.meta;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const activeFiltersCount = [q, tipoFiltro, statusFiltro].filter(Boolean).length;

  return (
    <div className="space-y-4">
      {/* Barra de previsão */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-white p-3 border border-slate-200">
          <p className="text-xs text-slate-500">Total recebido</p>
          <p className="text-base font-bold text-emerald-700">{formatBRL(resumo?.total_recebido)}</p>
        </div>
        <div className="rounded-xl bg-white p-3 border border-slate-200">
          <p className="text-xs text-slate-500">Total pago</p>
          <p className="text-base font-bold text-rose-700">{formatBRL(resumo?.total_pago)}</p>
        </div>
        <div className="rounded-xl bg-white p-3 border border-slate-200">
          <p className="text-xs text-slate-500">A receber</p>
          <p className="text-base font-bold text-slate-900">{formatBRL(resumo?.a_receber)}</p>
        </div>
        <div className="rounded-xl bg-white p-3 border border-slate-200">
          <p className="text-xs text-slate-500">A pagar</p>
          <p className="text-base font-bold text-slate-900">{formatBRL(resumo?.a_pagar)}</p>
        </div>
      </div>

      {/* Ações + Filtros */}
      <div className="rounded-2xl bg-white p-4 border border-slate-200 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => openTransacaoModal('RECEITA')}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-sm font-medium text-white"
            >
              <Plus className="h-4 w-4" /> Adicionar receita
            </button>
            <button
              type="button"
              onClick={() => openTransacaoModal('DESPESA')}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 text-sm font-medium text-white"
            >
              <Plus className="h-4 w-4" /> Adicionar despesa
            </button>
            <button
              type="button"
              onClick={() => {
                setActionError(null);
                setModalTransf(true);
              }}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 text-sm font-medium text-slate-700"
            >
              <ArrowLeftRight className="h-4 w-4" /> Transferência
            </button>
            <button
              type="button"
              onClick={() => {
                setImportError(null);
                setModalImport(true);
              }}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 text-sm font-medium text-slate-700"
            >
              <Upload className="h-4 w-4" /> Importar
            </button>
          </div>

          <button
            type="button"
            aria-expanded={drawerOpen}
            aria-haspopup="dialog"
            onClick={() => setDrawerOpen(true)}
            className="md:hidden min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 text-sm font-medium text-slate-700"
          >
            <Filter className="h-4 w-4" aria-hidden="true" /> Filtros ({activeFiltersCount})
          </button>
        </div>

        {/* Filtros Desktop */}
        <div className="hidden md:grid md:grid-cols-4 gap-2">
          <input
            type="text"
            aria-label="Pesquisar descrição"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
              setSelectedIds([]);
            }}
            placeholder="Pesquisar descrição..."
            className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
          />
          <select
            aria-label="Filtrar por tipo de transação"
            value={tipoFiltro}
            onChange={(e) => {
              setTipoFiltro(e.target.value);
              setPage(1);
              setSelectedIds([]);
            }}
            className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
          >
            <option value="">Todos os tipos</option>
            <option value="RECEITA">Receita</option>
            <option value="DESPESA">Despesa</option>
            <option value="TRANSF_ENVIADA">Transf. Enviada</option>
            <option value="TRANSF_RECEBIDA">Transf. Recebida</option>
          </select>
          <select
            aria-label="Filtrar por status da transação"
            value={statusFiltro}
            onChange={(e) => {
              setStatusFiltro(e.target.value);
              setPage(1);
              setSelectedIds([]);
            }}
            className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
          >
            <option value="">Todos os status</option>
            <option value="PAGO">Pago</option>
            <option value="PENDENTE">Pendente</option>
          </select>
          <select
            aria-label="Transações por página"
            value={perPage}
            onChange={(e) => {
              setPerPage(Number(e.target.value));
              setPage(1);
              setSelectedIds([]);
            }}
            className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
          >
            {[10, 20, 50, 100, 200].map((n) => (
              <option key={n} value={n}>
                {n} por página
              </option>
            ))}
          </select>
        </div>

        {actionError && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {actionError}
          </div>
        )}

        {transacoesQuery.isLoading ? (
          <LoadingState label="Carregando transações..." compact />
        ) : transacoesQuery.isError ? (
          <ErrorState
            compact
            title="Não foi possível carregar as transações."
            error={transacoesQuery.error}
            onRetry={() => void transacoesQuery.refetch()}
          />
        ) : items.length === 0 ? (
          <EmptyState
            compact
            title="Nenhuma transação encontrada."
            description="Ajuste os filtros ou registre uma nova receita ou despesa."
          />
        ) : (
        <>
        {/* Tabela Desktop */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                <th className="py-2 pr-2 w-8"></th>
                <th className="py-2 pr-3">Vencimento</th>
                <th className="py-2 pr-3">Descrição</th>
                <th className="py-2 pr-3">Conta</th>
                <th className="py-2 pr-3">Categoria</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3 text-right">Valor</th>
                <th className="py-2 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((t: TransacaoFinanceira) => (
                <tr key={t.id}>
                  <td className="py-2.5 pr-2">
                    <input
                      type="checkbox"
                      aria-label={`Selecionar ${t.descricao}`}
                      checked={selectedIds.includes(t.id)}
                      onChange={() => toggleSelect(t.id)}
                      className="h-4 w-4"
                    />
                  </td>
                  <td className="py-2.5 pr-3 text-slate-600">{formatDateOnlyPtBr(t.data_vencimento)}</td>
                  <td className="py-2.5 pr-3 font-medium text-slate-900">{t.descricao}</td>
                  <td className="py-2.5 pr-3 text-slate-600">{t.conta_nome ?? 'Sem conta'}</td>
                  <td className="py-2.5 pr-3 text-slate-600">{t.categoria_nome ?? 'Não classificado'}</td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        t.status === 'PAGO'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {formatEnumLabel(STATUS_TRANSACAO_LABELS, t.status)}
                    </span>
                  </td>
                  <td
                    className={`py-2.5 pr-3 text-right font-semibold ${
                      t.tipo === 'RECEITA' || t.tipo === 'TRANSF_RECEBIDA'
                        ? 'text-emerald-700'
                        : 'text-rose-700'
                    }`}
                  >
                    {formatBRL(t.valor)}
                  </td>
                  <td className="py-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setViewItem(t)}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-500 hover:text-primary"
                        aria-label="Visualizar"
                        title="Visualizar"
                      >
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setEditingItem({
                            id: t.id,
                            tipo: t.tipo,
                            descricao: t.descricao,
                            valor: String(t.valor),
                            data_vencimento: t.data_vencimento.slice(0, 10),
                            status: t.status === 'PAGO' ? 'PAGO' : 'PENDENTE',
                            conta_id: t.conta_id ?? '',
                            categoria_id: t.categoria_id ?? '',
                          })
                        }
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-500 hover:text-primary"
                        aria-label="Editar"
                        title="Editar"
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(t)}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-500 hover:text-rose-600"
                        aria-label="Excluir"
                        title="Excluir"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Cards Mobile (< 768px) */}
        <div className="md:hidden space-y-2">
          {items.map((t: TransacaoFinanceira) => {
            const expanded = expandedId === t.id;
            const canEditTx = t.tipo === 'RECEITA' || t.tipo === 'DESPESA';
            return (
              <div key={t.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      aria-label={`Selecionar ${t.descricao}`}
                      checked={selectedIds.includes(t.id)}
                      onChange={() => toggleSelect(t.id)}
                      className="mt-2 h-5 w-5 shrink-0"
                    />
                    <button
                      type="button"
                      aria-expanded={expanded}
                      aria-controls={`tx-mobile-panel-${t.id}`}
                      onClick={() => setExpandedId(expanded ? null : t.id)}
                      className="min-h-[44px] text-left flex-1 min-w-0"
                    >
                      <p className="text-sm font-semibold text-slate-900 truncate">{t.descricao}</p>
                      <p className="text-xs text-slate-500">{formatDateOnlyPtBr(t.data_vencimento)}</p>
                    </button>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`text-sm font-bold ${
                        t.tipo === 'RECEITA' || t.tipo === 'TRANSF_RECEBIDA'
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {formatBRL(t.valor)}
                    </p>
                    <span className="text-[11px] font-medium text-slate-600">
                      {formatEnumLabel(STATUS_TRANSACAO_LABELS, t.status)}
                    </span>
                  </div>
                </div>
                {expanded && (
                  <div id={`tx-mobile-panel-${t.id}`} className="pt-2 border-t border-slate-100 text-xs text-slate-600 space-y-2">
                    <p>
                      {t.conta_nome ?? 'Sem conta'} · {t.categoria_nome ?? 'Sem categoria'}
                    </p>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setViewItem(t)}
                        className="min-h-[44px] inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 font-medium text-slate-700"
                      >
                        <Eye className="h-3.5 w-3.5" /> Visualizar
                      </button>
                      {canEditTx && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditingItem({
                              id: t.id,
                              tipo: t.tipo,
                              descricao: t.descricao,
                              valor: String(t.valor),
                              data_vencimento: t.data_vencimento.slice(0, 10),
                              status: t.status === 'PAGO' ? 'PAGO' : 'PENDENTE',
                              conta_id: t.conta_id ?? '',
                              categoria_id: t.categoria_id ?? '',
                            })
                          }
                          className="min-h-[44px] inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 font-medium text-slate-700"
                        >
                          <Pencil className="h-3.5 w-3.5" /> Editar
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(t)}
                        className="min-h-[44px] inline-flex items-center gap-1 rounded-xl border border-rose-200 px-3 text-rose-600 font-medium"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Excluir
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        </>
        )}

        {/* Paginação */}
        {meta && (
          <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
            <span>
              Página {meta.page} de {meta.total_pages} ({meta.total} registros)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => {
                  setPage((p) => p - 1);
                  setSelectedIds([]);
                }}
                className="min-h-[44px] rounded-xl border border-slate-200 px-3 disabled:opacity-40"
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={page >= meta.total_pages}
                onClick={() => {
                  setPage((p) => p + 1);
                  setSelectedIds([]);
                }}
                className="min-h-[44px] rounded-xl border border-slate-200 px-3 disabled:opacity-40"
              >
                Próxima
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Barra Flutuante de Ações em Lote */}
      {selectedIds.length > 0 && (
        <div
          data-sticky-action-bar="true"
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-6 left-1/2 -translate-x-1/2 z-30 rounded-2xl bg-white border-2 border-primary text-slate-900 px-4 py-2.5 shadow-xl flex items-center gap-3"
        >
          <span className="text-xs font-semibold">{selectedIds.length} selecionadas</span>
          <Button
            variant="success"
            size="sm"
            disabled={batchMut.isPending}
            onClick={() =>
              batchMut.mutate({
                ids: selectedIds,
                status: 'PAGO',
                data_pagamento: todayLocalISO(),
              })
            }
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> {batchMut.isPending ? 'Atualizando...' : 'Marcar como Pago'}
          </Button>
        </div>
      )}

      {/* Drawer Filtros Mobile */}
      <DrawerDialog
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Filtros"
        placement="bottom"
        closeLabel="Fechar filtros"
      >
        <FormField id="tx-mobile-q" label="Pesquisar" srOnlyLabel>
          <input
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
              setSelectedIds([]);
            }}
            placeholder="Pesquisar..."
            className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
          />
        </FormField>
        <select
          aria-label="Tipo de transação (filtro mobile)"
          value={tipoFiltro}
          onChange={(e) => {
            setTipoFiltro(e.target.value);
            setPage(1);
            setSelectedIds([]);
          }}
          className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
        >
          <option value="">Todos os tipos</option>
          <option value="RECEITA">Receita</option>
          <option value="DESPESA">Despesa</option>
          <option value="TRANSF_ENVIADA">Transf. Enviada</option>
          <option value="TRANSF_RECEBIDA">Transf. Recebida</option>
        </select>
        <select
          aria-label="Status da transação (filtro mobile)"
          value={statusFiltro}
          onChange={(e) => {
            setStatusFiltro(e.target.value);
            setPage(1);
            setSelectedIds([]);
          }}
          className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
        >
          <option value="">Todos os status</option>
          <option value="PAGO">Pago</option>
          <option value="PENDENTE">Pendente</option>
        </select>
      </DrawerDialog>

      {/* Modal Receita / Despesa */}
      <ModalDialog
        open={Boolean(modalTipo)}
        onClose={() => setModalTipo(null)}
        title={`Nova ${modalTipo === 'RECEITA' ? 'Receita' : 'Despesa'}`}
        disableEscape={createMut.isPending}
        closeOnBackdropClick={!createMut.isPending}
        headerActions={
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => switchModalTipo('RECEITA')}
              className={`min-h-[44px] px-3 rounded-xl text-xs font-medium ${
                modalTipo === 'RECEITA'
                  ? 'bg-emerald-600 text-white'
                  : 'border border-slate-200 text-slate-700'
              }`}
            >
              Receita
            </button>
            <button
              type="button"
              onClick={() => switchModalTipo('DESPESA')}
              className={`min-h-[44px] px-3 rounded-xl text-xs font-medium ${
                modalTipo === 'DESPESA'
                  ? 'bg-rose-600 text-white'
                  : 'border border-slate-200 text-slate-700'
              }`}
            >
              Despesa
            </button>
          </div>
        }
      >
        {modalTipo && (
          <div className="space-y-3">
            <FormField id="tx-create-desc" label="Descrição" srOnlyLabel>
              <input
                type="text"
                placeholder="Descrição"
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
              />
            </FormField>
            <FormField id="tx-create-valor" label="Valor (R$)" srOnlyLabel>
              <input
                type="number"
                step="0.01"
                inputMode="decimal"
                placeholder="Valor (R$)"
                value={valor}
                onChange={(e) => setValor(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
              />
            </FormField>
            <FormField id="tx-create-venc" label="Data de vencimento" srOnlyLabel>
              <input
                type="date"
                aria-label="Data de vencimento"
                value={dataVenc}
                onChange={(e) => setDataVenc(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
              />
            </FormField>
            <select
              aria-label="Status do lançamento"
              value={statusForm}
              onChange={(e) => setStatusForm(e.target.value as 'PAGO' | 'PENDENTE')}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
            >
              <option value="PAGO">Pago</option>
              <option value="PENDENTE">Pendente</option>
            </select>
            <select
              aria-label="Conta do lançamento"
              value={contaId}
              onChange={(e) => setContaId(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
            >
              <option value="">Sem conta</option>
              {(contasQuery.data?.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.nome}</option>
              ))}
            </select>
            <select
              aria-label="Categoria do lançamento"
              value={categoriaId}
              onChange={(e) => setCategoriaId(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
            >
              <option value="">Sem categoria</option>
              {(catsQuery.data?.data ?? [])
                .filter((c) => c.tipo === modalTipo)
                .map((c) => (
                  <option key={c.id} value={c.id}>{c.nome}</option>
                ))}
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setModalTipo(null)}>
                Cancelar
              </Button>
              <Button
                variant="primary"
                disabled={createMut.isPending}
                onClick={() => {
                  const categoriaValida =
                    categoriaId &&
                    (catsQuery.data?.data ?? []).some(
                      (c) => c.id === categoriaId && c.tipo === modalTipo
                    )
                      ? categoriaId
                      : null;
                  createMut.mutate({
                    tipo: modalTipo,
                    status: statusForm,
                    descricao: desc,
                    valor: Number(valor),
                    data_competencia: dataVenc,
                    data_vencimento: dataVenc,
                    data_pagamento: statusForm === 'PAGO' ? dataVenc : null,
                    conta_id: contaId || null,
                    categoria_id: categoriaValida,
                  });
                }}
              >
                {createMut.isPending ? 'Salvando...' : 'Salvar'}
              </Button>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Modal Transferência */}
      <ModalDialog
        open={modalTransf}
        onClose={() => setModalTransf(false)}
        title="Transferência entre Contas"
        disableEscape={transfMut.isPending}
        closeOnBackdropClick={!transfMut.isPending}
      >
        <div className="space-y-3">
          <FormField id="tx-transf-orig" label="Conta de origem" srOnlyLabel>
            <select
              value={contaOrig}
              onChange={(e) => setContaOrig(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
            >
              <option value="">Conta de origem</option>
              {(contasQuery.data?.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.nome}</option>
              ))}
            </select>
          </FormField>
          <FormField id="tx-transf-dest" label="Conta de destino" srOnlyLabel>
            <select
              value={contaDest}
              onChange={(e) => setContaDest(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
            >
              <option value="">Conta de destino</option>
              {(contasQuery.data?.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.nome}</option>
              ))}
            </select>
          </FormField>
          <FormField id="tx-transf-valor" label="Valor da transferência (R$)" srOnlyLabel>
            <input
              type="number"
              step="0.01"
              inputMode="decimal"
              placeholder="Valor (R$)"
              value={transfValor}
              onChange={(e) => setTransfValor(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalTransf(false)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              disabled={transfMut.isPending}
              onClick={() =>
                transfMut.mutate({
                  conta_origem_id: contaOrig,
                  conta_destino_id: contaDest,
                  valor: Number(transfValor),
                  data_transferencia: todayLocalISO(),
                  descricao: 'Transferência entre contas',
                })
              }
            >
              {transfMut.isPending ? 'Transferindo...' : 'Transferir'}
            </Button>
          </div>
        </div>
      </ModalDialog>

      {/* Modal Importação OFX/CSV */}
      <ModalDialog
        open={modalImport}
        onClose={() => {
          setModalImport(false);
          setImportPreview(null);
          setImportError(null);
          setImportContaId('');
        }}
        title="Importar Extrato (CSV / OFX)"
        maxWidthClass="max-w-lg"
        disableEscape={importLoading}
        closeOnBackdropClick={!importLoading}
      >
        <div className="space-y-3">
          <select
            aria-label="Formato do extrato"
            value={importFormato}
            onChange={(e) => {
              setImportFormato(e.target.value as 'CSV' | 'OFX');
              setImportPreview(null);
            }}
            className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
          >
            <option value="CSV">CSV (data;descricao;valor;tipo)</option>
            <option value="OFX">OFX</option>
          </select>
          <select
            aria-label="Conta de destino da importação"
            value={importContaId}
            onChange={(e) => setImportContaId(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
          >
            <option value="">Sem conta vinculada</option>
            {(contasQuery.data?.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>{c.nome}</option>
            ))}
          </select>
          <div>
            <label htmlFor="financeiro-import-file" className="block text-xs font-medium text-slate-700 mb-1">
              Selecionar arquivo (.csv ou .ofx)
            </label>
            <input
              id="financeiro-import-file"
              type="file"
              accept=".csv,.ofx,text/csv,application/x-ofx,text/plain"
              onChange={(e) => void handleImportFileChange(e)}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 py-2 text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-xs file:font-medium"
            />
          </div>
          <FormField id="financeiro-import-conteudo" label="Conteúdo CSV ou OFX" srOnlyLabel>
            <textarea
              rows={5}
              value={importConteudo}
              onChange={(e) => {
                setImportConteudo(e.target.value);
                setImportPreview(null);
              }}
              placeholder="Ou cole o conteúdo do arquivo CSV ou OFX..."
              className="w-full rounded-xl border border-slate-200 p-3 text-xs font-mono"
            />
          </FormField>
          {importPreview && (
            <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-xl p-2 text-xs space-y-1">
              {importPreview.map((p) => (
                <div key={p.linha} className="flex justify-between">
                  <span>{formatDateOnlyPtBr(p.data)} · {p.descricao}</span>
                  <span className={p.duplicada ? 'text-amber-600' : 'text-emerald-700'}>
                    {formatBRL(p.valor)} {p.duplicada ? '(Duplicada)' : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
          {importError && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {importError}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setModalImport(false);
                setImportPreview(null);
                setImportError(null);
                setImportContaId('');
              }}
            >
              Fechar
            </Button>
            <Button
              variant="primary"
              disabled={importLoading || !importConteudo.trim()}
              onClick={async () => {
                if (importSubmittingRef.current) return;
                importSubmittingRef.current = true;
                setImportError(null);
                setImportLoading(true);
                try {
                  const res = await financeiroApi.importarTransacoes({
                    formato: importFormato,
                    conteudo: importConteudo,
                    conta_id: importContaId || null,
                    confirmar: Boolean(importPreview),
                  });
                  if (!res.data.confirmado) {
                    setImportPreview(res.data.itens);
                  } else {
                    void qc.invalidateQueries({ queryKey: ['financeiro'] });
                    setModalImport(false);
                    setImportPreview(null);
                    setImportConteudo('');
                    setImportContaId('');
                  }
                } catch (err) {
                  setImportError(
                    err instanceof Error ? err.message : 'Erro ao importar extrato.'
                  );
                } finally {
                  importSubmittingRef.current = false;
                  setImportLoading(false);
                }
              }}
            >
              {importLoading
                ? 'Processando...'
                : importPreview
                ? 'Confirmar Importação'
                : 'Pré-visualizar'}
            </Button>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog
        open={Boolean(viewItem)}
        onClose={() => setViewItem(null)}
        title={viewItem?.descricao ?? 'Detalhes da transação'}
      >
        {viewItem && (
          <div className="space-y-2 text-sm">
            <p><strong>Tipo:</strong> {formatEnumLabel(TIPO_TRANSACAO_LABELS, viewItem.tipo)}</p>
            <p><strong>Valor:</strong> {formatBRL(viewItem.valor)}</p>
            <p><strong>Vencimento:</strong> {formatDateOnlyPtBr(viewItem.data_vencimento)}</p>
            <p><strong>Status:</strong> {formatEnumLabel(STATUS_TRANSACAO_LABELS, viewItem.status)}</p>
            <p><strong>Conta:</strong> {viewItem.conta_nome ?? '—'}</p>
            <p><strong>Categoria:</strong> {viewItem.categoria_nome ?? '—'}</p>
            <div className="flex justify-end pt-2">
              <Button variant="secondary" onClick={() => setViewItem(null)}>
                Fechar
              </Button>
            </div>
          </div>
        )}
      </ModalDialog>

      <ModalDialog
        open={Boolean(editingItem)}
        onClose={() => setEditingItem(null)}
        title="Editar Transação"
        disableEscape={updateMut.isPending}
        closeOnBackdropClick={!updateMut.isPending}
      >
        {editingItem && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateMut.mutate();
            }}
            className="space-y-3"
          >
            <FormField id="tx-edit-desc" label="Descrição *">
              <input
                required
                value={editingItem.descricao}
                onChange={(e) => setEditingItem({ ...editingItem, descricao: e.target.value })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </FormField>
            <FormField id="tx-edit-valor" label="Valor (R$) *">
              <input
                required
                type="number"
                step="0.01"
                inputMode="decimal"
                value={editingItem.valor}
                onChange={(e) => setEditingItem({ ...editingItem, valor: e.target.value })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </FormField>
            <FormField id="tx-edit-venc" label="Vencimento da transação *">
              <input
                required
                type="date"
                aria-label="Vencimento da transação"
                value={editingItem.data_vencimento}
                onChange={(e) => setEditingItem({ ...editingItem, data_vencimento: e.target.value })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </FormField>
            <select
              aria-label="Status da transação"
              value={editingItem.status}
              onChange={(e) =>
                setEditingItem({ ...editingItem, status: e.target.value as 'PAGO' | 'PENDENTE' })
              }
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            >
              <option value="PAGO">Pago</option>
              <option value="PENDENTE">Pendente</option>
            </select>
            <select
              aria-label="Conta da transação"
              value={editingItem.conta_id}
              onChange={(e) => setEditingItem({ ...editingItem, conta_id: e.target.value })}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            >
              <option value="">Sem conta</option>
              {(contasQuery.data?.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.nome}</option>
              ))}
            </select>
            <select
              aria-label="Categoria da transação"
              value={editingItem.categoria_id}
              onChange={(e) => setEditingItem({ ...editingItem, categoria_id: e.target.value })}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            >
              <option value="">Sem categoria</option>
              {(catsQuery.data?.data ?? [])
                .filter((c) => c.tipo === editingItem.tipo)
                .map((c) => (
                  <option key={c.id} value={c.id}>{c.nome}</option>
                ))}
            </select>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setEditingItem(null)}>
                Cancelar
              </Button>
              <Button type="submit" variant="primary" disabled={updateMut.isPending}>
                {updateMut.isPending ? 'Salvando...' : 'Salvar'}
              </Button>
            </div>
          </form>
        )}
      </ModalDialog>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Excluir transação"
        description={`Deseja excluir a transação "${deleteTarget?.descricao ?? ''}"?`}
        isLoading={deleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}
