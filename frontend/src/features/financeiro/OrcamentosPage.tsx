import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { FormField } from '../../components/ui/FormField';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { formatEnumLabel, METODO_CONTABIL_LABELS } from '../../lib/enum-labels';
import { financeiroApi, Orcamento } from './financeiroApi';
import { formatBRL } from './formatBRL';

const MESES_LABEL = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
] as const;

interface GridRowMeta {
  rowKey: string;
  categoria_id: string | null;
  categoria_nome: string;
  categoria_tipo: 'RECEITA' | 'DESPESA' | null;
  centro_custo_id: string | null;
  centro_custo_nome: string | null;
}

function makeRowKey(categoriaId: string | null, centroCustoId: string | null): string {
  return `${categoriaId ?? '__SEM_CAT__'}::${centroCustoId ?? '__SEM_CC__'}`;
}

export function OrcamentosPage() {
  const qc = useQueryClient();
  const [ano, setAno] = useState(new Date().getFullYear());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [nome, setNome] = useState('');
  const [metodo, setMetodo] = useState<'CAIXA' | 'COMPETENCIA'>('CAIXA');
  const [versao, setVersao] = useState('Versão inicial');
  const [editing, setEditing] = useState<{ id: string; nome: string; versao_rotulo: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Orcamento | null>(null);

  const [extraRows, setExtraRows] = useState<GridRowMeta[]>([]);
  const [newRowCatId, setNewRowCatId] = useState('');
  const [newRowCcId, setNewRowCcId] = useState('');
  const [gridValues, setGridValues] = useState<Record<string, string>>({});
  const [linhasFeedback, setLinhasFeedback] = useState<string | null>(null);
  const [linhasError, setLinhasError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ['financeiro', 'orcamentos', ano],
    queryFn: () => financeiroApi.listOrcamentos(ano),
  });

  const activeId = selectedId ?? listQuery.data?.data[0]?.id ?? null;

  const detailQuery = useQuery({
    queryKey: ['financeiro', 'orcamento', activeId],
    queryFn: () => financeiroApi.getOrcamentoDetalhado(activeId!),
    enabled: Boolean(activeId),
  });

  const categoriasQuery = useQuery({
    queryKey: ['financeiro', 'categorias'],
    queryFn: () => financeiroApi.listCategorias(),
    enabled: Boolean(activeId),
  });

  const centrosCustosQuery = useQuery({
    queryKey: ['financeiro', 'centros-custos'],
    queryFn: () => financeiroApi.listCentrosCustos(),
    enabled: Boolean(activeId),
  });

  const detail = detailQuery.data?.data;
  const isEncerrado = detail?.orcamento.status === 'ENCERRADO';

  useEffect(() => {
    setExtraRows([]);
    setLinhasFeedback(null);
    setLinhasError(null);
    if (!detail) {
      setGridValues({});
      return;
    }
    const nextValues: Record<string, string> = {};
    for (const l of detail.linhas ?? []) {
      const rk = makeRowKey(l.categoria_id, l.centro_custo_id);
      nextValues[`${rk}:${l.mes}`] = String(Number(l.valor_planejado));
    }
    setGridValues(nextValues);
  }, [detail?.orcamento.id, detail?.linhas]);

  const gridRows = useMemo<GridRowMeta[]>(() => {
    const map = new Map<string, GridRowMeta>();

    for (const l of detail?.linhas ?? []) {
      const rowKey = makeRowKey(l.categoria_id, l.centro_custo_id);
      if (!map.has(rowKey)) {
        map.set(rowKey, {
          rowKey,
          categoria_id: l.categoria_id,
          categoria_nome: l.categoria_nome ?? 'Sem categoria',
          categoria_tipo: l.categoria_tipo,
          centro_custo_id: l.centro_custo_id,
          centro_custo_nome: l.centro_custo_nome,
        });
      }
    }

    for (const cat of categoriasQuery.data?.data ?? []) {
      const rowKey = makeRowKey(cat.id, null);
      if (!map.has(rowKey)) {
        map.set(rowKey, {
          rowKey,
          categoria_id: cat.id,
          categoria_nome: cat.nome,
          categoria_tipo: cat.tipo,
          centro_custo_id: null,
          centro_custo_nome: null,
        });
      }
    }

    for (const row of extraRows) {
      if (!map.has(row.rowKey)) {
        map.set(row.rowKey, row);
      }
    }

    return Array.from(map.values());
  }, [detail?.linhas, categoriasQuery.data?.data, extraRows]);

  const createMut = useMutation({
    mutationFn: financeiroApi.createOrcamento,
    onSuccess: (res) => {
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ['financeiro', 'orcamentos'] });
      setSelectedId(res.data.id);
      setNome('');
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao criar orçamento.'),
  });

  const updateMut = useMutation({
    mutationFn: () =>
      financeiroApi.updateOrcamento(editing!.id, {
        nome: editing!.nome,
        versao_rotulo: editing!.versao_rotulo,
      }),
    onSuccess: () => {
      setActionError(null);
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['financeiro', 'orcamentos'] });
      void qc.invalidateQueries({ queryKey: ['financeiro', 'orcamento'] });
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao atualizar orçamento.'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => financeiroApi.deleteOrcamento(id),
    onSuccess: () => {
      setActionError(null);
      setDeleteTarget(null);
      setSelectedId(null);
      void qc.invalidateQueries({ queryKey: ['financeiro', 'orcamentos'] });
    },
    onError: (err: Error) => {
      setDeleteTarget(null);
      setActionError(err.message || 'Erro ao excluir orçamento.');
    },
  });

  const upsertLinhasMut = useMutation({
    mutationFn: (linhas: Array<Record<string, unknown>>) =>
      financeiroApi.upsertOrcamentoLinhas(detail!.orcamento.id, linhas),
    onSuccess: () => {
      setLinhasError(null);
      setLinhasFeedback('Planejamento mensal salvo com sucesso.');
      void qc.invalidateQueries({ queryKey: ['financeiro', 'orcamento', activeId] });
      void qc.invalidateQueries({ queryKey: ['financeiro', 'orcamentos'] });
    },
    onError: (err: Error) => {
      setLinhasFeedback(null);
      setLinhasError(err.message || 'Não foi possível salvar as linhas do orçamento.');
    },
  });

  function handleEditSubmit(e: FormEvent) {
    e.preventDefault();
    if (editing) updateMut.mutate();
  }

  function handleAddGridRow() {
    const cat = (categoriasQuery.data?.data ?? []).find((c) => c.id === newRowCatId) ?? null;
    const cc = (centrosCustosQuery.data?.data ?? []).find((c) => c.id === newRowCcId) ?? null;
    const rowKey = makeRowKey(cat?.id ?? null, cc?.id ?? null);
    if (gridRows.some((r) => r.rowKey === rowKey)) {
      return;
    }
    setExtraRows((prev) => [
      ...prev,
      {
        rowKey,
        categoria_id: cat?.id ?? null,
        categoria_nome: cat?.nome ?? 'Sem categoria',
        categoria_tipo: cat?.tipo ?? null,
        centro_custo_id: cc?.id ?? null,
        centro_custo_nome: cc?.nome ?? null,
      },
    ]);
  }

  function handleSaveLinhas() {
    if (!detail || isEncerrado) return;
    setLinhasError(null);
    setLinhasFeedback(null);

    const originalMap = new Map<string, number>();
    for (const l of detail.linhas ?? []) {
      originalMap.set(
        `${makeRowKey(l.categoria_id, l.centro_custo_id)}:${l.mes}`,
        Number(l.valor_planejado)
      );
    }

    const payload: Array<{
      categoria_id: string | null;
      centro_custo_id: string | null;
      mes: number;
      valor_planejado: number;
    }> = [];

    for (const row of gridRows) {
      for (let mes = 1; mes <= 12; mes++) {
        const cellKey = `${row.rowKey}:${mes}`;
        const raw = (gridValues[cellKey] ?? '').trim();
        const parsed = raw === '' ? 0 : Number(raw.replace(',', '.'));
        if (!Number.isFinite(parsed) || parsed < 0) {
          setLinhasError(`Valor inválido em "${row.categoria_nome} - ${MESES_LABEL[mes - 1]}".`);
          return;
        }
        const rounded = Math.round(parsed * 100) / 100;
        const prevVal = originalMap.get(cellKey);
        if (rounded > 0 || (prevVal !== undefined && prevVal !== rounded)) {
          payload.push({
            categoria_id: row.categoria_id,
            centro_custo_id: row.centro_custo_id,
            mes,
            valor_planejado: rounded,
          });
        }
      }
    }

    if (payload.length === 0 && gridRows.length > 0) {
      payload.push({
        categoria_id: gridRows[0]!.categoria_id,
        centro_custo_id: gridRows[0]!.centro_custo_id,
        mes: 1,
        valor_planejado: 0,
      });
    }

    if (payload.length === 0) {
      setLinhasError('Adicione ao menos uma linha antes de salvar o planejamento.');
      return;
    }

    upsertLinhasMut.mutate(payload);
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white p-4 border border-slate-200 shadow-sm flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="orc-ano-fiscal" className="block text-xs text-slate-500 mb-1">Ano Fiscal</label>
          <input
            id="orc-ano-fiscal"
            type="number"
            value={ano}
            onChange={(e) => setAno(Number(e.target.value))}
            className="min-h-[44px] w-28 rounded-xl border border-slate-200 px-3 text-sm"
          />
        </div>
        <div className="flex-1 min-w-[180px]">
          <label htmlFor="orc-nome" className="block text-xs text-slate-500 mb-1">Nome do Orçamento</label>
          <input
            id="orc-nome"
            type="text"
            placeholder="Ex.: Orçamento Anual 2026"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="orc-metodo" className="sr-only">Regime contábil</label>
          <select
            id="orc-metodo"
            value={metodo}
            onChange={(e) => setMetodo(e.target.value as 'CAIXA' | 'COMPETENCIA')}
            className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
          >
            <option value="CAIXA">Regime de Caixa</option>
            <option value="COMPETENCIA">Regime de Competência</option>
          </select>
        </div>
        <div>
          <label htmlFor="orc-versao" className="sr-only">Rótulo da versão</label>
          <input
            id="orc-versao"
            type="text"
            value={versao}
            onChange={(e) => setVersao(e.target.value)}
            className="min-h-[44px] w-40 rounded-xl border border-slate-200 px-3 text-sm"
          />
        </div>
        <button
          type="button"
          disabled={!nome.trim() || createMut.isPending}
          onClick={() =>
            createMut.mutate({
              ano_fiscal: ano,
              nome: nome.trim(),
              metodo_contabil: metodo,
              versao_rotulo: versao,
            })
          }
          className="min-h-[44px] rounded-xl bg-primary px-4 text-sm font-medium text-white disabled:opacity-40"
        >
          {createMut.isPending ? 'Criando...' : 'Criar Orçamento'}
        </button>
      </div>

      {/* Lista de versões */}
      {actionError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {actionError}
        </div>
      )}
      {listQuery.isLoading ? (
        <LoadingState label="Carregando orçamentos..." compact />
      ) : listQuery.isError ? (
        <ErrorState
          compact
          title="Não foi possível carregar os orçamentos."
          error={listQuery.error}
          onRetry={() => void listQuery.refetch()}
        />
      ) : (listQuery.data?.data ?? []).length === 0 ? (
        <EmptyState
          compact
          title="Nenhum orçamento cadastrado para este ano."
          description="Crie um orçamento acima para iniciar o planejamento mensal."
        />
      ) : (
      <div className="flex gap-2 overflow-x-auto pb-1">
        {(listQuery.data?.data ?? []).map((o) => (
          <div key={o.id} className="shrink-0 flex items-center gap-1">
            <button
              type="button"
              aria-pressed={activeId === o.id}
              onClick={() => setSelectedId(o.id)}
              className={`min-h-[44px] rounded-xl border px-3 text-xs font-medium ${
                activeId === o.id
                  ? 'bg-primary text-white border-primary shadow-sm'
                  : 'bg-white text-slate-700 border-slate-200'
              }`}
            >
              {o.nome} · {o.versao_rotulo} ({formatEnumLabel(METODO_CONTABIL_LABELS, o.metodo_contabil)})
            </button>
            {o.status !== 'ENCERRADO' && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setEditing({ id: o.id, nome: o.nome, versao_rotulo: o.versao_rotulo })
                  }
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700"
                  aria-label={`Editar ${o.nome}`}
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(o)}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 bg-white text-red-700"
                  aria-label={`Excluir ${o.nome}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        ))}
      </div>
      )}

      {detail && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-white p-4 border border-slate-200">
              <p className="text-xs text-slate-500">Receitas Planejado vs Realizado</p>
              <p className="text-sm font-bold text-emerald-700 mt-1">
                {formatBRL(detail.resumo.receitas_realizadas)} / {formatBRL(detail.resumo.receitas_planejadas)}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">Execução: {detail.resumo.execucao_receitas_pct}%</p>
            </div>
            <div className="rounded-2xl bg-white p-4 border border-slate-200">
              <p className="text-xs text-slate-500">Despesas Planejado vs Realizado</p>
              <p className="text-sm font-bold text-rose-700 mt-1">
                {formatBRL(detail.resumo.despesas_realizadas)} / {formatBRL(detail.resumo.despesas_planejadas)}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">Execução: {detail.resumo.execucao_despesas_pct}%</p>
            </div>
            <div className="rounded-2xl bg-white p-4 border border-slate-200">
              <p className="text-xs text-slate-500">Desvio / Saldo Projetado</p>
              <p className="text-sm font-bold text-slate-900 mt-1">
                {formatBRL(detail.resumo.desvio_saldo)}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Projetado: {formatBRL(detail.resumo.saldo_projetado)}
              </p>
            </div>
            <div className="rounded-2xl bg-white p-4 border border-slate-200">
              <p className="text-xs text-slate-500">Não Classificado</p>
              <p className="text-sm font-bold text-amber-700 mt-1">
                Rec: {formatBRL(detail.resumo.nao_classificado_receitas)}
              </p>
              <p className="text-xs text-amber-700 mt-0.5">
                Desp: {formatBRL(detail.resumo.nao_classificado_despesas)}
              </p>
            </div>
          </div>

          {/* Grade Editável de Linhas Mensais (Jan-Dez) */}
          <section className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Planejamento Mensal por Categoria (Jan–Dez)
                </h3>
                <p className="text-xs text-slate-500">
                  {isEncerrado
                    ? 'Este orçamento está encerrado (somente leitura).'
                    : 'Preencha os valores planejados em R$ para cada mês e clique em Salvar Planejamento.'}
                </p>
              </div>
              <button
                type="button"
                disabled={isEncerrado || upsertLinhasMut.isPending}
                onClick={handleSaveLinhas}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-medium text-white disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {upsertLinhasMut.isPending ? 'Salvando...' : 'Salvar Planejamento'}
              </button>
            </div>

            {!isEncerrado && (
              <div className="flex flex-wrap items-end gap-2 rounded-xl bg-slate-50 border border-slate-200 p-3">
                <div className="flex-1 min-w-[160px]">
                  <label htmlFor="orc-nova-cat" className="block text-xs text-slate-600 mb-1">
                    Categoria
                  </label>
                  <select
                    id="orc-nova-cat"
                    value={newRowCatId}
                    onChange={(e) => setNewRowCatId(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="">Sem categoria</option>
                    {(categoriasQuery.data?.data ?? []).map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.nome} ({cat.tipo})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex-1 min-w-[160px]">
                  <label htmlFor="orc-novo-cc" className="block text-xs text-slate-600 mb-1">
                    Centro de Custo (opcional)
                  </label>
                  <select
                    id="orc-novo-cc"
                    value={newRowCcId}
                    onChange={(e) => setNewRowCcId(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="">Geral / Sem centro de custo</option>
                    {(centrosCustosQuery.data?.data ?? []).map((cc) => (
                      <option key={cc.id} value={cc.id}>
                        {cc.nome}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={handleAddGridRow}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
                >
                  <Plus className="h-4 w-4" /> Adicionar linha
                </button>
              </div>
            )}

            {linhasFeedback && (
              <p role="status" className="text-xs font-medium text-emerald-700">
                {linhasFeedback}
              </p>
            )}
            {linhasError && (
              <p role="alert" className="text-xs font-medium text-red-700">
                {linhasError}
              </p>
            )}

            {gridRows.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">
                Nenhuma categoria ou linha adicionada ainda. Use &ldquo;Adicionar linha&rdquo; acima para iniciar o planejamento.
              </p>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label="Grade mensal do orçamento"
                className="overflow-x-auto rounded-xl border border-slate-200"
              >
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th scope="col" className="sticky left-0 z-10 bg-slate-50 px-3 py-2.5 font-semibold min-w-[180px]">
                        Categoria / Centro
                      </th>
                      {MESES_LABEL.map((mesNome) => (
                        <th key={mesNome} scope="col" className="px-2 py-2.5 font-semibold text-right min-w-[92px]">
                          {mesNome}
                        </th>
                      ))}
                      <th scope="col" className="px-3 py-2.5 font-semibold text-right min-w-[110px]">
                        Total Anual
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {gridRows.map((row) => {
                      const rowLabel = row.centro_custo_nome
                        ? `${row.categoria_nome} (${row.centro_custo_nome})`
                        : row.categoria_nome;
                      let rowTotal = 0;
                      for (let mes = 1; mes <= 12; mes++) {
                        const val = Number((gridValues[`${row.rowKey}:${mes}`] ?? '').replace(',', '.'));
                        if (Number.isFinite(val) && val > 0) rowTotal += val;
                      }
                      return (
                        <tr key={row.rowKey} className="hover:bg-slate-50/50">
                          <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-2 font-medium text-slate-900">
                            <div className="flex flex-col">
                              <span>{row.categoria_nome}</span>
                              <span className="text-[11px] font-normal text-slate-500">
                                {row.categoria_tipo ?? 'Geral'}
                                {row.centro_custo_nome ? ` · ${row.centro_custo_nome}` : ''}
                              </span>
                            </div>
                          </th>
                          {MESES_LABEL.map((mesNome, idx) => {
                            const mes = idx + 1;
                            const cellKey = `${row.rowKey}:${mes}`;
                            return (
                              <td key={mes} className="px-1.5 py-1.5">
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  inputMode="decimal"
                                  disabled={isEncerrado}
                                  aria-label={`${rowLabel} - ${mesNome}`}
                                  value={gridValues[cellKey] ?? ''}
                                  onChange={(e) =>
                                    setGridValues((prev) => ({
                                      ...prev,
                                      [cellKey]: e.target.value,
                                    }))
                                  }
                                  placeholder="0,00"
                                  className="w-full min-h-[44px] rounded-lg border border-slate-200 px-2 text-right text-xs disabled:bg-slate-100"
                                />
                              </td>
                            );
                          })}
                          <td className="px-3 py-2 text-right font-semibold text-slate-900 whitespace-nowrap">
                            {formatBRL(rowTotal)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      <ModalDialog
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Editar Orçamento"
        disableEscape={updateMut.isPending}
        closeOnBackdropClick={!updateMut.isPending}
      >
        {editing && (
          <form onSubmit={handleEditSubmit} className="space-y-3">
            <FormField id="orc-edit-nome" label="Nome do orçamento *">
              <input
                required
                value={editing.nome}
                onChange={(e) => setEditing({ ...editing, nome: e.target.value })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </FormField>
            <FormField id="orc-edit-versao" label="Rótulo da versão *">
              <input
                required
                value={editing.versao_rotulo}
                onChange={(e) => setEditing({ ...editing, versao_rotulo: e.target.value })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </FormField>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setEditing(null)}>
                Cancelar
              </Button>
              <Button type="submit" variant="primary" disabled={updateMut.isPending}>
                Salvar
              </Button>
            </div>
          </form>
        )}
      </ModalDialog>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Excluir orçamento"
        description={`Deseja excluir o orçamento "${deleteTarget?.nome ?? ''}"?`}
        isLoading={deleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}
