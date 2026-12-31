import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Filter, MapPin, Pencil, Plus, Search, Trash2, Users, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { GroupCoverImage } from '../../components/ui/GroupCoverImage';
import { ErrorState } from '../../components/ui/FeedbackStates';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { useAuth } from '../../contexts/AuthContext';
import { resolveAssetUrl } from '../../lib/api-client';
import { getLedCelulaIds } from '../../lib/rbac';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { archiveCelula, CelulaItem, listCelulaCategorias, listCelulas } from './celulasApi';

const DIA_LABELS: Record<string, string> = {
  DOMINGO: 'Domingo',
  SEGUNDA: 'Segunda',
  TERCA: 'Terça',
  QUARTA: 'Quarta',
  QUINTA: 'Quinta',
  SEXTA: 'Sexta',
  SABADO: 'Sábado',
};

const PERFIL_LABELS: Record<string, string> = {
  MASCULINO: 'Masculino',
  FEMININO: 'Feminino',
  AMBOS: 'Ambos',
};

const TURNO_LABELS: Record<string, string> = {
  MANHA: 'Manhã',
  TARDE: 'Tarde',
  NOITE: 'Noite',
  NAO_DEFINIDO: 'Não definido',
};

function toggleInArray(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export function CelulasListPage() {
  const { contextoAtivo, celulasLideradas } = useAuth();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const debouncedQ = useDebouncedValue(q, 300);
  const [categoriaIds, setCategoriaIds] = useState<string[]>([]);
  const [perfis, setPerfis] = useState<string[]>([]);
  const [diasSemana, setDiasSemana] = useState<string[]>([]);
  const [turnos, setTurnos] = useState<string[]>([]);
  const [horario, setHorario] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(20);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CelulaItem | null>(null);

  const isGlobalPresbiterio =
    contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL' && contextoAtivo?.modo === 'PRESBITERIO';
  const canCreate =
    contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL' ||
    contextoAtivo?.papel_codigo === 'ADMIN_LOCAL';
  const ledIds = getLedCelulaIds(celulasLideradas, contextoAtivo?.celula_id);
  const canArchive = canCreate;

  const archiveMut = useMutation({
    mutationFn: (id: string) => archiveCelula(id),
    onSuccess: () => {
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['celulas'] });
    },
  });

  const { data: categoriasData } = useQuery({
    queryKey: ['celulas', 'categorias'],
    queryFn: listCelulaCategorias,
  });

  const categoriasDisponiveis = categoriasData?.data ?? [];

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['celulas', 'list', debouncedQ, categoriaIds, perfis, diasSemana, turnos, horario, page, perPage],
    queryFn: () =>
      listCelulas({
        q: debouncedQ.trim() || undefined,
        categoria_ids: categoriaIds.length > 0 ? categoriaIds.join(',') : undefined,
        perfil_genero: perfis.length > 0 ? perfis.join(',') : undefined,
        dia_semana: diasSemana.length > 0 ? diasSemana.join(',') : undefined,
        turno: turnos.length > 0 ? turnos.join(',') : undefined,
        horario: horario.trim() || undefined,
        page: String(page),
        per_page: String(perPage),
      }),
  });

  const celulas = data?.data ?? [];
  const totalResultados = data?.meta?.total ?? celulas.length;
  const totalPages = data?.meta?.total_pages ?? 1;

  const activeFiltersCount =
    (q.trim() ? 1 : 0) +
    categoriaIds.length +
    perfis.length +
    diasSemana.length +
    turnos.length +
    (horario.trim() ? 1 : 0);

  function clearFilters() {
    setQ('');
    setCategoriaIds([]);
    setPerfis([]);
    setDiasSemana([]);
    setTurnos([]);
    setHorario('');
    setPage(1);
  }

  function renderFilters(idPrefix: string) {
    return (
      <div className="space-y-5">
        <div>
          <label htmlFor={`${idPrefix}-search`} className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
            Pesquisar
          </label>
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id={`${idPrefix}-search`}
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Nome, bairro ou descrição..."
              className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm"
            />
          </div>
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Categorias</p>
          {categoriasDisponiveis.length === 0 ? (
            <p className="text-xs text-slate-500">Nenhuma categoria cadastrada.</p>
          ) : (
            <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
              {categoriasDisponiveis.map((cat) => (
                <label
                  key={cat.id}
                  className="flex items-center gap-2.5 min-h-[44px] text-sm text-slate-700 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={categoriaIds.includes(cat.id)}
                    onChange={() => {
                      setCategoriaIds((prev) => toggleInArray(prev, cat.id));
                      setPage(1);
                    }}
                    className="h-4 w-4 rounded border-slate-300 text-primary"
                  />
                  <span className="truncate">{cat.nome}</span>
                </label>
              ))}
            </div>
          )}
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Sexo / Perfil</p>
          <div className="space-y-1.5">
            {Object.entries(PERFIL_LABELS).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2.5 min-h-[44px] text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={perfis.includes(key)}
                  onChange={() => {
                    setPerfis((prev) => toggleInArray(prev, key));
                    setPage(1);
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-primary"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Dia da semana</p>
          <div className="space-y-1.5">
            {Object.entries(DIA_LABELS).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2.5 min-h-[44px] text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={diasSemana.includes(key)}
                  onChange={() => {
                    setDiasSemana((prev) => toggleInArray(prev, key));
                    setPage(1);
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-primary"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Horário</p>
          <div className="space-y-1.5 mb-2.5">
            {Object.entries(TURNO_LABELS).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2.5 min-h-[44px] text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={turnos.includes(key)}
                  onChange={() => {
                    setTurnos((prev) => toggleInArray(prev, key));
                    setPage(1);
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-primary"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
          <label htmlFor={`${idPrefix}-horario`} className="block text-xs text-slate-600 mb-1">
            Horário específico
          </label>
          <input
            id={`${idPrefix}-horario`}
            type="time"
            value={horario}
            onChange={(e) => {
              setHorario(e.target.value);
              setPage(1);
            }}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
          />
        </div>

        {activeFiltersCount > 0 && (
          <button
            type="button"
            onClick={clearFilters}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Limpar filtros
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <p className="text-sm font-medium text-slate-700">
            {isLoading ? 'Carregando grupos...' : `Resultados: ${totalResultados}`}
          </p>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="lg:hidden min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700"
          >
            <Filter className="h-4 w-4" />
            Filtros
            {activeFiltersCount > 0 && (
              <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-white">
                {activeFiltersCount}
              </span>
            )}
          </button>
        </div>

        {canCreate && (
          <Link
            to="/celulas/nova"
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-white"
          >
            <Plus className="h-4 w-4" /> Novo Grupo
          </Link>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-5 items-start">
        <aside className="hidden lg:block rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          {renderFilters('desktop')}
        </aside>

        <div>
          {isLoading ? (
            <div
              role="status"
              aria-label="Carregando grupos"
              className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4"
            >
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-sm animate-pulse"
                >
                  <div className="h-36 bg-slate-200" />
                  <div className="p-4 space-y-3">
                    <div className="h-4 bg-slate-200 rounded w-2/3" />
                    <div className="h-3 bg-slate-100 rounded w-1/2" />
                    <div className="flex gap-2">
                      <div className="h-5 bg-slate-100 rounded-full w-16" />
                      <div className="h-5 bg-slate-100 rounded-full w-20" />
                    </div>
                    <div className="pt-2 border-t border-slate-100 flex justify-between">
                      <div className="h-4 bg-slate-100 rounded w-20" />
                      <div className="h-4 bg-slate-100 rounded w-16" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : isError ? (
            <ErrorState
              title="Não foi possível carregar os grupos."
              error={error}
              onRetry={() => void refetch()}
            />
          ) : celulas.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-4">
              <div className="space-y-1">
                <p className="text-base font-semibold text-slate-900">Resultados: 0</p>
                <p className="text-sm text-slate-500">
                  {activeFiltersCount > 0
                    ? 'Nenhum grupo encontrado com os filtros selecionados.'
                    : 'Nenhum grupo cadastrado até o momento.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3">
                {activeFiltersCount > 0 && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700"
                  >
                    Limpar filtros
                  </button>
                )}
                {canCreate && (
                  <Link
                    to="/celulas/nova"
                    className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-white"
                  >
                    <Plus className="h-4 w-4" /> Adicionar grupo
                  </Link>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {celulas.map((c) => {
                const avatarResolved = resolveAssetUrl(c.avatar_url);
                const categorias = c.categorias ?? [];
                const lideres = c.lideres ?? [];
                const diaFormatado = DIA_LABELS[c.dia_semana] ?? c.dia_semana;
                const turnoFormatado = c.turno ? TURNO_LABELS[c.turno] ?? c.turno : '';
                const perfilFormatado = PERFIL_LABELS[c.perfil_genero] ?? c.perfil_genero;

                return (
                  <div
                    key={c.id}
                    className="rounded-2xl bg-white border border-slate-200 shadow-sm hover:border-primary transition flex flex-col justify-between overflow-hidden"
                  >
                    <Link to={`/celulas/${c.id}`} className="block">
                      <div className="relative">
                        <GroupCoverImage
                          nome={c.nome}
                          capaUrl={c.capa_url}
                          className="rounded-none border-0 border-b border-slate-200"
                        />
                        <span
                          className={`absolute top-2.5 right-2.5 rounded-full px-2.5 py-0.5 text-xs font-semibold shadow-sm ${
                            c.status === 'ATIVO'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {c.status}
                        </span>
                        {avatarResolved && (
                          <img
                            src={avatarResolved}
                            alt={`Avatar de ${c.nome}`}
                            className="absolute -bottom-5 left-4 h-11 w-11 rounded-full object-cover border-2 border-white shadow bg-white"
                          />
                        )}
                      </div>

                      <div className={`p-4 space-y-3 ${avatarResolved ? 'pt-7' : ''}`}>
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="font-semibold text-slate-900 truncate">{c.nome}</h3>
                            {c.codigo !== undefined && (
                              <span className="text-xs text-slate-400 shrink-0">#{c.codigo}</span>
                            )}
                          </div>
                          {isGlobalPresbiterio && c.igreja_nome && (
                            <p className="text-xs text-primary font-medium truncate">{c.igreja_nome}</p>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                            {perfilFormatado}
                          </span>
                          {categorias.slice(0, 3).map((cat) => (
                            <span
                              key={cat.id}
                              className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary"
                            >
                              {cat.nome}
                            </span>
                          ))}
                          {categorias.length > 3 && (
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                              +{categorias.length - 3}
                            </span>
                          )}
                        </div>

                        <div className="text-xs text-slate-600 space-y-1">
                          <p>
                            {diaFormatado}
                            {c.horario ? ` às ${c.horario.slice(0, 5)}` : ''}
                            {turnoFormatado ? ` (${turnoFormatado})` : ''}
                          </p>
                          {c.bairro && (
                            <p className="inline-flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5 shrink-0" /> {c.bairro}
                            </p>
                          )}
                        </div>

                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-600">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {lideres.length > 0 ? (
                              <>
                                <UserAvatar
                                  nome={lideres[0]!.nome_completo}
                                  fotoUrl={lideres[0]!.foto_url}
                                  size="sm"
                                />
                                <span className="truncate">
                                  {lideres.map((l) => l.nome_completo.split(' ')[0]).join(', ')}
                                </span>
                              </>
                            ) : (
                              <span className="text-slate-400">Sem líder definido</span>
                            )}
                          </div>
                          <span className="inline-flex items-center gap-1 font-medium shrink-0">
                            <Users className="h-4 w-4" /> {c.total_membros ?? 0} membros
                          </span>
                        </div>
                      </div>
                    </Link>

                    <div className="px-4 py-2.5 border-t border-slate-100 flex items-center justify-end gap-2 bg-slate-50/50">
                      <Link
                        to={`/celulas/${c.id}`}
                        className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700"
                      >
                        <Eye className="h-3.5 w-3.5" /> Visualizar
                      </Link>
                      {(canCreate ||
                        (contextoAtivo?.papel_codigo === 'LIDER_CELULA' && ledIds.has(c.id))) && (
                        <Link
                          to={`/celulas/${c.id}/editar`}
                          className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700"
                        >
                          <Pencil className="h-3.5 w-3.5" /> Editar
                        </Link>
                      )}
                      {canArchive && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(c)}
                          className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 text-xs font-medium text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Arquivar
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {!isLoading && !isError && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <select
                aria-label="Grupos por página"
                value={perPage}
                onChange={(e) => {
                  setPerPage(Number(e.target.value));
                  setPage(1);
                }}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-2.5"
              >
                {[12, 20, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n} por página
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-2">
                <span>
                  Página {data?.meta?.page ?? page} de {totalPages}
                </span>
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white font-medium text-slate-700 disabled:opacity-40"
                >
                  Anterior
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white font-medium text-slate-700 disabled:opacity-40"
                >
                  Próxima
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end lg:hidden"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-white h-full p-5 overflow-y-auto space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-semibold text-slate-900">Filtros de Grupos</h3>
              <button
                type="button"
                aria-label="Fechar filtros"
                onClick={() => setDrawerOpen(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderFilters('mobile')}
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="w-full min-h-[44px] rounded-xl bg-primary text-white text-sm font-medium"
            >
              Aplicar
            </button>
          </div>
        </div>
      )}

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Arquivar grupo"
        description={`Deseja realmente arquivar o grupo "${deleteTarget?.nome ?? ''}"?`}
        confirmLabel="Arquivar"
        isLoading={archiveMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && archiveMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}
