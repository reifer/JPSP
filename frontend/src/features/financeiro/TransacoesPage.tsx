import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Filter, Plus, ArrowLeftRight, Upload, Trash2, CheckCircle2, X, Eye, Pencil } from 'lucide-react';
import { useState } from 'react';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { formatDateOnlyPtBr, todayLocalISO } from '../../lib/formatDate';
import { financeiroApi, TransacaoFinanceira } from './financeiroApi';
import { formatBRL } from './formatBRL';

export function TransacoesPage() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [tipoFiltro, setTipoFiltro] = useState<string>('');
  const [statusFiltro, setStatusFiltro] = useState<string>('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(50);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [viewItem, setViewItem] = useState<TransacaoFinanceira | null>(null);
  const [editingItem, setEditingItem] = useState<{
    id: string;
    descricao: string;
    valor: string;
    status: 'PAGO' | 'PENDENTE';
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
  const [importConteudo, setImportConteudo] = useState('');
  const [importPreview, setImportPreview] = useState<Array<{ linha: number; data: string; descricao: string; valor: number; tipo: string; duplicada: boolean }> | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importLoading, setImportLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const params = new URLSearchParams({ page: String(page), per_page: String(perPage) });
  if (q.trim()) params.set('q', q.trim());
  if (tipoFiltro) params.set('tipos', tipoFiltro);
  if (statusFiltro) params.set('status', statusFiltro);

  const transacoesQuery = useQuery({
    queryKey: ['financeiro', 'transacoes', page, perPage, q, tipoFiltro, statusFiltro],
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
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao salvar transação.'),
  });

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
        status: editingItem!.status,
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
              onClick={() => setModalTipo('RECEITA')}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-sm font-medium text-white"
            >
              <Plus className="h-4 w-4" /> Adicionar receita
            </button>
            <button
              type="button"
              onClick={() => setModalTipo('DESPESA')}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 text-sm font-medium text-white"
            >
              <Plus className="h-4 w-4" /> Adicionar despesa
            </button>
            <button
              type="button"
              onClick={() => setModalTransf(true)}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 text-sm font-medium text-slate-700"
            >
              <ArrowLeftRight className="h-4 w-4" /> Transferência
            </button>
            <button
              type="button"
              onClick={() => setModalImport(true)}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 text-sm font-medium text-slate-700"
            >
              <Upload className="h-4 w-4" /> Importar
            </button>
          </div>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="md:hidden min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 text-sm font-medium text-slate-700"
          >
            <Filter className="h-4 w-4" /> Filtros ({activeFiltersCount})
          </button>
        </div>

        {/* Filtros Desktop */}
        <div className="hidden md:grid md:grid-cols-4 gap-2">
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Pesquisar descrição..."
            className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
          />
          <select
            value={tipoFiltro}
            onChange={(e) => setTipoFiltro(e.target.value)}
            className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
          >
            <option value="">Todos os tipos</option>
            <option value="RECEITA">Receita</option>
            <option value="DESPESA">Despesa</option>
            <option value="TRANSF_ENVIADA">Transf. Enviada</option>
            <option value="TRANSF_RECEBIDA">Transf. Recebida</option>
          </select>
          <select
            value={statusFiltro}
            onChange={(e) => setStatusFiltro(e.target.value)}
            className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
          >
            <option value="">Todos os status</option>
            <option value="PAGO">Pago</option>
            <option value="PENDENTE">Pendente</option>
          </select>
          <select
            value={perPage}
            onChange={(e) => setPerPage(Number(e.target.value))}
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
                      {t.status}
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
                        title="Visualizar"
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setEditingItem({
                            id: t.id,
                            descricao: t.descricao,
                            valor: String(t.valor),
                            status: t.status === 'PAGO' ? 'PAGO' : 'PENDENTE',
                          })
                        }
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-500 hover:text-primary"
                        title="Editar"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(t)}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-500 hover:text-rose-600"
                        title="Excluir"
                      >
                        <Trash2 className="h-4 w-4" />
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
            return (
              <div key={t.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(t.id)}
                      onChange={() => toggleSelect(t.id)}
                      className="mt-1 h-4 w-4"
                    />
                    <div onClick={() => setExpandedId(expanded ? null : t.id)}>
                      <p className="text-sm font-semibold text-slate-900">{t.descricao}</p>
                      <p className="text-xs text-slate-500">{formatDateOnlyPtBr(t.data_vencimento)}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p
                      className={`text-sm font-bold ${
                        t.tipo === 'RECEITA' || t.tipo === 'TRANSF_RECEBIDA'
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {formatBRL(t.valor)}
                    </p>
                    <span className="text-[11px] font-medium text-slate-600">{t.status}</span>
                  </div>
                </div>
                {expanded && (
                  <div className="pt-2 border-t border-slate-100 text-xs text-slate-600 flex items-center justify-between">
                    <span>
                      {t.conta_nome ?? 'Sem conta'} · {t.categoria_nome ?? 'Sem categoria'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(t)}
                      className="min-h-[44px] inline-flex items-center px-2 text-rose-600 font-medium"
                    >
                      Excluir
                    </button>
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
                onClick={() => setPage((p) => p - 1)}
                className="min-h-[44px] rounded-xl border border-slate-200 px-3 disabled:opacity-40"
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={page >= meta.total_pages}
                onClick={() => setPage((p) => p + 1)}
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
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-40 rounded-2xl bg-slate-900 text-white px-4 py-2.5 shadow-xl flex items-center gap-3">
          <span className="text-xs font-medium">{selectedIds.length} selecionadas</span>
          <button
            type="button"
            onClick={() =>
              batchMut.mutate({
                ids: selectedIds,
                status: 'PAGO',
                data_pagamento: todayLocalISO(),
              })
            }
            className="min-h-[44px] inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 text-xs font-medium"
          >
            <CheckCircle2 className="h-4 w-4" /> Marcar como Pago
          </button>
        </div>
      )}

      {/* Drawer Filtros Mobile */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 md:hidden" onClick={() => setDrawerOpen(false)}>
          <div
            className="absolute bottom-0 left-0 right-0 rounded-t-2xl bg-white p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Filtros</h3>
              <button type="button" onClick={() => setDrawerOpen(false)} className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center">
                <X className="h-5 w-5" />
              </button>
            </div>
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Pesquisar..."
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
            />
            <select
              value={tipoFiltro}
              onChange={(e) => setTipoFiltro(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
            >
              <option value="">Todos os tipos</option>
              <option value="RECEITA">Receita</option>
              <option value="DESPESA">Despesa</option>
            </select>
            <select
              value={statusFiltro}
              onChange={(e) => setStatusFiltro(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
            >
              <option value="">Todos os status</option>
              <option value="PAGO">Pago</option>
              <option value="PENDENTE">Pendente</option>
            </select>
          </div>
        </div>
      )}

      {/* Modal Receita / Despesa */}
      {modalTipo && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 space-y-3">
            <h3 className="text-base font-semibold">
              Nova {modalTipo === 'RECEITA' ? 'Receita' : 'Despesa'}
            </h3>
            <input
              type="text"
              placeholder="Descrição"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
            />
            <input
              type="number"
              step="0.01"
              placeholder="Valor (R$)"
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
            />
            <input
              type="date"
              value={dataVenc}
              onChange={(e) => setDataVenc(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
            />
            <select
              value={statusForm}
              onChange={(e) => setStatusForm(e.target.value as 'PAGO' | 'PENDENTE')}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
            >
              <option value="PAGO">Pago</option>
              <option value="PENDENTE">Pendente</option>
            </select>
            <select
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
              <button
                type="button"
                onClick={() => setModalTipo(null)}
                className="min-h-[44px] rounded-xl border border-slate-200 px-4 text-sm"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() =>
                  createMut.mutate({
                    tipo: modalTipo,
                    status: statusForm,
                    descricao: desc,
                    valor: Number(valor),
                    data_competencia: dataVenc,
                    data_vencimento: dataVenc,
                    data_pagamento: statusForm === 'PAGO' ? dataVenc : null,
                    conta_id: contaId || null,
                    categoria_id: categoriaId || null,
                  })
                }
                className="min-h-[44px] rounded-xl bg-primary px-4 text-sm font-medium text-white"
              >
                Salvar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Transferência */}
      {modalTransf && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 space-y-3">
            <h3 className="text-base font-semibold">Transferência entre Contas</h3>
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
            <input
              type="number"
              step="0.01"
              placeholder="Valor (R$)"
              value={transfValor}
              onChange={(e) => setTransfValor(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalTransf(false)}
                className="min-h-[44px] rounded-xl border border-slate-200 px-4 text-sm"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() =>
                  transfMut.mutate({
                    conta_origem_id: contaOrig,
                    conta_destino_id: contaDest,
                    valor: Number(transfValor),
                    data_transferencia: todayLocalISO(),
                    descricao: 'Transferência entre contas',
                  })
                }
                className="min-h-[44px] rounded-xl bg-primary px-4 text-sm font-medium text-white"
              >
                Transferir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Importação OFX/CSV */}
      {modalImport && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 space-y-3">
            <h3 className="text-base font-semibold">Importar Extrato (CSV / OFX)</h3>
            <select
              value={importFormato}
              onChange={(e) => setImportFormato(e.target.value as 'CSV' | 'OFX')}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
            >
              <option value="CSV">CSV (data;descricao;valor;tipo)</option>
              <option value="OFX">OFX</option>
            </select>
            <textarea
              rows={5}
              value={importConteudo}
              onChange={(e) => setImportConteudo(e.target.value)}
              placeholder="Cole o conteúdo do arquivo CSV ou OFX..."
              className="w-full rounded-xl border border-slate-200 p-3 text-xs font-mono"
            />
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
              <button
                type="button"
                onClick={() => {
                  setModalImport(false);
                  setImportPreview(null);
                  setImportError(null);
                }}
                className="min-h-[44px] rounded-xl border border-slate-200 px-4 text-sm"
              >
                Fechar
              </button>
              <button
                type="button"
                disabled={importLoading || !importConteudo.trim()}
                onClick={async () => {
                  setImportError(null);
                  setImportLoading(true);
                  try {
                    const res = await financeiroApi.importarTransacoes({
                      formato: importFormato,
                      conteudo: importConteudo,
                      confirmar: Boolean(importPreview),
                    });
                    if (!res.data.confirmado) {
                      setImportPreview(res.data.itens);
                    } else {
                      void qc.invalidateQueries({ queryKey: ['financeiro'] });
                      setModalImport(false);
                      setImportPreview(null);
                      setImportConteudo('');
                    }
                  } catch (err) {
                    setImportError(
                      err instanceof Error ? err.message : 'Erro ao importar extrato.'
                    );
                  } finally {
                    setImportLoading(false);
                  }
                }}
                className="min-h-[44px] rounded-xl bg-primary px-4 text-sm font-medium text-white disabled:opacity-50"
              >
                {importLoading
                  ? 'Processando...'
                  : importPreview
                  ? 'Confirmar Importação'
                  : 'Pré-visualizar'}
              </button>
            </div>
          </div>
        </div>
      )}
      {viewItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" onClick={() => setViewItem(null)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-5 space-y-2 text-sm" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold text-slate-900 text-base">{viewItem.descricao}</h3>
            <p><strong>Tipo:</strong> {viewItem.tipo}</p>
            <p><strong>Valor:</strong> {formatBRL(viewItem.valor)}</p>
            <p><strong>Vencimento:</strong> {formatDateOnlyPtBr(viewItem.data_vencimento)}</p>
            <p><strong>Status:</strong> {viewItem.status}</p>
            <p><strong>Conta:</strong> {viewItem.conta_nome ?? '—'}</p>
            <p><strong>Categoria:</strong> {viewItem.categoria_nome ?? '—'}</p>
            <div className="flex justify-end pt-2">
              <button type="button" onClick={() => setViewItem(null)} className="min-h-[44px] px-4 rounded-xl border border-slate-300">
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {editingItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateMut.mutate();
            }}
            className="w-full max-w-md rounded-2xl bg-white p-5 space-y-3"
          >
            <h3 className="font-semibold text-slate-900">Editar Transação</h3>
            <input
              required
              value={editingItem.descricao}
              onChange={(e) => setEditingItem({ ...editingItem, descricao: e.target.value })}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <input
              required
              type="number"
              step="0.01"
              value={editingItem.valor}
              onChange={(e) => setEditingItem({ ...editingItem, valor: e.target.value })}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <select
              value={editingItem.status}
              onChange={(e) =>
                setEditingItem({ ...editingItem, status: e.target.value as 'PAGO' | 'PENDENTE' })
              }
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            >
              <option value="PAGO">PAGO</option>
              <option value="PENDENTE">PENDENTE</option>
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingItem(null)} className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm">
                Cancelar
              </button>
              <button type="submit" disabled={updateMut.isPending} className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium">
                Salvar
              </button>
            </div>
          </form>
        </div>
      )}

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
