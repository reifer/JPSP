import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Columns3, Filter, Phone, Plus, Search, Trash2, X } from 'lucide-react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { useAuth } from '../../contexts/AuthContext';
import { isAdminRole } from '../../lib/rbac';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { AprovarPendenteModal } from './AprovarPendenteModal';
import {
  ALL_22_COLUMNS,
  batchPessoas,
  hardDeletePessoa,
  listPessoas,
  PessoaItem,
  updateStatusPessoa,
} from './pessoasApi';

const STATUS_TABS = [
  { key: 'ATIVO', label: 'Ativos' },
  { key: 'VISITANTE', label: 'Visitantes' },
  { key: 'PENDENTE_REVISAO', label: 'Pendentes' },
  { key: 'INATIVO', label: 'Inativos' },
] as const;

export function PessoasListPage() {
  const { contextoAtivo, usuario } = useAuth();
  const queryClient = useQueryClient();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const categoriaIdsParam = searchParams.get('categoriaIds') ?? '';
  const [status, setStatus] = useState<string>('ATIVO');
  const [q, setQ] = useState('');
  const debouncedQ = useDebouncedValue(q, 300);
  const [genero, setGenero] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(100);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [colsOpen, setColsOpen] = useState(false);
  const colsMenuRef = useRef<HTMLDivElement | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PessoaItem | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<PessoaItem | null>(null);
  const [batchArchiveOpen, setBatchArchiveOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reviewTarget, setReviewTarget] = useState<PessoaItem | null>(null);
  const isAdmin = isAdminRole(contextoAtivo?.papel_codigo);
  const canHardDelete = isAdmin;
  const isLiderOnly = contextoAtivo?.papel_codigo === 'LIDER_CELULA';
  const currentLocationFrom = `${location.pathname}${location.search}`;
  const [visibleCols, setVisibleCols] = useState<string[]>([
    'nome_completo',
    ...(contextoAtivo?.modo === 'PRESBITERIO' ? ['igreja_nome'] : []),
    'telefone',
    'email',
    'idade',
    'status',
  ]);

  useEffect(() => {
    if (!colsOpen) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (colsMenuRef.current && !colsMenuRef.current.contains(event.target as Node)) {
        setColsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setColsOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [colsOpen]);

  useEffect(() => {
    setPage(1);
    setSelectedIds([]);
  }, [categoriaIdsParam]);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['pessoas', 'list', status, debouncedQ, genero, categoriaIdsParam, page, perPage],
    queryFn: () =>
      listPessoas({
        status,
        q: debouncedQ,
        genero,
        categoriaIds: categoriaIdsParam || undefined,
        page,
        perPage,
      }),
  });

  const statusMut = useMutation({
    mutationFn: ({ id, status: nextStatus }: { id: string; status: 'ATIVO' | 'INATIVO' }) =>
      updateStatusPessoa(id, nextStatus),
    onSuccess: () => {
      setActionError(null);
      setDeactivateTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['pessoas'] });
    },
    onError: (err: Error) => {
      setDeactivateTarget(null);
      setActionError(err.message || 'Erro ao atualizar status da pessoa.');
    },
  });

  const hardDeleteMut = useMutation({
    mutationFn: (id: string) => hardDeletePessoa(id),
    onSuccess: () => {
      setActionError(null);
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['pessoas'] });
    },
    onError: (err: Error) => {
      setDeleteTarget(null);
      setActionError(err.message || 'Erro ao excluir pessoa.');
    },
  });

  const batchMut = useMutation({
    mutationFn: (ids: string[]) => batchPessoas({ pessoa_ids: ids, acao: 'ARQUIVAR' }),
    onSuccess: () => {
      setActionError(null);
      setBatchArchiveOpen(false);
      setSelectedIds([]);
      void queryClient.invalidateQueries({ queryKey: ['pessoas'] });
    },
    onError: (err: Error) => {
      setBatchArchiveOpen(false);
      setActionError(err.message || 'Erro ao arquivar pessoas em lote.');
    },
  });

  function canEditRow(p: PessoaItem): boolean {
    if (isAdmin) return true;
    if (usuario?.pessoa_id && p.id === usuario.pessoa_id) return true;
    if (isLiderOnly) {
      const targetPerfil = p.perfilAcesso ?? p.perfil_acesso;
      if (targetPerfil === 'ADMIN_GLOBAL' || targetPerfil === 'ADMIN_LOCAL') {
        return false;
      }
      return true;
    }
    return false;
  }

  const items = data?.data ?? [];
  const counts = data?.meta.countsByStatus ?? {};

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2 overflow-x-auto">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setStatus(tab.key);
                setPage(1);
                setSelectedIds([]);
              }}
              className={`min-h-[44px] px-3.5 py-2 rounded-xl text-sm font-medium inline-flex items-center gap-2 ${
                status === tab.key
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-700'
              }`}
            >
              <span>{tab.label}</span>
              <span className="rounded-full bg-slate-200/80 text-slate-800 px-2 py-0.5 text-xs">
                {counts[tab.key] ?? 0}
              </span>
            </button>
          ))}
        </div>

        <Link
          to="/pessoas/novo"
          state={{ from: currentLocationFrom }}
          className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-white shadow-sm"
        >
          <Plus className="h-4 w-4" />
          Adicionar Pessoa
        </Link>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
              setSelectedIds([]);
            }}
            placeholder="Buscar por nome, CPF, e-mail ou telefone..."
            className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm"
          />
        </div>

        <button
          type="button"
          onClick={() => setFilterDrawerOpen(true)}
          className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700"
        >
          <Filter className="h-4 w-4" />
          Filtros {genero || categoriaIdsParam ? `(${(genero ? 1 : 0) + (categoriaIdsParam ? 1 : 0)})` : ''}
        </button>
        {categoriaIdsParam && (
          <button
            type="button"
            onClick={() => {
              const next = new URLSearchParams(searchParams);
              next.delete('categoriaIds');
              setSearchParams(next);
            }}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-primary/10 text-primary px-3 text-xs font-medium"
          >
            Categoria filtrada <X className="h-3.5 w-3.5" />
          </button>
        )}

        <div ref={colsMenuRef} className="relative hidden md:block">
          <button
            type="button"
            aria-expanded={colsOpen}
            aria-haspopup="menu"
            onClick={() => setColsOpen((p) => !p)}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700"
          >
            <Columns3 className="h-4 w-4" />
            Colunas ({visibleCols.length}/22)
          </button>
          {colsOpen && (
            <div role="menu" className="absolute right-0 top-12 z-30 w-64 max-h-80 overflow-y-auto rounded-xl bg-white border border-slate-200 shadow-lg p-3 space-y-1">
              {ALL_22_COLUMNS.map((col) => (
                <label key={col.key} className="min-h-[44px] flex items-center gap-2.5 text-xs px-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={visibleCols.includes(col.key)}
                    onChange={() =>
                      setVisibleCols((prev) =>
                        prev.includes(col.key) ? prev.filter((c) => c !== col.key) : [...prev, col.key]
                      )
                    }
                    className="h-4 w-4"
                  />
                  <span>{col.label}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      {actionError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {actionError}
        </div>
      )}

      {isAdmin && selectedIds.length > 0 && (
        <div className="rounded-xl bg-slate-900 text-white px-4 py-2.5 flex items-center justify-between">
          <span className="text-sm">{selectedIds.length} selecionado(s)</span>
          <button
            type="button"
            onClick={() => setBatchArchiveOpen(true)}
            className="min-h-[44px] px-3 rounded-lg bg-red-600 text-xs font-medium inline-flex items-center gap-1"
          >
            <Trash2 className="h-4 w-4" /> Arquivar em Lote
          </button>
        </div>
      )}

      {isLoading ? (
        <LoadingState label="Carregando pessoas..." />
      ) : isError ? (
        <ErrorState
          title="Não foi possível carregar as pessoas."
          error={error}
          onRetry={() => void refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="Nenhum registro encontrado nesta aba."
          description="Ajuste os filtros de busca ou cadastre uma nova pessoa."
        />
      ) : (
        <>
          {/* Mobile Cards (< 768px) */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {items.map((p) => (
              <div key={p.id} className="rounded-2xl bg-white p-4 border border-slate-200 shadow-sm space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar nome={p.nome_completo} fotoUrl={p.foto_url} size="sm" />
                    <div className="min-w-0">
                      <Link to={`/pessoas/${p.id}`} state={{ from: currentLocationFrom }} className="font-semibold text-slate-900 hover:text-primary block truncate">
                        {p.nome_completo}
                      </Link>
                      <p className="text-xs text-slate-500 truncate">{p.igreja_nome}</p>
                    </div>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 shrink-0">
                    {p.status}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  {p.telefone ? (
                    <a
                      href={`tel:${p.telefone}`}
                      className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-medium text-primary"
                    >
                      <Phone className="h-4 w-4" /> {p.telefone}
                    </a>
                  ) : (
                    <span className="text-xs text-slate-400">Sem telefone</span>
                  )}
                  <div className="flex items-center gap-2">
                    {isAdmin && p.status === 'PENDENTE_REVISAO' && (
                      <button
                        type="button"
                        onClick={() => setReviewTarget(p)}
                        className="min-h-[44px] inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 text-xs font-medium text-white"
                      >
                        <Check className="h-3.5 w-3.5" /> Aprovar
                      </button>
                    )}
                    <Link
                      to={`/pessoas/${p.id}`}
                      state={{ from: currentLocationFrom }}
                      className="min-h-[44px] inline-flex items-center px-3 rounded-xl border border-slate-200 text-xs font-medium text-slate-700"
                    >
                      Abrir
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto rounded-2xl bg-white border border-slate-200 shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  {isAdmin && (
                    <th className="p-3 w-10">
                      <input
                        type="checkbox"
                        aria-label="Selecionar todas as pessoas"
                        checked={selectedIds.length === items.length && items.length > 0}
                        onChange={(e) =>
                          setSelectedIds(e.target.checked ? items.map((i) => i.id) : [])
                        }
                      />
                    </th>
                  )}
                  {ALL_22_COLUMNS.filter((c) => visibleCols.includes(c.key)).map((col) => (
                    <th key={col.key} className="p-3 font-medium">
                      {col.label}
                    </th>
                  ))}
                  <th className="p-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    {isAdmin && (
                      <td className="p-3">
                        <input
                          type="checkbox"
                          aria-label={`Selecionar ${p.nome_completo}`}
                          checked={selectedIds.includes(p.id)}
                          onChange={() => toggleSelect(p.id)}
                          className="h-5 w-5"
                        />
                      </td>
                    )}
                    {ALL_22_COLUMNS.filter((c) => visibleCols.includes(c.key)).map((col) => (
                      <td key={col.key} className="p-3 text-slate-700">
                        {col.key === 'nome_completo' ? (
                          <div className="flex items-center gap-2.5">
                            <UserAvatar nome={p.nome_completo} fotoUrl={p.foto_url} size="sm" />
                            <Link to={`/pessoas/${p.id}`} state={{ from: currentLocationFrom }} className="font-medium text-slate-900 hover:text-primary">
                              {p.nome_completo}
                            </Link>
                          </div>
                        ) : (
                          String((p as unknown as Record<string, unknown>)[col.key] ?? '—')
                        )}
                      </td>
                    ))}
                    <td className="p-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {isAdmin && p.status === 'PENDENTE_REVISAO' && (
                          <button
                            type="button"
                            onClick={() => setReviewTarget(p)}
                            className="min-h-[44px] inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-medium text-white"
                          >
                            <Check className="h-3.5 w-3.5" /> Aprovar
                          </button>
                        )}
                        {canEditRow(p) && (
                          <Link
                            to={`/pessoas/${p.id}/editar`}
                            state={{ from: currentLocationFrom }}
                            className="min-h-[44px] inline-flex items-center px-2.5 text-xs font-medium text-primary hover:underline"
                          >
                            Editar
                          </Link>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              if (p.status === 'INATIVO') {
                                statusMut.mutate({ id: p.id, status: 'ATIVO' });
                              } else {
                                setDeactivateTarget(p);
                              }
                            }}
                            className="min-h-[44px] inline-flex items-center px-2 text-xs text-slate-600 hover:text-amber-700"
                          >
                            {p.status === 'INATIVO' ? 'Reativar' : 'Desativar'}
                          </button>
                        )}
                        {canHardDelete && p.id !== usuario?.pessoa_id && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(p)}
                            className="min-h-[44px] inline-flex items-center px-2 text-xs text-red-600 hover:underline"
                          >
                            Excluir
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <select
          aria-label="Itens por página"
          value={perPage}
          onChange={(e) => {
            setPerPage(Number(e.target.value));
            setPage(1);
            setSelectedIds([]);
          }}
          className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-2.5"
        >
          {[10, 25, 50, 100, 200].map((n) => (
            <option key={n} value={n}>
              {n} por página
            </option>
          ))}
        </select>
        <div className="flex items-center gap-2">
          <span>
            Página {data?.meta.page ?? page} de {data?.meta.totalPages ?? 1}
          </span>
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => {
              setPage((p) => Math.max(1, p - 1));
              setSelectedIds([]);
            }}
            className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white font-medium text-slate-700 disabled:opacity-40"
          >
            Anterior
          </button>
          <button
            type="button"
            disabled={page >= (data?.meta.totalPages ?? 1)}
            onClick={() => {
              setPage((p) => p + 1);
              setSelectedIds([]);
            }}
            className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white font-medium text-slate-700 disabled:opacity-40"
          >
            Próxima
          </button>
        </div>
      </div>

      {filterDrawerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end" onClick={() => setFilterDrawerOpen(false)}>
          <div className="w-full max-w-sm bg-white h-full p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-semibold text-slate-900">Filtros Combinados</h3>
              <button
                type="button"
                onClick={() => setFilterDrawerOpen(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">Gênero</label>
              <select
                value={genero}
                onChange={(e) => {
                  setGenero(e.target.value);
                  setPage(1);
                  setSelectedIds([]);
                }}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              >
                <option value="">Todos</option>
                <option value="MASCULINO">Masculino</option>
                <option value="FEMININO">Feminino</option>
                <option value="NAO_INFORMADO">Não informado</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => setFilterDrawerOpen(false)}
              className="w-full min-h-[44px] rounded-xl bg-primary text-white text-sm font-medium"
            >
              Aplicar Filtros
            </button>
          </div>
        </div>
      )}

      <AprovarPendenteModal
        open={Boolean(reviewTarget)}
        pessoa={reviewTarget}
        onClose={() => setReviewTarget(null)}
      />

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Excluir pessoa definitivamente"
        description={`Esta ação é irreversível: remove "${deleteTarget?.nome_completo ?? ''}" e seu usuário do banco de dados, liberando CPF e e-mail para novo cadastro.`}
        confirmLabel="Excluir Definitivamente"
        requireConfirmationText="EXCLUIR"
        isLoading={hardDeleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && hardDeleteMut.mutate(deleteTarget.id)}
      />

      <ConfirmDeleteModal
        open={Boolean(deactivateTarget)}
        title="Desativar pessoa"
        description={`Deseja desativar "${deactivateTarget?.nome_completo ?? ''}"? A pessoa deixará de constar como ativa.`}
        confirmLabel="Desativar"
        isLoading={statusMut.isPending}
        onCancel={() => setDeactivateTarget(null)}
        onConfirm={() =>
          deactivateTarget && statusMut.mutate({ id: deactivateTarget.id, status: 'INATIVO' })
        }
      />

      <ConfirmDeleteModal
        open={batchArchiveOpen}
        title="Arquivar em lote"
        description={`Deseja arquivar ${selectedIds.length} pessoa(s) selecionada(s)?`}
        confirmLabel="Arquivar selecionadas"
        isLoading={batchMut.isPending}
        onCancel={() => setBatchArchiveOpen(false)}
        onConfirm={() => batchMut.mutate(selectedIds)}
      />
    </div>
  );
}
