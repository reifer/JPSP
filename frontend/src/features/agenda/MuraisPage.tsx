import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Globe, Pencil, Trash2 } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { FormField } from '../../components/ui/FormField';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { useAuth } from '../../contexts/AuthContext';
import { resolveAssetUrl } from '../../lib/api-client';
import { createMural, deleteMural, listMurais, MuralItem, updateMural } from './agendaApi';

export function MuraisPage() {
  const qc = useQueryClient();
  const { contextoAtivo } = useAuth();
  const isGlobal = contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL';
  const canManage = isGlobal || contextoAtivo?.papel_codigo === 'ADMIN_LOCAL';

  const [titulo, setTitulo] = useState('');
  const [texto, setTexto] = useState('');
  const [viewItem, setViewItem] = useState<MuralItem | null>(null);
  const [editing, setEditing] = useState<{ id: string; titulo: string; conteudo_texto: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MuralItem | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ['agenda', 'murais'], queryFn: listMurais });

  const mut = useMutation({
    mutationFn: () =>
      createMural({
        tipo_item: 'TEXTO',
        titulo,
        conteudo_texto: texto,
      }),
    onSuccess: () => {
      setActionError(null);
      setTitulo('');
      setTexto('');
      void qc.invalidateQueries({ queryKey: ['agenda', 'murais'] });
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao publicar aviso.'),
  });

  const updateMut = useMutation({
    mutationFn: () =>
      updateMural(editing!.id, {
        titulo: editing!.titulo || null,
        conteudo_texto: editing!.conteudo_texto,
      }),
    onSuccess: () => {
      setActionError(null);
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['agenda', 'murais'] });
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao atualizar aviso.'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteMural(id),
    onSuccess: () => {
      setActionError(null);
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['agenda', 'murais'] });
    },
    onError: (err: Error) => {
      setDeleteTarget(null);
      setActionError(err.message || 'Erro ao excluir aviso.');
    },
  });

  function handleEditSubmit(e: FormEvent) {
    e.preventDefault();
    if (editing) updateMut.mutate();
  }

  return (
    <div className="space-y-4">
      {canManage && (
        <div className="rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
          <FormField id="mural-novo-titulo" label="Título do aviso" srOnlyLabel>
            <input
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Título do aviso"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
          </FormField>
          <FormField id="mural-novo-texto" label="Conteúdo do aviso" srOnlyLabel>
            <textarea
              rows={2}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Conteúdo do aviso..."
              className="w-full rounded-xl border border-slate-300 p-3 text-sm"
            />
          </FormField>
          <Button
            variant="primary"
            disabled={!texto.trim() || mut.isPending}
            onClick={() => mut.mutate()}
          >
            Publicar Aviso
          </Button>
        </div>
      )}

      {actionError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {actionError}
        </div>
      )}

      {isLoading ? (
        <LoadingState label="Carregando mural de avisos..." />
      ) : isError ? (
        <ErrorState
          title="Não foi possível carregar o mural de avisos."
          error={error}
          onRetry={() => void refetch()}
        />
      ) : (data?.data ?? []).length === 0 ? (
        <EmptyState
          title="Nenhum aviso publicado."
          description="Os avisos locais e do presbitério aparecerão aqui."
        />
      ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(data?.data ?? []).map((m) => {
          const canMutateItem = canManage && (isGlobal || m.escopo === 'LOCAL');
          return (
            <div key={m.id} className="rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-semibold text-slate-900">{m.titulo ?? 'Aviso'}</h3>
                {m.escopo === 'PRESBITERIO' && (
                  <Badge variant="primary" icon={<Globe className="h-3 w-3" />}>
                    Presbitério
                  </Badge>
                )}
              </div>
              {m.conteudo_texto && <p className="text-sm text-slate-700">{m.conteudo_texto}</p>}
              {m.imagem_url && (
                <img
                  src={resolveAssetUrl(m.imagem_url) ?? m.imagem_url}
                  alt={m.titulo ?? 'Aviso'}
                  className="rounded-xl mt-2"
                />
              )}
              <div className="pt-2 border-t border-slate-100 flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setViewItem(m)}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                  aria-label="Visualizar aviso"
                >
                  <Eye className="h-4 w-4" />
                </button>
                {canMutateItem && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setEditing({
                          id: m.id,
                          titulo: m.titulo ?? '',
                          conteudo_texto: m.conteudo_texto ?? '',
                        })
                      }
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                      aria-label="Editar aviso"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(m)}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 text-red-700"
                      aria-label="Excluir aviso"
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

      <ModalDialog
        open={Boolean(viewItem)}
        onClose={() => setViewItem(null)}
        title={viewItem?.titulo ?? 'Aviso'}
      >
        {viewItem && (
          <div className="space-y-3 text-sm">
            {viewItem.conteudo_texto && <p className="text-slate-700">{viewItem.conteudo_texto}</p>}
            {viewItem.imagem_url && (
              <img
                src={resolveAssetUrl(viewItem.imagem_url) ?? viewItem.imagem_url}
                alt={viewItem.titulo ?? 'Aviso'}
                className="rounded-xl max-h-80 object-contain"
              />
            )}
            <div className="flex justify-end">
              <Button variant="secondary" onClick={() => setViewItem(null)}>
                Fechar
              </Button>
            </div>
          </div>
        )}
      </ModalDialog>

      <ModalDialog
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Editar Aviso"
        disableEscape={updateMut.isPending}
        closeOnBackdropClick={!updateMut.isPending}
      >
        {editing && (
          <form onSubmit={handleEditSubmit} className="space-y-3">
            <FormField id="mural-edit-titulo" label="Título">
              <input
                value={editing.titulo}
                onChange={(e) => setEditing({ ...editing, titulo: e.target.value })}
                placeholder="Título"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </FormField>
            <FormField id="mural-edit-texto" label="Conteúdo *">
              <textarea
                required
                rows={3}
                value={editing.conteudo_texto}
                onChange={(e) => setEditing({ ...editing, conteudo_texto: e.target.value })}
                className="w-full rounded-xl border border-slate-300 p-3 text-sm"
              />
            </FormField>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setEditing(null)}>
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
        title="Excluir aviso"
        description={`Deseja excluir o aviso "${deleteTarget?.titulo ?? 'Aviso'}"?`}
        isLoading={deleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}
