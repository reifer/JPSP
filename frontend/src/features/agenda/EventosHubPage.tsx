import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Eye, Globe, Pencil, Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { useAuth } from '../../contexts/AuthContext';
import {
  createEvento,
  deleteEvento,
  duplicarEvento,
  EventoItem,
  listEventos,
  updateEvento,
} from './agendaApi';

export function EventosHubPage() {
  const qc = useQueryClient();
  const { contextoAtivo } = useAuth();
  const isGlobal =
    contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL' ||
    contextoAtivo?.papel_codigo === 'DIRETORIA_PRESBITERIO';
  const canManage = isGlobal || contextoAtivo?.papel_codigo === 'ADMIN_LOCAL';

  const [status, setStatus] = useState<'PUBLICADO' | 'RASCUNHO' | 'ARQUIVADO'>('PUBLICADO');
  const [novoTitulo, setNovoTitulo] = useState('');
  const [editing, setEditing] = useState<{
    id: string;
    titulo: string;
    local_nome: string;
    status: 'PUBLICADO' | 'RASCUNHO' | 'ARQUIVADO';
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EventoItem | null>(null);

  const { data } = useQuery({
    queryKey: ['agenda', 'eventos', status],
    queryFn: () => listEventos(status),
  });

  const createMut = useMutation({
    mutationFn: () =>
      createEvento({
        titulo: novoTitulo,
        inicio_em: new Date(Date.now() + 7 * 86400_000).toISOString(),
        status: 'PUBLICADO',
      }),
    onSuccess: () => {
      setNovoTitulo('');
      void qc.invalidateQueries({ queryKey: ['agenda', 'eventos'] });
    },
  });

  const updateMut = useMutation({
    mutationFn: () =>
      updateEvento(editing!.id, {
        titulo: editing!.titulo,
        local_nome: editing!.local_nome || null,
        status: editing!.status,
      }),
    onSuccess: () => {
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['agenda', 'eventos'] });
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteEvento(id),
    onSuccess: () => {
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['agenda', 'eventos'] });
    },
  });

  const dupMut = useMutation({
    mutationFn: (id: string) => duplicarEvento(id),
    onSuccess: () => {
      setStatus('RASCUNHO');
      void qc.invalidateQueries({ queryKey: ['agenda', 'eventos'] });
    },
  });

  function handleEditSubmit(e: FormEvent) {
    e.preventDefault();
    if (editing) updateMut.mutate();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          {(['PUBLICADO', 'RASCUNHO', 'ARQUIVADO'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatus(st)}
              className={`min-h-[44px] px-3.5 rounded-xl text-sm font-medium ${
                status === st ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        {canManage && (
          <div className="flex gap-2">
            <input
              value={novoTitulo}
              onChange={(e) => setNovoTitulo(e.target.value)}
              placeholder="Novo evento rápido..."
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
            />
            <button
              type="button"
              disabled={novoTitulo.length < 2 || createMut.isPending}
              onClick={() => createMut.mutate()}
              className="min-h-[44px] inline-flex items-center gap-1 rounded-xl bg-primary px-4 text-sm font-medium text-white disabled:opacity-50"
            >
              <Plus className="h-4 w-4" /> Criar
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(data?.data ?? []).map((ev) => {
          const canMutateItem = canManage && (isGlobal || ev.escopo === 'LOCAL');
          return (
            <div key={ev.id} className="rounded-2xl bg-white p-4 border border-slate-200 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <Link to={`/agenda/eventos/${ev.id}`} className="font-semibold text-slate-900 hover:text-primary">
                  {ev.titulo}
                </Link>
                {ev.escopo === 'PRESBITERIO' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 text-indigo-700 px-2.5 py-0.5 text-xs font-medium">
                    <Globe className="h-3 w-3" /> Presbitério
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                {new Date(ev.inicio_em).toLocaleString('pt-BR')} • {ev.local_nome ?? 'Local ainda não definido'}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                <span className="text-slate-600">
                  {ev.vagas_ocupadas} inscritos {ev.limite_vagas ? `/ ${ev.limite_vagas}` : ''}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Link
                    to={`/agenda/eventos/${ev.id}`}
                    className="min-h-[44px] inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 text-slate-700 font-medium"
                  >
                    <Eye className="h-3.5 w-3.5" /> Visualizar
                  </Link>
                  {canMutateItem && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setEditing({
                            id: ev.id,
                            titulo: ev.titulo,
                            local_nome: ev.local_nome ?? '',
                            status: ev.status,
                          })
                        }
                        className="min-h-[44px] inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 text-slate-700 font-medium"
                      >
                        <Pencil className="h-3.5 w-3.5" /> Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => dupMut.mutate(ev.id)}
                        className="min-h-[44px] inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 text-slate-700 font-medium"
                      >
                        <Copy className="h-3.5 w-3.5" /> Duplicar
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(ev)}
                        className="min-h-[44px] inline-flex items-center gap-1 rounded-xl border border-red-200 px-2.5 text-red-700 font-medium"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Excluir
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleEditSubmit} className="w-full max-w-md rounded-2xl bg-white p-5 space-y-3">
            <h3 className="font-semibold text-slate-900">Editar Evento</h3>
            <input
              required
              value={editing.titulo}
              onChange={(e) => setEditing({ ...editing, titulo: e.target.value })}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <input
              value={editing.local_nome}
              onChange={(e) => setEditing({ ...editing, local_nome: e.target.value })}
              placeholder="Local"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <select
              value={editing.status}
              onChange={(e) =>
                setEditing({ ...editing, status: e.target.value as 'PUBLICADO' | 'RASCUNHO' | 'ARQUIVADO' })
              }
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            >
              <option value="PUBLICADO">PUBLICADO</option>
              <option value="RASCUNHO">RASCUNHO</option>
              <option value="ARQUIVADO">ARQUIVADO</option>
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={updateMut.isPending}
                className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium"
              >
                Salvar
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Excluir evento"
        description={`Deseja realmente excluir o evento "${deleteTarget?.titulo ?? ''}"?`}
        isLoading={deleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}
