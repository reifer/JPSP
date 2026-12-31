import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Pencil, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { useAuth } from '../../contexts/AuthContext';
import { formatEnumLabel, TIPO_CAMPO_ADICIONAL_LABELS } from '../../lib/enum-labels';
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
  const [descCat, setDescCat] = useState('');
  const [nomeCargo, setNomeCargo] = useState('');
  const [rotuloCampo, setRotuloCampo] = useState('');
  const [tipoCampo, setTipoCampo] = useState('SHORT_TEXT');

  const [editCat, setEditCat] = useState<{ id: string; nome: string; descricao: string } | null>(null);
  const [editCargo, setEditCargo] = useState<{ id: string; nome: string } | null>(null);
  const [editCampo, setEditCampo] = useState<{ id: string; rotulo: string } | null>(null);
  const [catError, setCatError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'cat' | 'cargo' | 'campo';
    id: string;
    label: string;
    totalPessoas?: number;
  } | null>(null);

  const { data: cats } = useQuery({ queryKey: ['pessoas', 'categorias'], queryFn: listCategorias });
  const { data: cargos } = useQuery({ queryKey: ['pessoas', 'cargos'], queryFn: listCargos });
  const { data: campos } = useQuery({
    queryKey: ['pessoas', 'campos-adicionais'],
    queryFn: listCamposAdicionais,
  });

  const catMut = useMutation({
    mutationFn: () =>
      createCategoria({
        escopo: defaultEscopo,
        nome: nomeCat,
        descricao: descCat.trim() || undefined,
      }),
    onSuccess: () => {
      setNomeCat('');
      setDescCat('');
      setCatError(null);
      void qc.invalidateQueries({ queryKey: ['pessoas', 'categorias'] });
    },
    onError: (err: Error) => setCatError(err.message),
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
    mutationFn: () =>
      updateCategoria(editCat!.id, {
        nome: editCat!.nome,
        descricao: editCat!.descricao.trim() || null,
      }),
    onSuccess: () => {
      setEditCat(null);
      setCatError(null);
      void qc.invalidateQueries({ queryKey: ['pessoas', 'categorias'] });
    },
    onError: (err: Error) => setCatError(err.message),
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
      if (deleteTarget.kind === 'cat') {
        return deleteCategoria(deleteTarget.id, {
          desvincular: (deleteTarget.totalPessoas ?? 0) > 0,
        });
      }
      if (deleteTarget.kind === 'cargo') return deleteCargo(deleteTarget.id);
      return deleteCampoAdicional(deleteTarget.id);
    },
    onSuccess: () => {
      setDeleteTarget(null);
      setCatError(null);
      void qc.invalidateQueries({ queryKey: ['pessoas'] });
    },
    onError: (err: Error) => {
      setDeleteTarget(null);
      setCatError(err.message);
    },
  });

  const canMutateItem = (escopo: string) => isGlobal || escopo === 'LOCAL';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <section className="rounded-2xl bg-white p-5 border border-slate-200 space-y-3">
        <h3 className="font-semibold text-slate-900">Categorias</h3>
        {catError && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
            {catError}
          </div>
        )}
        <div className="space-y-2">
          <div className="flex gap-2">
            <label htmlFor="taxonomia-nova-cat" className="sr-only">Nova categoria</label>
            <input
              id="taxonomia-nova-cat"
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
          <label htmlFor="taxonomia-desc-cat" className="sr-only">Descrição da categoria (opcional)</label>
          <input
            id="taxonomia-desc-cat"
            value={descCat}
            onChange={(e) => setDescCat(e.target.value)}
            placeholder="Descrição (opcional)"
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <ul className="divide-y divide-slate-100 text-sm">
          {(cats?.data ?? []).map((c) => {
            const totalPessoas = c.total_pessoas ?? 0;
            return (
            <li key={c.id} className="py-2 flex items-center justify-between gap-2">
              {editCat?.id === c.id ? (
                <div className="flex flex-1 flex-col gap-1.5">
                  <div className="flex gap-1.5">
                    <label htmlFor={`edit-cat-${c.id}`} className="sr-only">Nome da categoria</label>
                    <input
                      id={`edit-cat-${c.id}`}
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
                  <label htmlFor={`edit-cat-desc-${c.id}`} className="sr-only">Descrição da categoria</label>
                  <input
                    id={`edit-cat-desc-${c.id}`}
                    value={editCat.descricao}
                    onChange={(e) => setEditCat({ ...editCat, descricao: e.target.value })}
                    placeholder="Descrição (opcional)"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-2.5 text-xs"
                  />
                </div>
              ) : (
                <>
                  <div className="min-w-0">
                    <span className="font-medium text-slate-900">{c.nome}</span>
                    {c.descricao && <p className="text-xs text-slate-500 truncate">{c.descricao}</p>}
                    <Link
                      to={`/pessoas?categoriaIds=${c.id}`}
                      className="inline-block text-xs font-medium text-primary hover:underline mt-0.5"
                    >
                      Visualizar {totalPessoas} {totalPessoas === 1 ? 'pessoa' : 'pessoas'}
                    </Link>
                  </div>
                  {canMutateItem(c.escopo) ? (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setEditCat({ id: c.id, nome: c.nome, descricao: c.descricao ?? '' })
                        }
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                        aria-label={`Editar ${c.nome}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteTarget({
                            kind: 'cat',
                            id: c.id,
                            label: c.nome,
                            totalPessoas,
                          })
                        }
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
            );
          })}
        </ul>
      </section>

      <section className="rounded-2xl bg-white p-5 border border-slate-200 space-y-3">
        <h3 className="font-semibold text-slate-900">Cargos Ministeriais</h3>
        <div className="flex gap-2">
          <label htmlFor="taxonomia-novo-cargo" className="sr-only">Novo cargo ministerial</label>
          <input
            id="taxonomia-novo-cargo"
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
                  <label htmlFor={`edit-cargo-${c.id}`} className="sr-only">Nome do cargo</label>
                  <input
                    id={`edit-cargo-${c.id}`}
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
          <label htmlFor="taxonomia-rotulo-campo" className="sr-only">Rótulo do campo adicional</label>
          <input
            id="taxonomia-rotulo-campo"
            value={rotuloCampo}
            onChange={(e) => setRotuloCampo(e.target.value)}
            placeholder="Rótulo do campo"
            className="flex-1 min-w-[140px] min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
          <label htmlFor="taxonomia-tipo-campo" className="sr-only">Tipo do campo adicional</label>
          <select
            id="taxonomia-tipo-campo"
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
                  <label htmlFor={`edit-campo-${c.id}`} className="sr-only">Rótulo do campo</label>
                  <input
                    id={`edit-campo-${c.id}`}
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
                    <span className="ml-1.5 text-xs text-slate-400">
                      ({formatEnumLabel(TIPO_CAMPO_ADICIONAL_LABELS, c.tipo_campo)})
                    </span>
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
        description={
          deleteTarget?.kind === 'cat' && (deleteTarget.totalPessoas ?? 0) > 0
            ? `A categoria "${deleteTarget.label}" possui ${deleteTarget.totalPessoas} pessoa(s) vinculada(s). Ao confirmar, os vínculos serão removidos antes da exclusão.`
            : `Deseja excluir "${deleteTarget?.label ?? ''}"?`
        }
        confirmLabel={
          deleteTarget?.kind === 'cat' && (deleteTarget.totalPessoas ?? 0) > 0
            ? 'Desvincular e Excluir'
            : 'Excluir'
        }
        isLoading={deleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteMut.mutate()}
      />
    </div>
  );
}
