import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Pencil, Trash2 } from 'lucide-react';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { useAuth } from '../../contexts/AuthContext';
import {
  createCampoAdicional,
  createCargo,
  createCategoria,
  deleteCampoAdicional,
  deleteCargo,
  deleteCategoria,
  listCamposAdicionais,
  listCargos,
  listCategorias,
  updateCampoAdicional,
  updateCargo,
  updateCategoria,
} from './pessoasApi';

export function PessoaTaxonomiasPage() {
  const qc = useQueryClient();
  const { contextoAtivo } = useAuth();
  const isGlobal = contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL';
  const defaultEscopo: 'PRESBITERIO' | 'LOCAL' =
    isGlobal && contextoAtivo?.modo === 'PRESBITERIO' ? 'PRESBITERIO' : 'LOCAL';

  const [nomeCat, setNomeCat] = useState('');
  const [nomeCargo, setNomeCargo] = useState('');
  const [rotuloCampo, setRotuloCampo] = useState('');
  const [tipoCampo, setTipoCampo] = useState('SHORT_TEXT');

  const [editCat, setEditCat] = useState<{ id: string; nome: string } | null>(null);
  const [editCargo, setEditCargo] = useState<{ id: string; nome: string } | null>(null);
  const [editCampo, setEditCampo] = useState<{ id: string; rotulo: string } | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'cat' | 'cargo' | 'campo';
    id: string;
    label: string;
  } | null>(null);

  const { data: cats } = useQuery({ queryKey: ['pessoas', 'categorias'], queryFn: listCategorias });
  const { data: cargos } = useQuery({ queryKey: ['pessoas', 'cargos'], queryFn: listCargos });
  const { data: campos } = useQuery({
    queryKey: ['pessoas', 'campos-adicionais'],
    queryFn: listCamposAdicionais,
  });

  const catMut = useMutation({
    mutationFn: () => createCategoria({ escopo: defaultEscopo, nome: nomeCat }),
    onSuccess: () => {
      setNomeCat('');
      void qc.invalidateQueries({ queryKey: ['pessoas', 'categorias'] });
    },
  });

  const cargoMut = useMutation({
    mutationFn: () => createCargo({ escopo: defaultEscopo, nome: nomeCargo }),
    onSuccess: () => {
      setNomeCargo('');
      void qc.invalidateQueries({ queryKey: ['pessoas', 'cargos'] });
    },
  });

  const campoMut = useMutation({
    mutationFn: () =>
      createCampoAdicional({ escopo: defaultEscopo, rotulo: rotuloCampo, tipo_campo: tipoCampo }),
    onSuccess: () => {
      setRotuloCampo('');
      void qc.invalidateQueries({ queryKey: ['pessoas', 'campos-adicionais'] });
    },
  });

  const updateCatMut = useMutation({
    mutationFn: () => updateCategoria(editCat!.id, { nome: editCat!.nome }),
    onSuccess: () => {
      setEditCat(null);
      void qc.invalidateQueries({ queryKey: ['pessoas', 'categorias'] });
    },
  });

  const updateCargoMut = useMutation({
    mutationFn: () => updateCargo(editCargo!.id, { nome: editCargo!.nome }),
    onSuccess: () => {
      setEditCargo(null);
      void qc.invalidateQueries({ queryKey: ['pessoas', 'cargos'] });
    },
  });

  const updateCampoMut = useMutation({
    mutationFn: () => updateCampoAdicional(editCampo!.id, { rotulo: editCampo!.rotulo }),
    onSuccess: () => {
      setEditCampo(null);
      void qc.invalidateQueries({ queryKey: ['pessoas', 'campos-adicionais'] });
    },
  });

  const deleteMut = useMutation({
    mutationFn: async () => {
      if (!deleteTarget) return;
      if (deleteTarget.kind === 'cat') return deleteCategoria(deleteTarget.id);
      if (deleteTarget.kind === 'cargo') return deleteCargo(deleteTarget.id);
      return deleteCampoAdicional(deleteTarget.id);
    },
    onSuccess: () => {
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['pessoas'] });
    },
  });

  const canMutateItem = (escopo: string) => isGlobal || escopo === 'LOCAL';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <section className="rounded-2xl bg-white p-5 border border-slate-200 space-y-3">
        <h3 className="font-semibold text-slate-900">Categorias</h3>
        <div className="flex gap-2">
          <input
            value={nomeCat}
            onChange={(e) => setNomeCat(e.target.value)}
            placeholder="Nova categoria"
            className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
          <button
            type="button"
            disabled={!nomeCat.trim() || catMut.isPending}
            onClick={() => catMut.mutate()}
            className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium disabled:opacity-50"
          >
            Criar
          </button>
        </div>
        <ul className="divide-y divide-slate-100 text-sm">
          {(cats?.data ?? []).map((c) => (
            <li key={c.id} className="py-2 flex items-center justify-between gap-2">
              {editCat?.id === c.id ? (
                <div className="flex flex-1 gap-1.5">
                  <input
                    value={editCat.nome}
                    onChange={(e) => setEditCat({ ...editCat, nome: e.target.value })}
                    className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-2.5 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => updateCatMut.mutate()}
                    className="min-h-[44px] px-3 rounded-xl bg-primary text-white text-xs"
                  >
                    Salvar
                  </button>
                </div>
              ) : (
                <>
                  <span>{c.nome}</span>
                  {canMutateItem(c.escopo) ? (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditCat({ id: c.id, nome: c.nome })}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                        aria-label={`Editar ${c.nome}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ kind: 'cat', id: c.id, label: c.nome })}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 text-red-700"
                        aria-label={`Excluir ${c.nome}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                      <Lock className="h-3.5 w-3.5" /> Presbitério
                    </span>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl bg-white p-5 border border-slate-200 space-y-3">
        <h3 className="font-semibold text-slate-900">Cargos Ministeriais</h3>
        <div className="flex gap-2">
          <input
            value={nomeCargo}
            onChange={(e) => setNomeCargo(e.target.value)}
            placeholder="Novo cargo"
            className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
          <button
            type="button"
            disabled={!nomeCargo.trim() || cargoMut.isPending}
            onClick={() => cargoMut.mutate()}
            className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium disabled:opacity-50"
          >
            Criar
          </button>
        </div>
        <ul className="divide-y divide-slate-100 text-sm">
          {(cargos?.data ?? []).map((c) => (
            <li key={c.id} className="py-2 flex items-center justify-between gap-2">
              {editCargo?.id === c.id ? (
                <div className="flex flex-1 gap-1.5">
                  <input
                    value={editCargo.nome}
                    onChange={(e) => setEditCargo({ ...editCargo, nome: e.target.value })}
                    className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-2.5 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => updateCargoMut.mutate()}
                    className="min-h-[44px] px-3 rounded-xl bg-primary text-white text-xs"
                  >
                    Salvar
                  </button>
                </div>
              ) : (
                <>
                  <span>{c.nome}</span>
                  {canMutateItem(c.escopo) ? (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditCargo({ id: c.id, nome: c.nome })}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                        aria-label={`Editar ${c.nome}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ kind: 'cargo', id: c.id, label: c.nome })}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 text-red-700"
                        aria-label={`Excluir ${c.nome}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                      <Lock className="h-3.5 w-3.5" /> Presbitério
                    </span>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl bg-white p-5 border border-slate-200 space-y-3">
        <h3 className="font-semibold text-slate-900">Campos Adicionais</h3>
        <div className="flex flex-wrap gap-2">
          <input
            value={rotuloCampo}
            onChange={(e) => setRotuloCampo(e.target.value)}
            placeholder="Rótulo do campo"
            className="flex-1 min-w-[140px] min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
          <select
            value={tipoCampo}
            onChange={(e) => setTipoCampo(e.target.value)}
            className="min-h-[44px] rounded-xl border border-slate-300 px-2.5 text-sm"
          >
            <option value="SHORT_TEXT">Texto curto</option>
            <option value="LONG_TEXT">Texto longo</option>
            <option value="DATE">Data</option>
          </select>
          <button
            type="button"
            disabled={!rotuloCampo.trim() || campoMut.isPending}
            onClick={() => campoMut.mutate()}
            className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium disabled:opacity-50"
          >
            Criar
          </button>
        </div>
        <ul className="divide-y divide-slate-100 text-sm">
          {(campos?.data ?? []).map((c) => (
            <li key={c.id} className="py-2 flex items-center justify-between gap-2">
              {editCampo?.id === c.id ? (
                <div className="flex flex-1 gap-1.5">
                  <input
                    value={editCampo.rotulo}
                    onChange={(e) => setEditCampo({ ...editCampo, rotulo: e.target.value })}
                    className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-2.5 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => updateCampoMut.mutate()}
                    className="min-h-[44px] px-3 rounded-xl bg-primary text-white text-xs"
                  >
                    Salvar
                  </button>
                </div>
              ) : (
                <>
                  <div>
                    <span>{c.rotulo}</span>
                    <span className="ml-1.5 text-xs text-slate-400">({c.tipo_campo})</span>
                  </div>
                  {canMutateItem(c.escopo) ? (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditCampo({ id: c.id, rotulo: c.rotulo })}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                        aria-label={`Editar ${c.rotulo}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ kind: 'campo', id: c.id, label: c.rotulo })}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 text-red-700"
                        aria-label={`Excluir ${c.rotulo}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                      <Lock className="h-3.5 w-3.5" /> Presbitério
                    </span>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      </section>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Excluir taxonomia"
        description={`Deseja excluir "${deleteTarget?.label ?? ''}"?`}
        isLoading={deleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteMut.mutate()}
      />
    </div>
  );
}
