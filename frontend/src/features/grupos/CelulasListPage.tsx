import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Filter, MapPin, Pencil, Plus, Search, Trash2, Users, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { useAuth } from '../../contexts/AuthContext';
import { archiveCelula, CelulaItem, listCelulas } from './celulasApi';

export function CelulasListPage() {
  const { contextoAtivo } = useAuth();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [diaSemana, setDiaSemana] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CelulaItem | null>(null);

  const isGlobalPresbiterio =
    contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL' && contextoAtivo?.modo === 'PRESBITERIO';
  const canCreate =
    contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL' ||
    contextoAtivo?.papel_codigo === 'ADMIN_LOCAL' ||
    contextoAtivo?.papel_codigo === 'LIDER_CELULA';
  const canArchive =
    contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL' ||
    contextoAtivo?.papel_codigo === 'ADMIN_LOCAL';

  const archiveMut = useMutation({
    mutationFn: (id: string) => archiveCelula(id),
    onSuccess: () => {
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['celulas'] });
    },
  });

  const { data, isLoading } = useQuery({
    queryKey: ['celulas', 'list', q, diaSemana],
    queryFn: () => listCelulas({ q, dia_semana: diaSemana || undefined }),
  });

  const celulas = data?.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 min-w-[220px] gap-2">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar célula ou bairro..."
              className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm"
            />
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700"
          >
            <Filter className="h-4 w-4" />
            Filtros
          </button>
        </div>

        {canCreate && (
          <Link
            to="/celulas/nova"
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-white"
          >
            <Plus className="h-4 w-4" /> Nova Célula
          </Link>
        )}
      </div>

      {isLoading ? (
        <p className="text-sm text-slate-500 py-8 text-center">Carregando células...</p>
      ) : celulas.length === 0 ? (
        <p className="text-sm text-slate-500 py-8 text-center bg-white rounded-2xl border border-slate-200">
          Nenhuma célula encontrada.
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {celulas.map((c) => (
            <div
              key={c.id}
              className="rounded-2xl bg-white p-4 border border-slate-200 shadow-sm hover:border-primary transition flex flex-col justify-between space-y-3"
            >
              <Link to={`/celulas/${c.id}`} className="space-y-3 block">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-slate-900">{c.nome}</h3>
                    {isGlobalPresbiterio && (
                      <p className="text-xs text-primary font-medium">{c.igreja_nome}</p>
                    )}
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      c.status === 'ATIVO'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {c.status}
                  </span>
                </div>

                <div className="text-xs text-slate-600 space-y-1">
                  <p>
                    {c.dia_semana} {c.horario ? `às ${c.horario.slice(0, 5)}` : ''}
                  </p>
                  {c.bairro && (
                    <p className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" /> {c.bairro}
                    </p>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1 font-medium">
                    <Users className="h-4 w-4" /> {c.total_membros ?? 0} membros
                  </span>
                  <span>
                    {c.ultima_reuniao_em
                      ? `Última: ${new Date(c.ultima_reuniao_em).toLocaleDateString('pt-BR')}`
                      : 'Sem reuniões'}
                  </span>
                </div>
              </Link>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                <Link
                  to={`/celulas/${c.id}`}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-700"
                >
                  <Eye className="h-3.5 w-3.5" /> Visualizar
                </Link>
                {canCreate && (
                  <Link
                    to={`/celulas/${c.id}/editar`}
                    className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-700"
                  >
                    <Pencil className="h-3.5 w-3.5" /> Editar
                  </Link>
                )}
                {canArchive && (
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(c)}
                    className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 px-3 text-xs font-medium text-red-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Arquivar
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {drawerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end" onClick={() => setDrawerOpen(false)}>
          <div className="w-full max-w-sm bg-white h-full p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-semibold text-slate-900">Filtros de Células</h3>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Dia da Semana</label>
              <select
                value={diaSemana}
                onChange={(e) => setDiaSemana(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              >
                <option value="">Todos</option>
                {['DOMINGO', 'SEGUNDA', 'TERCA', 'QUARTA', 'QUINTA', 'SEXTA', 'SABADO'].map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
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
        title="Arquivar célula"
        description={`Deseja realmente arquivar a célula "${deleteTarget?.nome ?? ''}"?`}
        confirmLabel="Arquivar"
        isLoading={archiveMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && archiveMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}
