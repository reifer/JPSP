import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Eye, Globe, Pencil, Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { FormField } from '../../components/ui/FormField';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { Tabs } from '../../components/ui/Tabs';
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
  const isGlobal = contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL';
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
  const [actionError, setActionError] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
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
      setActionError(null);
      setNovoTitulo('');
      void qc.invalidateQueries({ queryKey: ['agenda', 'eventos'] });
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao criar evento.'),
  });

  const updateMut = useMutation({
    mutationFn: () =>
      updateEvento(editing!.id, {
        titulo: editing!.titulo,
        local_nome: editing!.local_nome || null,
        status: editing!.status,
      }),
    onSuccess: () => {
      setActionError(null);
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['agenda', 'eventos'] });
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao atualizar evento.'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteEvento(id),
    onSuccess: () => {
      setActionError(null);
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['agenda', 'eventos'] });
    },
    onError: (err: Error) => {
      setDeleteTarget(null);
      setActionError(err.message || 'Erro ao excluir evento.');
    },
  });

  const dupMut = useMutation({
    mutationFn: (id: string) => duplicarEvento(id),
    onSuccess: () => {
      setActionError(null);
      setStatus('RASCUNHO');
      void qc.invalidateQueries({ queryKey: ['agenda', 'eventos'] });
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao duplicar evento.'),
  });

  function handleEditSubmit(e: FormEvent) {
    e.preventDefault();
    if (editing) updateMut.mutate();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs
          variant="filter"
          ariaLabel="Filtrar eventos por status"
          activeKey={status}
          onChange={(st) => setStatus(st as 'PUBLICADO' | 'RASCUNHO' | 'ARQUIVADO')}
          items={[
            { key: 'PUBLICADO', label: 'Publicados' },
            { key: 'RASCUNHO', label: 'Rascunhos' },
            { key: 'ARQUIVADO', label: 'Arquivados' },
          ]}
          className="pb-0"
        />

        {canManage && (
          <div className="flex gap-2">
            <label htmlFor="novo-evento-rapido" className="sr-only">
              Novo evento rápido
            </label>
            <input
              id="novo-evento-rapido"
              value={novoTitulo}
              onChange={(e) => setNovoTitulo(e.target.value)}
              placeholder="Novo evento rápido..."
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
            />
            <Button
              variant="primary"
              disabled={novoTitulo.length < 2 || createMut.isPending}
              onClick={() => createMut.mutate()}
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> Criar
            </Button>
          </div>
        )}
      </div>

      {actionError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {actionError}
        </div>
      )}

      {isLoading ? (
        <LoadingState label="Carregando eventos..." />
      ) : isError ? (
        <ErrorState
          title="Não foi possível carregar os eventos."
          error={error}
          onRetry={() => void refetch()}
        />
      ) : (data?.data ?? []).length === 0 ? (
        <EmptyState
          title="Nenhum evento encontrado nesta aba."
          description="Altere o status selecionado ou crie um novo evento."
        />
      ) : (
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
                  <Badge variant="primary" icon={<Globe className="h-3 w-3" />}>
                    Presbitério
                  </Badge>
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
      )}

      <ModalDialog
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Editar Evento"
        disableEscape={updateMut.isPending}
        closeOnBackdropClick={!updateMut.isPending}
      >
        {editing && (
          <form onSubmit={handleEditSubmit} className="space-y-3">
            <FormField id="edit-evento-titulo" label="Título do evento *">
              <input
                required
                value={editing.titulo}
                onChange={(e) => setEditing({ ...editing, titulo: e.target.value })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </FormField>
            <FormField id="edit-evento-local" label="Local">
              <input
                value={editing.local_nome}
                onChange={(e) => setEditing({ ...editing, local_nome: e.target.value })}
                placeholder="Local"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </FormField>
            <FormField id="edit-evento-status" label="Status do evento">
              <select
                value={editing.status}
                onChange={(e) =>
                  setEditing({ ...editing, status: e.target.value as 'PUBLICADO' | 'RASCUNHO' | 'ARQUIVADO' })
                }
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              >
                <option value="PUBLICADO">Publicado</option>
                <option value="RASCUNHO">Rascunho</option>
                <option value="ARQUIVADO">Arquivado</option>
              </select>
            </FormField>
            <div className="flex justify-end gap-2 pt-2">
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
        title="Excluir evento"
        description={`Deseja realmente excluir o evento "${deleteTarget?.titulo ?? ''}"?`}
        isLoading={deleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}
