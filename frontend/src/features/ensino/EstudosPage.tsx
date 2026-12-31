import { FormEvent, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpDown,
  Columns3,
  Eye,
  Globe,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { useAuth } from '../../contexts/AuthContext';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { formatDateOnlyPtBr } from '../../lib/formatDate';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { listCelulas } from '../grupos/celulasApi';
import {
  createEstudo,
  createEstudoCategoria,
  deleteEstudo,
  deleteEstudoCategoria,
  EstudoCategoriaItem,
  EstudoItem,
  listEstudoCategorias,
  listEstudos,
  marcarEstudoLido,
  updateEstudo,
} from './ensinoApi';

type SortByField = 'titulo' | 'categoria' | 'temporada_serie' | 'data_referencia' | 'created_at';

function useIsMobileViewport(): boolean {
  const getMatches = () => {
    if (typeof window === 'undefined') return false;
    if (typeof window.matchMedia === 'function') {
      const mql = window.matchMedia('(max-width: 767px)');
      if (typeof mql?.matches === 'boolean' && mql.matches) return true;
    }
    return window.innerWidth > 0 && window.innerWidth < 768;
  };

  const [isMobile, setIsMobile] = useState(getMatches);

  useEffect(() => {
    const onChange = () => setIsMobile(getMatches());
    window.addEventListener('resize', onChange);
    const mql = typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 767px)') : null;
    mql?.addEventListener?.('change', onChange);
    return () => {
      window.removeEventListener('resize', onChange);
      mql?.removeEventListener?.('change', onChange);
    };
  }, []);

  return isMobile;
}

