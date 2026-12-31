import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { FormField } from '../../components/ui/FormField';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { financeiroApi } from './financeiroApi';
import { formatEnumLabel, TIPO_PESSOA_CONTATO_LABELS } from '../../lib/enum-labels';
import { formatBRL } from './formatBRL';

export function ContasPage() {
  const qc = useQueryClient();
  const [nome, setNome] = useState('');
  const [saldoInicial, setSaldoInicial] = useState('0');
  const [editing, setEditing] = useState<{ id: string; nome: string; saldo_inicial: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; nome: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const query = useQuery({ queryKey: ['financeiro', 'contas'], queryFn: financeiroApi.listContas });

  const createMut = useMutation({
    mutationFn: financeiroApi.createConta,
    onSuccess: () => {
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ['financeiro'] });
      setNome('');
      setSaldoInicial('0');
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao criar conta.'),
  });
  const updateMut = useMutation({
    mutationFn: () =>
      financeiroApi.updateConta(editing!.id, {
        nome: editing!.nome,
        saldo_inicial: Number(editing!.saldo_inicial || 0),
      }),
    onSuccess: () => {
      setActionError(null);
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['financeiro'] });
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao atualizar conta.'),
  });
  const delMut = useMutation({
    mutationFn: financeiroApi.deleteConta,
    onSuccess: () => {
      setActionError(null);
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['financeiro'] });
    },
    onError: (err: Error) => {
      setDeleteTarget(null);
      setActionError(err.message || 'Erro ao excluir conta.');
    },
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
        <h2 className="text-base font-semibold">Contas Bancárias e Caixas</h2>
        {actionError && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {actionError}
          </div>
        )}
        {query.isLoading ? (
          <LoadingState label="Carregando contas..." compact />
        ) : query.isError ? (
          <ErrorState
            compact
            title="Não foi possível carregar as contas."
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        ) : (query.data?.data ?? []).length === 0 ? (
          <EmptyState compact title="Nenhuma conta cadastrada." />
        ) : (
        (query.data?.data ?? []).map((c) => (
          <div key={c.id} className="flex items-center justify-between border-b border-slate-100 py-2 text-sm">
            <div>
              <p className="font-medium text-slate-900">{c.nome}</p>
              <p className="text-xs text-slate-500">Saldo inicial: {formatBRL(c.saldo_inicial)}</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-900">{formatBRL(c.saldo_atual)}</span>
              <button
                type="button"
                onClick={() => setEditing({ id: c.id, nome: c.nome, saldo_inicial: String(c.saldo_inicial) })}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-500 hover:text-primary"
                aria-label={`Editar ${c.nome}`}
              >
                <Pencil className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget({ id: c.id, nome: c.nome })}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-500 hover:text-rose-600"
                aria-label={`Excluir ${c.nome}`}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))
        )}
      </div>
      <div className="rounded-2xl bg-white p-4 border border-slate-200 space-y-3 h-fit">
        <h3 className="text-sm font-semibold">Nova Conta</h3>
        <FormField id="conta-nova-nome" label="Nome da conta" srOnlyLabel>
          <input type="text" placeholder="Nome da conta" value={nome} onChange={(e) => setNome(e.target.value)} className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm" />
        </FormField>
        <FormField id="conta-nova-saldo" label="Saldo inicial (R$)" srOnlyLabel>
          <input type="number" step="0.01" placeholder="Saldo inicial (R$)" value={saldoInicial} onChange={(e) => setSaldoInicial(e.target.value)} className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm" />
        </FormField>
        <Button variant="primary" disabled={createMut.isPending || !nome.trim()} onClick={() => createMut.mutate({ nome, saldo_inicial: Number(saldoInicial || 0) })} className="w-full">
          {createMut.isPending ? 'Criando...' : 'Criar Conta'}
        </Button>
      </div>

      <ModalDialog
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Editar Conta"
        disableEscape={updateMut.isPending}
        closeOnBackdropClick={!updateMut.isPending}
      >
        {editing && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateMut.mutate();
            }}
            className="space-y-3"
          >
            <FormField id="conta-edit-nome" label="Nome da conta *">
              <input
                required
                value={editing.nome}
                onChange={(e) => setEditing({ ...editing, nome: e.target.value })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </FormField>
            <FormField id="conta-edit-saldo" label="Saldo inicial (R$)">
              <input
                type="number"
                step="0.01"
                value={editing.saldo_inicial}
                onChange={(e) => setEditing({ ...editing, saldo_inicial: e.target.value })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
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
        title="Excluir conta"
        description={`Deseja excluir a conta "${deleteTarget?.nome ?? ''}"?`}
        isLoading={delMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && delMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}

export function CategoriasPage() {
  const qc = useQueryClient();
  const [aba, setAba] = useState<'RECEITA' | 'DESPESA'>('RECEITA');
  const [nome, setNome] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; nome: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const query = useQuery({ queryKey: ['financeiro', 'categorias'], queryFn: financeiroApi.listCategorias });

  const createMut = useMutation({
    mutationFn: financeiroApi.createCategoria,
    onSuccess: () => {
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ['financeiro', 'categorias'] });
      setNome('');
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao criar categoria.'),
  });
  const delMut = useMutation({
    mutationFn: financeiroApi.deleteCategoria,
    onSuccess: () => {
      setActionError(null);
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['financeiro', 'categorias'] });
    },
    onError: (err: Error) => {
      setDeleteTarget(null);
      setActionError(err.message || 'Erro ao excluir categoria.');
    },
  });

  const filtered = (query.data?.data ?? []).filter((c) => c.tipo === aba);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 rounded-2xl bg-white p-4 border border-slate-200 space-y-3">
        <div className="flex gap-2">
          <button type="button" onClick={() => setAba('RECEITA')} className={`min-h-[44px] rounded-xl px-4 text-sm font-medium ${aba === 'RECEITA' ? 'bg-emerald-600 text-white' : 'border border-slate-200'}`}>
            Receitas
          </button>
          <button type="button" onClick={() => setAba('DESPESA')} className={`min-h-[44px] rounded-xl px-4 text-sm font-medium ${aba === 'DESPESA' ? 'bg-rose-600 text-white' : 'border border-slate-200'}`}>
            Despesas
          </button>
        </div>
        {actionError && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {actionError}
          </div>
        )}
        {query.isLoading ? (
          <LoadingState label="Carregando categorias..." compact />
        ) : query.isError ? (
          <ErrorState
            compact
            title="Não foi possível carregar as categorias."
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        ) : filtered.length === 0 ? (
          <EmptyState compact title="Nenhuma categoria cadastrada nesta aba." />
        ) : (
        filtered.map((c) => (
          <div key={c.id} className="flex items-center justify-between border-b border-slate-100 py-2 text-sm">
            <span className="font-medium text-slate-900">{c.nome}</span>
            <button
              type="button"
              onClick={() => setDeleteTarget({ id: c.id, nome: c.nome })}
              aria-label={`Excluir ${c.nome}`}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-500 hover:text-rose-600"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))
        )}
      </div>
      <div className="rounded-2xl bg-white p-4 border border-slate-200 space-y-3 h-fit">
        <h3 className="text-sm font-semibold">Nova Categoria ({aba === 'RECEITA' ? 'Receita' : 'Despesa'})</h3>
        <FormField id="fin-cat-nova-nome" label="Nome da categoria" srOnlyLabel>
          <input type="text" placeholder="Nome" value={nome} onChange={(e) => setNome(e.target.value)} className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm" />
        </FormField>
        <Button variant="primary" disabled={createMut.isPending || !nome.trim()} onClick={() => createMut.mutate({ nome, tipo: aba })} className="w-full">
          {createMut.isPending ? 'Salvando...' : 'Salvar Categoria'}
        </Button>
      </div>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Excluir categoria"
        description={`Deseja excluir a categoria "${deleteTarget?.nome ?? ''}"?`}
        isLoading={delMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && delMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}

export function CentrosCustosPage() {
  const qc = useQueryClient();
  const [nome, setNome] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; nome: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const query = useQuery({ queryKey: ['financeiro', 'centros-custos'], queryFn: financeiroApi.listCentrosCustos });
  const createMut = useMutation({
    mutationFn: financeiroApi.createCentroCusto,
    onSuccess: () => {
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ['financeiro', 'centros-custos'] });
      setNome('');
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao criar centro de custo.'),
  });
  const delMut = useMutation({
    mutationFn: financeiroApi.deleteCentroCusto,
    onSuccess: () => {
      setActionError(null);
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['financeiro', 'centros-custos'] });
    },
    onError: (err: Error) => {
      setDeleteTarget(null);
      setActionError(err.message || 'Erro ao excluir centro de custo.');
    },
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
        <h2 className="text-base font-semibold">Centros de Custos</h2>
        {actionError && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {actionError}
          </div>
        )}
        {query.isLoading ? (
          <LoadingState label="Carregando centros de custos..." compact />
        ) : query.isError ? (
          <ErrorState
            compact
            title="Não foi possível carregar os centros de custos."
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        ) : (query.data?.data ?? []).length === 0 ? (
          <EmptyState compact title="Nenhum centro de custo cadastrado." />
        ) : (
        (query.data?.data ?? []).map((c) => (
          <div key={c.id} className="flex items-center justify-between border-b border-slate-100 py-2 text-sm">
            <span className="font-medium text-slate-900">{c.nome}</span>
            <button
              type="button"
              onClick={() => setDeleteTarget({ id: c.id, nome: c.nome })}
              aria-label={`Excluir ${c.nome}`}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-500 hover:text-rose-600"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))
        )}
      </div>
      <div className="rounded-2xl bg-white p-4 border border-slate-200 space-y-3 h-fit">
        <h3 className="text-sm font-semibold">Novo Centro de Custo</h3>
        <FormField id="fin-cc-novo-nome" label="Nome do centro de custo" srOnlyLabel>
          <input type="text" placeholder="Nome" value={nome} onChange={(e) => setNome(e.target.value)} className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm" />
        </FormField>
        <Button variant="primary" disabled={createMut.isPending || !nome.trim()} onClick={() => createMut.mutate({ nome })} className="w-full">
          {createMut.isPending ? 'Salvando...' : 'Salvar'}
        </Button>
      </div>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Excluir centro de custo"
        description={`Deseja excluir o centro de custo "${deleteTarget?.nome ?? ''}"?`}
        isLoading={delMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && delMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}

export function ContatosPage() {
  const qc = useQueryClient();
  const [nome, setNome] = useState('');
  const [tipoPessoa, setTipoPessoa] = useState<'PF' | 'PJ'>('PF');
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; nome: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const query = useQuery({ queryKey: ['financeiro', 'contatos'], queryFn: financeiroApi.listContatos });
  const createMut = useMutation({
    mutationFn: financeiroApi.createContato,
    onSuccess: () => {
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ['financeiro', 'contatos'] });
      setNome('');
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao criar contato.'),
  });
  const delMut = useMutation({
    mutationFn: financeiroApi.deleteContato,
    onSuccess: () => {
      setActionError(null);
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['financeiro', 'contatos'] });
    },
    onError: (err: Error) => {
      setDeleteTarget(null);
      setActionError(err.message || 'Erro ao excluir contato.');
    },
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
        <h2 className="text-base font-semibold">Contatos Financeiros (Fornecedores / Parceiros)</h2>
        {actionError && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {actionError}
          </div>
        )}
        {query.isLoading ? (
          <LoadingState label="Carregando contatos..." compact />
        ) : query.isError ? (
          <ErrorState
            compact
            title="Não foi possível carregar os contatos."
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        ) : (query.data?.data ?? []).length === 0 ? (
          <EmptyState compact title="Nenhum contato financeiro cadastrado." />
        ) : (
        (query.data?.data ?? []).map((c) => (
          <div key={c.id} className="flex items-center justify-between border-b border-slate-100 py-2 text-sm">
            <div>
              <p className="font-medium text-slate-900">{c.nome}</p>
              <p className="text-xs text-slate-500">
                {formatEnumLabel(TIPO_PESSOA_CONTATO_LABELS, c.tipo_pessoa)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDeleteTarget({ id: c.id, nome: c.nome })}
              aria-label={`Excluir ${c.nome}`}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-500 hover:text-rose-600"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))
        )}
      </div>
      <div className="rounded-2xl bg-white p-4 border border-slate-200 space-y-3 h-fit">
        <h3 className="text-sm font-semibold">Novo Contato</h3>
        <FormField id="fin-contato-tipo" label="Tipo de pessoa" srOnlyLabel>
          <select value={tipoPessoa} onChange={(e) => setTipoPessoa(e.target.value as 'PF' | 'PJ')} className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm">
            <option value="PF">Pessoa Física (PF)</option>
            <option value="PJ">Pessoa Jurídica (PJ)</option>
          </select>
        </FormField>
        <FormField id="fin-contato-nome" label="Nome / Razão Social" srOnlyLabel>
          <input type="text" placeholder="Nome / Razão Social" value={nome} onChange={(e) => setNome(e.target.value)} className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm" />
        </FormField>
        <Button variant="primary" disabled={createMut.isPending || !nome.trim()} onClick={() => createMut.mutate({ nome, tipo_pessoa: tipoPessoa })} className="w-full">
          {createMut.isPending ? 'Salvando...' : 'Salvar Contato'}
        </Button>
      </div>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Excluir contato"
        description={`Deseja excluir o contato "${deleteTarget?.nome ?? ''}"?`}
        isLoading={delMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && delMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}
