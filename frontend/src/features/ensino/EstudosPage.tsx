import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Globe, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { useAuth } from '../../contexts/AuthContext';
import { createEstudo, deleteEstudo, EstudoItem, listEstudos, updateEstudo } from './ensinoApi';

export function EstudosPage() {
  const qc = useQueryClient();
  const { contextoAtivo } = useAuth();
  const isGlobal =
    contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL' ||
    contextoAtivo?.papel_codigo === 'DIRETORIA_PRESBITERIO';
  const canManage = isGlobal || contextoAtivo?.papel_codigo === 'ADMIN_LOCAL';

  const [q, setQ] = useState('');
  const [titulo, setTitulo] = useState('');
  const [conteudo, setConteudo] = useState('');
  const [selected, setSelected] = useState<EstudoItem | null>(null);
  const [editing, setEditing] = useState<{ id: string; titulo: string; conteudo_html: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EstudoItem | null>(null);

  const { data } = useQuery({
    queryKey: ['ensino', 'estudos', q],
    queryFn: () => listEstudos(q || undefined),
  });

  const createMut = useMutation({
    mutationFn: () => createEstudo({ titulo, conteudo_html: conteudo }),
    onSuccess: () => {
      setTitulo('');
      setConteudo('');
      void qc.invalidateQueries({ queryKey: ['ensino', 'estudos'] });
    },
  });

  const updateMut = useMutation({
    mutationFn: () =>
      updateEstudo(editing!.id, {
        titulo: editing!.titulo,
        conteudo_html: editing!.conteudo_html,
      }),
    onSuccess: () => {
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['ensino', 'estudos'] });
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteEstudo(id),
    onSuccess: () => {
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['ensino', 'estudos'] });
    },
  });

  function handleEditSubmit(e: FormEvent) {
    e.preventDefault();
    if (editing) updateMut.mutate();
  }

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar estudo ou palavra-chave..."
          className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm"
        />
      </div>

      {canManage && (
        <div className="rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
          <input
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            placeholder="Título do novo estudo"
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
          <textarea
            rows={2}
            value={conteudo}
            onChange={(e) => setConteudo(e.target.value)}
            placeholder="Conteúdo / guia de estudo..."
            className="w-full rounded-xl border border-slate-300 p-3 text-sm"
          />
          <button
            type="button"
            disabled={titulo.length < 2 || createMut.isPending}
            onClick={() => createMut.mutate()}
            className="min-h-[44px] inline-flex items-center gap-1 rounded-xl bg-primary px-4 text-sm font-medium text-white disabled:opacity-50"
          >
            <Plus className="h-4 w-4" /> Publicar Estudo
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(data?.data ?? []).map((e) => {
          const canMutate = canManage && (isGlobal || e.escopo === 'LOCAL');
          return (
            <div
              key={e.id}
              className="rounded-2xl bg-white p-4 border border-slate-200 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-semibold text-slate-900">{e.titulo}</h3>
                {e.escopo === 'PRESBITERIO' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 text-indigo-700 px-2.5 py-0.5 text-xs font-medium">
                    <Globe className="h-3 w-3" /> Presbitério
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                {e.categoria_nome ?? 'Geral'} • {new Date(e.created_at).toLocaleDateString('pt-BR')}
              </p>
              <div className="pt-2 border-t border-slate-100 flex justify-end gap-1.5">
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
                      onClick={() =>
                        setEditing({
                          id: e.id,
                          titulo: e.titulo,
                          conteudo_html: e.conteudo_html ?? '',
                        })
                      }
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
            </div>
          );
        })}
      </div>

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
            <p className="text-sm text-slate-700 whitespace-pre-wrap">
              {selected.conteudo_html ?? 'Sem conteúdo em texto.'}
            </p>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-sm"
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleEditSubmit} className="w-full max-w-md rounded-2xl bg-white p-5 space-y-3">
            <h3 className="font-semibold text-slate-900">Editar Estudo</h3>
            <input
              required
              value={editing.titulo}
              onChange={(e) => setEditing({ ...editing, titulo: e.target.value })}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <textarea
              rows={4}
              value={editing.conteudo_html}
              onChange={(e) => setEditing({ ...editing, conteudo_html: e.target.value })}
              className="w-full rounded-xl border border-slate-300 p-3 text-sm"
            />
            <div className="flex justify-end gap-2">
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
        title="Excluir estudo"
        description={`Deseja excluir o estudo "${deleteTarget?.titulo ?? ''}"?`}
        isLoading={deleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}
