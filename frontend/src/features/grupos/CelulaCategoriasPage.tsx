import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Pencil, Trash2 } from 'lucide-react';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import {
  createCelulaCategoria,
  deleteCelulaCategoria,
  listCelulaCategorias,
  updateCelulaCategoria,
} from './celulasApi';

export function CelulaCategoriasPage() {
  const qc = useQueryClient();
  const [nome, setNome] = useState('');
  const [descricao, setDescricao] = useState('');
  const [editing, setEditing] = useState<{ id: string; nome: string; descricao: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    nome: string;
    totalCelulas: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { data } = useQuery({ queryKey: ['celulas', 'categorias'], queryFn: listCelulaCategorias });

  const createMut = useMutation({
    mutationFn: () =>
      createCelulaCategoria({ nome, descricao: descricao.trim() || undefined }),
    onSuccess: () => {
      setNome('');
      setDescricao('');
      setError(null);
      void qc.invalidateQueries({ queryKey: ['celulas', 'categorias'] });
    },
    onError: (err: Error) => setError(err.message),
  });

  const updateMut = useMutation({
    mutationFn: () =>
      updateCelulaCategoria(editing!.id, {
        nome: editing!.nome,
        descricao: editing!.descricao.trim() || null,
      }),
    onSuccess: () => {
      setEditing(null);
      setError(null);
      void qc.invalidateQueries({ queryKey: ['celulas', 'categorias'] });
    },
    onError: (err: Error) => setError(err.message),
  });

  const deleteMut = useMutation({
    mutationFn: (target: { id: string; totalCelulas: number }) =>
      deleteCelulaCategoria(target.id, { desvincular: target.totalCelulas > 0 }),
    onSuccess: () => {
      setDeleteTarget(null);
      setError(null);
      void qc.invalidateQueries({ queryKey: ['celulas', 'categorias'] });
    },
    onError: (err: Error) => {
      setDeleteTarget(null);
      setError(err.message);
    },
  });

  return (
    <div className="rounded-2xl bg-white p-5 border border-slate-200 space-y-4">
      {error && (
        <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}
      <div className="space-y-2">
        <div className="flex gap-2">
          <label htmlFor="celula-cat-nome" className="sr-only">Nova categoria customizada</label>
          <input
            id="celula-cat-nome"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Nova categoria customizada"
            className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
          <button
            type="button"
            disabled={!nome.trim() || createMut.isPending}
            onClick={() => createMut.mutate()}
            className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium disabled:opacity-50"
          >
            Criar
          </button>
        </div>
        <label htmlFor="celula-cat-descricao" className="sr-only">Descrição da categoria (opcional)</label>
        <input
          id="celula-cat-descricao"
          value={descricao}
          onChange={(e) => setDescricao(e.target.value)}
          placeholder="Descrição (opcional)"
          className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
        />
      </div>

      <ul className="divide-y divide-slate-100 text-sm">
        {(data?.data ?? []).map((c) => (
          <li key={c.id} className="py-3 flex items-center justify-between gap-2">
            {editing?.id === c.id ? (
              <div className="flex flex-1 flex-col gap-2">
                <div className="flex gap-2">
                  <label htmlFor={`edit-celula-cat-${c.id}`} className="sr-only">Nome da categoria</label>
                  <input
                    id={`edit-celula-cat-${c.id}`}
                    value={editing.nome}
                    onChange={(e) => setEditing({ ...editing, nome: e.target.value })}
                    className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => updateMut.mutate()}
                    className="min-h-[44px] px-3 rounded-xl bg-primary text-white text-xs font-medium"
                  >
                    Salvar
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(null)}
                    className="min-h-[44px] px-3 rounded-xl border border-slate-300 text-xs"
                  >
                    Cancelar
                  </button>
                </div>
                <label htmlFor={`edit-celula-cat-desc-${c.id}`} className="sr-only">Descrição da categoria</label>
                <input
                  id={`edit-celula-cat-desc-${c.id}`}
                  value={editing.descricao}
                  onChange={(e) => setEditing({ ...editing, descricao: e.target.value })}
                  placeholder="Descrição (opcional)"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-xs"
                />
              </div>
            ) : (
              <>
                <div className="min-w-0">
                  <span className="font-medium text-slate-900">{c.nome}</span>
                  <span className="ml-2 text-xs text-slate-500">({c.total_celulas} grupos)</span>
                  {c.descricao && <p className="text-xs text-slate-500 truncate">{c.descricao}</p>}
                </div>
                {c.is_sistema ? (
                  <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                    <Lock className="h-3.5 w-3.5" /> Nativa
                  </span>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setEditing({ id: c.id, nome: c.nome, descricao: c.descricao ?? '' })
                      }
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                      aria-label={`Editar ${c.nome}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteTarget({ id: c.id, nome: c.nome, totalCelulas: c.total_celulas })
                      }
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 text-red-700"
                      aria-label={`Excluir ${c.nome}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </>
            )}
          </li>
        ))}
      </ul>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Excluir categoria de grupo"
        description={
          (deleteTarget?.totalCelulas ?? 0) > 0
            ? `A categoria "${deleteTarget?.nome ?? ''}" possui ${deleteTarget?.totalCelulas} grupo(s) vinculado(s). Ao confirmar, os vínculos serão removidos antes da exclusão.`
            : `Deseja excluir a categoria "${deleteTarget?.nome ?? ''}"?`
        }
        confirmLabel={(deleteTarget?.totalCelulas ?? 0) > 0 ? 'Desvincular e Excluir' : 'Excluir'}
        isLoading={deleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMut.mutate(deleteTarget)}
      />
    </div>
  );
}