export function EstudosPage() {
  const qc = useQueryClient();
  const isMobileViewport = useIsMobileViewport();
  const { contextoAtivo } = useAuth();
  const isGlobal = contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL';
  const canManage =
    isGlobal ||
    contextoAtivo?.papel_codigo === 'ADMIN_LOCAL' ||
    (contextoAtivo?.designacoes ?? []).includes('ESTUDOS');

  const [q, setQ] = useState('');
  const debouncedQ = useDebouncedValue(q, 300);
  const [categoriaFiltro, setCategoriaFiltro] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState<20 | 50 | 100 | 200>(20);
  const [sortBy, setSortBy] = useState<SortByField>('created_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [visibleCols, setVisibleCols] = useState({
    categoria: true,
    textoBiblico: true,
    temporada: true,
    dataReferencia: true,
    criadoEm: true,
  });
  const [colsMenuOpen, setColsMenuOpen] = useState(false);
  const colsMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!colsMenuOpen) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (colsMenuRef.current && !colsMenuRef.current.contains(event.target as Node)) {
        setColsMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setColsMenuOpen(false);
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
  }, [colsMenuOpen]);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEstudo, setEditingEstudo] = useState<EstudoItem | null>(null);
  const [formTitulo, setFormTitulo] = useState('');
  const [formTextoBiblico, setFormTextoBiblico] = useState('');
  const [formCategoriaId, setFormCategoriaId] = useState('');
  const [formTemporada, setFormTemporada] = useState('');
  const [formDataRef, setFormDataRef] = useState('');
  const [formConteudo, setFormConteudo] = useState('');
  const [formDatasPlanejadas, setFormDatasPlanejadas] = useState<string[]>([]);
  const [novaDataPlanejada, setNovaDataPlanejada] = useState('');
  const [formGrupoIds, setFormGrupoIds] = useState<string[]>([]);
  const [formGerarReunioes, setFormGerarReunioes] = useState(false);

  const [novaCatOpen, setNovaCatOpen] = useState(false);
  const [novaCatNome, setNovaCatNome] = useState('');

  const [selected, setSelected] = useState<EstudoItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EstudoItem | null>(null);
  const [deleteCatTarget, setDeleteCatTarget] = useState<EstudoCategoriaItem | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data: categoriasData } = useQuery({
    queryKey: ['ensino', 'estudos', 'categorias'],
    queryFn: listEstudoCategorias,
  });

  const { data: celulasData } = useQuery({
    queryKey: ['celulas', 'estudos-form'],
    queryFn: () => listCelulas({ per_page: '100' }),
    enabled: modalOpen,
  });

  const categorias = categoriasData?.data ?? [];
  const gruposDisponiveis = celulasData?.data ?? [];

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['ensino', 'estudos', debouncedQ, categoriaFiltro, page, perPage, sortBy, sortDir],
    queryFn: () =>
      listEstudos({
        q: debouncedQ.trim() || undefined,
        categoria_id: categoriaFiltro || undefined,
        page,
        per_page: perPage,
        sort_by: sortBy,
        sort_dir: sortDir,
      }),
  });

  const estudos = data?.data ?? [];
  const meta = data?.meta ?? { page: 1, per_page: perPage, total: estudos.length, total_pages: 1 };

  const saveMut = useMutation({
    mutationFn: () => {
      const datasEfetivas = Array.from(
        new Set([
          ...formDatasPlanejadas,
          ...(novaDataPlanejada.trim() ? [novaDataPlanejada.trim()] : []),
        ]),
      ).sort();
      const payload = {
        titulo: formTitulo.trim(),
        texto_biblico: formTextoBiblico.trim() || null,
        categoria_id: formCategoriaId || null,
        temporada_serie: formTemporada.trim() || null,
        data_referencia: formDataRef || null,
        conteudo_html: formConteudo.trim() || null,
        datas_planejadas: datasEfetivas,
        grupo_ids: formGrupoIds,
        gerar_reunioes: formGerarReunioes,
      };
      return editingEstudo ? updateEstudo(editingEstudo.id, payload) : createEstudo(payload);
    },
    onSuccess: () => {
      setActionError(null);
      setModalOpen(false);
      setEditingEstudo(null);
      setNovaDataPlanejada('');
      void qc.invalidateQueries({ queryKey: ['ensino', 'estudos'] });
      void qc.invalidateQueries({ queryKey: ['celulas'] });
      void qc.invalidateQueries({ queryKey: ['celula'] });
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao salvar estudo.'),
  });

  const createCatMut = useMutation({
    mutationFn: () => createEstudoCategoria({ nome: novaCatNome.trim() }),
    onSuccess: (res) => {
      setActionError(null);
      setNovaCatNome('');
      setNovaCatOpen(false);
      setFormCategoriaId(res.data.id);
      void qc.invalidateQueries({ queryKey: ['ensino', 'estudos', 'categorias'] });
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao criar categoria.'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteEstudo(id),
    onSuccess: () => {
      setActionError(null);
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['ensino', 'estudos'] });
    },
    onError: (err: Error) => {
      setDeleteTarget(null);
      setActionError(err.message || 'Erro ao excluir estudo.');
    },
  });

  const deleteCatMut = useMutation({
    mutationFn: (id: string) => deleteEstudoCategoria(id),
    onSuccess: (_res, deletedId) => {
      setActionError(null);
      setDeleteCatTarget(null);
      if (categoriaFiltro === deletedId) setCategoriaFiltro('');
      if (formCategoriaId === deletedId) setFormCategoriaId('');
      void qc.invalidateQueries({ queryKey: ['ensino', 'estudos', 'categorias'] });
      void qc.invalidateQueries({ queryKey: ['ensino', 'estudos'] });
    },
    onError: (err: Error) => {
      setDeleteCatTarget(null);
      setActionError(err.message || 'Erro ao excluir categoria.');
    },
  });

  const canDeleteCategoria = (cat: EstudoCategoriaItem) =>
    canManage && (isGlobal || cat.escopo === 'LOCAL');
  const selectedFilterCat = categorias.find((c) => c.id === categoriaFiltro) ?? null;

  const marcarLidoMut = useMutation({
    mutationFn: (id: string) => marcarEstudoLido(id),
    onSuccess: (_res, id) => {
      setSelected((prev) => (prev && prev.id === id ? { ...prev, lido_pelo_usuario: true } : prev));
      void qc.invalidateQueries({ queryKey: ['ensino', 'estudos'] });
    },
  });

  function openCreateModal() {
    setEditingEstudo(null);
    setFormTitulo('');
    setFormTextoBiblico('');
    setFormCategoriaId('');
    setFormTemporada('');
    setFormDataRef('');
    setFormConteudo('');
    setFormDatasPlanejadas([]);
    setNovaDataPlanejada('');
    setFormGrupoIds([]);
    setFormGerarReunioes(false);
    setNovaCatOpen(false);
    setModalOpen(true);
  }

  function openEditModal(item: EstudoItem) {
    setEditingEstudo(item);
    setFormTitulo(item.titulo);
    setFormTextoBiblico(item.texto_biblico ?? '');
    setFormCategoriaId(item.categoria_id ?? '');
    setFormTemporada(item.temporada_serie ?? '');
    setFormDataRef(item.data_referencia ? item.data_referencia.slice(0, 10) : '');
    setFormConteudo(item.conteudo_html ?? '');
    setFormDatasPlanejadas((item.datas_planejadas ?? []).map((d) => d.slice(0, 10)));
    setNovaDataPlanejada('');
    setFormGrupoIds(item.grupo_ids ?? []);
    setFormGerarReunioes(
      (item.datas_planejadas?.length ?? 0) > 0 && (item.grupo_ids?.length ?? 0) > 0,
    );
    setNovaCatOpen(false);
    setModalOpen(true);
  }

  function handleSort(field: SortByField) {
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDir('asc');
    }
    setPage(1);
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    if (formTitulo.trim().length < 3) return;
    saveMut.mutate();
  }

  return (
    <div className="space-y-4">
      {/* Barra superior: busca, filtro categoria, resultados, colunas, per_page e + Adicionar estudo */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap flex-1 min-w-[240px] gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Buscar estudo ou temporada..."
              className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm"
            />
          </div>

          <select
            aria-label="Filtrar por categoria"
            value={categoriaFiltro}
            onChange={(e) => {
              setCategoriaFiltro(e.target.value);
              setPage(1);
            }}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="">Todas as categorias</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </select>
          {selectedFilterCat && canDeleteCategoria(selectedFilterCat) && (
            <button
              type="button"
              onClick={() => setDeleteCatTarget(selectedFilterCat)}
              aria-label={`Excluir categoria ${selectedFilterCat.nome}`}
              title={`Excluir categoria ${selectedFilterCat.nome}`}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 bg-white text-red-700"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-slate-700 mr-1">
            Resultados: {meta.total}
          </span>

          <select
            aria-label="Itens por página"
            value={perPage}
            onChange={(e) => {
              setPerPage(Number(e.target.value) as 20 | 50 | 100 | 200);
              setPage(1);
            }}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
          >
            {[20, 50, 100, 200].map((n) => (
              <option key={n} value={n}>
                {n} por página
              </option>
            ))}
          </select>

          <div ref={colsMenuRef} className="relative">
            <button
              type="button"
              aria-expanded={colsMenuOpen}
              aria-haspopup="menu"
              onClick={() => setColsMenuOpen((v) => !v)}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700"
            >
              <Columns3 className="h-4 w-4" /> Colunas
            </button>
            {colsMenuOpen && (
              <div role="menu" className="absolute right-0 mt-1 w-48 rounded-xl border border-slate-200 bg-white p-3 shadow-lg z-20 space-y-1">
                <label className="min-h-[44px] flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={visibleCols.categoria}
                    onChange={(e) =>
                      setVisibleCols((prev) => ({ ...prev, categoria: e.target.checked }))
                    }
                    className="h-4 w-4"
                  />
                  Categoria
                </label>
                <label className="min-h-[44px] flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={visibleCols.textoBiblico}
                    onChange={(e) =>
                      setVisibleCols((prev) => ({ ...prev, textoBiblico: e.target.checked }))
                    }
                    className="h-4 w-4"
                  />
                  Texto bíblico
                </label>
                <label className="min-h-[44px] flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={visibleCols.temporada}
                    onChange={(e) =>
                      setVisibleCols((prev) => ({ ...prev, temporada: e.target.checked }))
                    }
                    className="h-4 w-4"
                  />
                  Temporada/Série
                </label>
                <label className="min-h-[44px] flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={visibleCols.dataReferencia}
                    onChange={(e) =>
                      setVisibleCols((prev) => ({ ...prev, dataReferencia: e.target.checked }))
                    }
                    className="h-4 w-4"
                  />
                  Data referência
                </label>
                <label className="min-h-[44px] flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={visibleCols.criadoEm}
                    onChange={(e) =>
                      setVisibleCols((prev) => ({ ...prev, criadoEm: e.target.checked }))
                    }
                    className="h-4 w-4"
                  />
                  Criado em
                </label>
              </div>
            )}
          </div>

          {canManage && (
            <button
              type="button"
              onClick={openCreateModal}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-medium text-white"
            >
              <Plus className="h-4 w-4" /> Adicionar estudo
            </button>
          )}
        </div>
      </div>

      {/* Tabela de Estudos */}
      {actionError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {actionError}
        </div>
      )}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        {isLoading ? (
          <LoadingState label="Carregando estudos..." />
        ) : isError ? (
          <div className="p-4">
            <ErrorState
              title="Não foi possível carregar os estudos."
              error={error}
              onRetry={() => void refetch()}
            />
          </div>
        ) : estudos.length === 0 ? (
          <div className="p-4">
            <EmptyState
              compact
              title="Nenhum estudo encontrado."
              description="Ajuste os filtros ou cadastre um novo estudo bíblico."
            />
          </div>
        ) : isMobileViewport ? (
          <div className="divide-y divide-slate-100" data-testid="estudos-mobile-cards">
            {estudos.map((e) => {
              const canMutate = canManage && (isGlobal || e.escopo === 'LOCAL');
              return (
                <article key={e.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-semibold text-slate-900 text-sm">{e.titulo}</h3>
                      <p className="text-xs text-slate-500">
                        {e.codigo !== undefined ? `#${e.codigo} · ` : ''}
                        {e.categoria_nome ?? 'Sem categoria'}
                        {e.temporada_serie ? ` · ${e.temporada_serie}` : ''}
                      </p>
                    </div>
                    {e.escopo === 'PRESBITERIO' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 text-indigo-700 px-2 py-0.5 text-[11px] font-medium shrink-0">
                        <Globe className="h-3 w-3" /> Presbitério
                      </span>
                    )}
                  </div>
                  {(e.texto_biblico || e.data_referencia) && (
                    <p className="text-xs text-slate-600">
                      {e.texto_biblico ?? ''}
                      {e.texto_biblico && e.data_referencia ? ' · ' : ''}
                      {e.data_referencia ? formatDateOnlyPtBr(e.data_referencia) : ''}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setSelected(e)}
                      className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-700"
                    >
                      <Eye className="h-4 w-4" /> Visualizar
                    </button>
                    {canMutate && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditModal(e)}
                          className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-700"
                        >
                          <Pencil className="h-4 w-4" /> Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(e)}
                          className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 px-3 text-xs font-medium text-red-700"
                        >
                          <Trash2 className="h-4 w-4" /> Excluir
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => handleSort('titulo')}
                      className="inline-flex items-center gap-1 font-semibold hover:text-slate-800"
                    >
                      Nome <ArrowUpDown className="h-3.5 w-3.5" />
                    </button>
                  </th>
                  {visibleCols.categoria && (
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleSort('categoria')}
                        className="inline-flex items-center gap-1 font-semibold hover:text-slate-800"
                      >
                        Categoria <ArrowUpDown className="h-3.5 w-3.5" />
                      </button>
                    </th>
                  )}
                  {visibleCols.textoBiblico && <th className="px-4 py-3">Texto bíblico</th>}
                  {visibleCols.temporada && (
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleSort('temporada_serie')}
                        className="inline-flex items-center gap-1 font-semibold hover:text-slate-800"
                      >
                        Temporada/Série <ArrowUpDown className="h-3.5 w-3.5" />
                      </button>
                    </th>
                  )}
                  {visibleCols.dataReferencia && (
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleSort('data_referencia')}
                        className="inline-flex items-center gap-1 font-semibold hover:text-slate-800"
                      >
                        Data referência <ArrowUpDown className="h-3.5 w-3.5" />
                      </button>
                    </th>
                  )}
                  {visibleCols.criadoEm && (
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleSort('created_at')}
                        className="inline-flex items-center gap-1 font-semibold hover:text-slate-800"
                      >
                        Criado em <ArrowUpDown className="h-3.5 w-3.5" />
                      </button>
                    </th>
                  )}
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {estudos.map((e) => {
                  const canMutate = canManage && (isGlobal || e.escopo === 'LOCAL');
                  return (
                    <tr key={e.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-slate-900">{e.titulo}</span>
                          {e.codigo !== undefined && (
                            <span className="text-xs text-slate-400">#{e.codigo}</span>
                          )}
                          {e.escopo === 'PRESBITERIO' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 text-indigo-700 px-2 py-0.5 text-[11px] font-medium">
                              <Globe className="h-3 w-3" /> Presbitério
                            </span>
                          )}
                        </div>
                      </td>
                      {visibleCols.categoria && (
                        <td className="px-4 py-3 text-slate-700">
                          {e.categoria_nome ? (
                            <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
                              {e.categoria_nome}
                            </span>
                          ) : (
                            <span className="text-slate-400">Sem categoria</span>
                          )}
                        </td>
                      )}
                      {visibleCols.textoBiblico && (
                        <td className="px-4 py-3 text-slate-600">{e.texto_biblico || '—'}</td>
                      )}
                      {visibleCols.temporada && (
                        <td className="px-4 py-3 text-slate-600">{e.temporada_serie || '—'}</td>
                      )}
                      {visibleCols.dataReferencia && (
                        <td className="px-4 py-3 text-slate-600">
                          {e.data_referencia
                            ? formatDateOnlyPtBr(e.data_referencia)
                            : '—'}
                        </td>
                      )}
                      {visibleCols.criadoEm && (
                        <td className="px-4 py-3 text-slate-600">
                          {new Date(e.created_at).toLocaleDateString('pt-BR')}
                        </td>
                      )}
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelected(e)}
                            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                            aria-label={`Visualizar ${e.titulo}`}
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          {canMutate && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(e)}
                                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                                aria-label={`Editar ${e.titulo}`}
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(e)}
                                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 text-red-700"
                                aria-label={`Excluir ${e.titulo}`}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {meta.total_pages > 1 && (
          <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
            <span>
              Página {meta.page} de {meta.total_pages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="min-h-[44px] px-3 rounded-lg border border-slate-200 disabled:opacity-50"
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={page >= meta.total_pages}
                onClick={() => setPage((p) => p + 1)}
                className="min-h-[44px] px-3 rounded-lg border border-slate-200 disabled:opacity-50"
              >
                Próxima
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modal Visualizar */}
      {selected && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          onClick={() => setSelected(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white p-5 space-y-3"
            onClick={(ev) => ev.stopPropagation()}
          >
            <h3 className="text-lg font-semibold text-slate-900">{selected.titulo}</h3>
            <p className="text-xs text-slate-500">
              {selected.categoria_nome ?? 'Sem categoria'}
              {selected.temporada_serie ? ` • ${selected.temporada_serie}` : ''}
              {selected.texto_biblico ? ` • ${selected.texto_biblico}` : ''}
            </p>
            {(selected.datas_planejadas?.length ?? 0) > 0 && (
              <p className="text-xs text-slate-600">
                Datas planejadas:{' '}
                {selected.datas_planejadas!
                  .map((d) => formatDateOnlyPtBr(d))
                  .join(', ')}
              </p>
            )}
            {(selected.grupos?.length ?? 0) > 0 && (
              <p className="text-xs text-slate-600">
                Grupos vinculados: {selected.grupos!.map((g) => g.nome).join(', ')}
              </p>
            )}
            <p className="text-sm text-slate-700 whitespace-pre-wrap">
              {selected.conteudo_html ?? 'Sem conteúdo em texto.'}
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              {selected.lido_pelo_usuario ? (
                <span className="inline-flex items-center rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs font-semibold text-emerald-700">
                  Lido
                </span>
              ) : (
                <button
                  type="button"
                  disabled={marcarLidoMut.isPending}
                  onClick={() => marcarLidoMut.mutate(selected.id)}
                  className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium disabled:opacity-60"
                >
                  {marcarLidoMut.isPending ? 'Marcando...' : 'Marcar como lido'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-sm"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Adicionar / Editar Estudo */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleFormSubmit}
            className="w-full max-w-lg rounded-2xl bg-white p-5 space-y-3 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-slate-900">
                {editingEstudo ? 'Editar Estudo' : 'Adicionar Estudo'}
              </h3>
              <button
                type="button"
                aria-label="Fechar modal de estudo"
                onClick={() => setModalOpen(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div>
              <label htmlFor="estudo-titulo" className="block text-xs font-medium text-slate-600 mb-1">
                Nome / Título *
              </label>
              <input
                id="estudo-titulo"
                required
                minLength={3}
                value={formTitulo}
                onChange={(e) => setFormTitulo(e.target.value)}
                placeholder="Ex.: Fundamentos da Fé"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="estudo-categoria" className="text-xs font-medium text-slate-600">
                  Categoria
                </label>
                <button
                  type="button"
                  onClick={() => setNovaCatOpen((v) => !v)}
                  className="min-h-[44px] px-2 text-xs font-medium text-primary hover:underline"
                >
                  + Nova categoria
                </button>
              </div>
              <select
                id="estudo-categoria"
                value={formCategoriaId}
                onChange={(e) => setFormCategoriaId(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
              >
                <option value="">Sem categoria</option>
                {categorias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>

              {novaCatOpen && (
                <div className="mt-2 flex gap-2">
                  <input
                    value={novaCatNome}
                    onChange={(e) => setNovaCatNome(e.target.value)}
                    placeholder="Nome da nova categoria"
                    className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                  />
                  <button
                    type="button"
                    disabled={novaCatNome.trim().length < 2 || createCatMut.isPending}
                    onClick={() => createCatMut.mutate()}
                    className="min-h-[44px] px-3 rounded-xl bg-slate-900 text-white text-xs font-medium disabled:opacity-50"
                  >
                    Criar
                  </button>
                </div>
              )}

              {canManage && categorias.some(canDeleteCategoria) && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {categorias.filter(canDeleteCategoria).map((c) => (
                    <span
                      key={c.id}
                      className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 pl-2.5 pr-1 py-0.5 text-xs text-slate-700"
                    >
                      <span>{c.nome}</span>
                      <button
                        type="button"
                        aria-label={`Excluir categoria ${c.nome}`}
                        onClick={() => setDeleteCatTarget(c)}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full text-slate-500 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="estudo-temporada" className="block text-xs font-medium text-slate-600 mb-1">
                  Temporada / Série
                </label>
                <input
                  id="estudo-temporada"
                  value={formTemporada}
                  onChange={(e) => setFormTemporada(e.target.value)}
                  placeholder="Ex.: Temporada 2026"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label htmlFor="estudo-data" className="block text-xs font-medium text-slate-600 mb-1">
                  Data de referência
                </label>
                <input
                  id="estudo-data"
                  type="date"
                  value={formDataRef}
                  onChange={(e) => setFormDataRef(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>
            </div>

            <div>
              <label htmlFor="estudo-texto-biblico" className="block text-xs font-medium text-slate-600 mb-1">
                Texto bíblico (opcional)
              </label>
              <input
                id="estudo-texto-biblico"
                value={formTextoBiblico}
                onChange={(e) => setFormTextoBiblico(e.target.value)}
                placeholder="Ex.: Romanos 12:1-2"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>

            <div>
              <label htmlFor="estudo-conteudo" className="block text-xs font-medium text-slate-600 mb-1">
                Conteúdo / Resumo
              </label>
              <textarea
                id="estudo-conteudo"
                rows={4}
                value={formConteudo}
                onChange={(e) => setFormConteudo(e.target.value)}
                placeholder="Guia ou resumo do estudo..."
                className="w-full rounded-xl border border-slate-300 p-3 text-sm"
              />
            </div>

            <div className="rounded-xl border border-slate-200 p-3 space-y-2 bg-slate-50/50">
              <p className="text-xs font-medium text-slate-700">
                Planejamento opcional de datas e grupos (para séries ou estudos longos)
              </p>
              <div className="flex gap-2">
                <input
                  id="estudo-nova-data"
                  type="date"
                  aria-label="Adicionar data planejada"
                  value={novaDataPlanejada}
                  onChange={(e) => setNovaDataPlanejada(e.target.value)}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                />
                <button
                  type="button"
                  disabled={!novaDataPlanejada}
                  onClick={() => {
                    if (novaDataPlanejada && !formDatasPlanejadas.includes(novaDataPlanejada)) {
                      setFormDatasPlanejadas((prev) => [...prev, novaDataPlanejada].sort());
                    }
                    setNovaDataPlanejada('');
                  }}
                  className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-xs font-medium disabled:opacity-50"
                >
                  Adicionar data
                </button>
              </div>
              {formDatasPlanejadas.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {formDatasPlanejadas.map((d) => (
                    <span
                      key={d}
                      className="inline-flex items-center gap-1 rounded-full bg-white border border-slate-200 px-2.5 py-1 text-xs text-slate-700"
                    >
                      {formatDateOnlyPtBr(d)}
                      <button
                        type="button"
                        aria-label={`Remover data ${d}`}
                        onClick={() =>
                          setFormDatasPlanejadas((prev) => prev.filter((item) => item !== d))
                        }
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-500 hover:text-red-600"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {gruposDisponiveis.length > 0 && (
                <div className="space-y-1">
                  <span className="block text-xs text-slate-600">Grupos vinculados (opcional)</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-32 overflow-y-auto">
                    {gruposDisponiveis.map((g) => {
                      const checked = formGrupoIds.includes(g.id);
                      return (
                        <label
                          key={g.id}
                          className="min-h-[44px] flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setFormGrupoIds((prev) =>
                                checked ? prev.filter((id) => id !== g.id) : [...prev, g.id],
                              )
                            }
                          />
                          <span className="truncate">{g.nome}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {(formDatasPlanejadas.length > 0 || Boolean(novaDataPlanejada.trim())) && formGrupoIds.length > 0 && (
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={formGerarReunioes}
                    onChange={(e) => setFormGerarReunioes(e.target.checked)}
                  />
                  <span>Preparar reuniões automaticamente para as datas e grupos selecionados</span>
                </label>
              )}
            </div>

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
                disabled={formTitulo.trim().length < 3 || saveMut.isPending}
                className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium disabled:opacity-50"
              >
                {saveMut.isPending ? 'Salvando...' : 'Salvar'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Excluir estudo"
        description={`Deseja excluir o estudo "${deleteTarget?.titulo ?? ''}"?`}
        isLoading={deleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMut.mutate(deleteTarget.id)}
      />

      <ConfirmDeleteModal
        open={Boolean(deleteCatTarget)}
        title="Excluir categoria de estudo"
        description={`Deseja excluir a categoria "${deleteCatTarget?.nome ?? ''}"?`}
        isLoading={deleteCatMut.isPending}
        onCancel={() => setDeleteCatTarget(null)}
        onConfirm={() => deleteCatTarget && deleteCatMut.mutate(deleteCatTarget.id)}
      />
    </div>
  );
}
