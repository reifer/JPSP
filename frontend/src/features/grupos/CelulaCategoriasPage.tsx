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
  const [editing, setEditing] = useState<{ id: string; nome: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; nome: string } | null>(null);
  const { data } = useQuery({ queryKey: ['celulas', 'categorias'], queryFn: listCelulaCategorias });

  const createMut = useMutation({
    mutationFn: () => createCelulaCategoria({ nome }),
    onSuccess: () => {
      setNome('');
      void qc.invalidateQueries({ queryKey: ['celulas', 'categorias'] });
    },
  });

  const updateMut = useMutation({
    mutationFn: () => updateCelulaCategoria(editing!.id, { nome: editing!.nome }),
    onSuccess: () => {
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['celulas', 'categorias'] });
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteCelulaCategoria(id),
    onSuccess: () => {
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['celulas', 'categorias'] });
    },
  });

  return (
    <div className="rounded-2xl bg-white p-5 border border-slate-200 space-y-4">
      <div className="flex gap-2">
        <input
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

      <ul className="divide-y divide-slate-100 text-sm">
        {(data?.data ?? []).map((c) => (
          <li key={c.id} className="py-3 flex items-center justify-between gap-2">
            {editing?.id === c.id ? (
              <div className="flex flex-1 gap-2">
                <input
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
            ) : (
              <>
                <div>
                  <span className="font-medium text-slate-900">{c.nome}</span>
                  <span className="ml-2 text-xs text-slate-500">({c.total_celulas} células)</span>
                </div>
                {c.is_sistema ? (
                  <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                    <Lock className="h-3.5 w-3.5" /> Nativa
                  </span>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditing({ id: c.id, nome: c.nome })}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                      aria-label={`Editar ${c.nome}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget({ id: c.id, nome: c.nome })}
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
        title="Excluir categoria de célula"
        description={`Deseja excluir a categoria "${deleteTarget?.nome ?? ''}"?`}
        isLoading={deleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}
