import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { financeiroApi } from './financeiroApi';
import { formatBRL } from './formatBRL';

export function ContasPage() {
  const qc = useQueryClient();
  const [nome, setNome] = useState('');
  const [saldoInicial, setSaldoInicial] = useState('0');
  const query = useQuery({ queryKey: ['financeiro', 'contas'], queryFn: financeiroApi.listContas });

  const createMut = useMutation({
    mutationFn: financeiroApi.createConta,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['financeiro'] });
      setNome('');
      setSaldoInicial('0');
    },
  });
  const delMut = useMutation({
    mutationFn: financeiroApi.deleteConta,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['financeiro'] }),
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
        <h2 className="text-base font-semibold">Contas Bancárias e Caixas</h2>
        {(query.data?.data ?? []).map((c) => (
          <div key={c.id} className="flex items-center justify-between border-b border-slate-100 py-2 text-sm">
            <div>
              <p className="font-medium text-slate-900">{c.nome}</p>
              <p className="text-xs text-slate-500">Saldo inicial: {formatBRL(c.saldo_inicial)}</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-900">{formatBRL(c.saldo_atual)}</span>
              <button type="button" onClick={() => delMut.mutate(c.id)} className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-500 hover:text-rose-600">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className="rounded-2xl bg-white p-4 border border-slate-200 space-y-3 h-fit">
        <h3 className="text-sm font-semibold">Nova Conta</h3>
        <input type="text" placeholder="Nome da conta" value={nome} onChange={(e) => setNome(e.target.value)} className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm" />
        <input type="number" step="0.01" placeholder="Saldo inicial (R$)" value={saldoInicial} onChange={(e) => setSaldoInicial(e.target.value)} className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm" />
        <button type="button" onClick={() => createMut.mutate({ nome, saldo_inicial: Number(saldoInicial || 0) })} className="w-full min-h-[44px] rounded-xl bg-primary text-sm font-medium text-white">
          Criar Conta
        </button>
      </div>
    </div>
  );
}

export function CategoriasPage() {
  const qc = useQueryClient();
  const [aba, setAba] = useState<'RECEITA' | 'DESPESA'>('RECEITA');
  const [nome, setNome] = useState('');
  const query = useQuery({ queryKey: ['financeiro', 'categorias'], queryFn: financeiroApi.listCategorias });

  const createMut = useMutation({
    mutationFn: financeiroApi.createCategoria,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['financeiro', 'categorias'] });
      setNome('');
    },
  });
  const delMut = useMutation({
    mutationFn: financeiroApi.deleteCategoria,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['financeiro', 'categorias'] }),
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
        {filtered.map((c) => (
          <div key={c.id} className="flex items-center justify-between border-b border-slate-100 py-2 text-sm">
            <span className="font-medium text-slate-900">{c.nome}</span>
            <button type="button" onClick={() => delMut.mutate(c.id)} className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-500 hover:text-rose-600">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
      <div className="rounded-2xl bg-white p-4 border border-slate-200 space-y-3 h-fit">
        <h3 className="text-sm font-semibold">Nova Categoria ({aba})</h3>
        <input type="text" placeholder="Nome" value={nome} onChange={(e) => setNome(e.target.value)} className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm" />
        <button type="button" onClick={() => createMut.mutate({ nome, tipo: aba })} className="w-full min-h-[44px] rounded-xl bg-primary text-sm font-medium text-white">
          Salvar Categoria
        </button>
      </div>
    </div>
  );
}

export function CentrosCustosPage() {
  const qc = useQueryClient();
  const [nome, setNome] = useState('');
  const query = useQuery({ queryKey: ['financeiro', 'centros-custos'], queryFn: financeiroApi.listCentrosCustos });
  const createMut = useMutation({
    mutationFn: financeiroApi.createCentroCusto,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['financeiro', 'centros-custos'] });
      setNome('');
    },
  });
  const delMut = useMutation({
    mutationFn: financeiroApi.deleteCentroCusto,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['financeiro', 'centros-custos'] }),
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
        <h2 className="text-base font-semibold">Centros de Custos</h2>
        {(query.data?.data ?? []).map((c) => (
          <div key={c.id} className="flex items-center justify-between border-b border-slate-100 py-2 text-sm">
            <span className="font-medium text-slate-900">{c.nome}</span>
            <button type="button" onClick={() => delMut.mutate(c.id)} className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-500 hover:text-rose-600">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
      <div className="rounded-2xl bg-white p-4 border border-slate-200 space-y-3 h-fit">
        <h3 className="text-sm font-semibold">Novo Centro de Custo</h3>
        <input type="text" placeholder="Nome" value={nome} onChange={(e) => setNome(e.target.value)} className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm" />
        <button type="button" onClick={() => createMut.mutate({ nome })} className="w-full min-h-[44px] rounded-xl bg-primary text-sm font-medium text-white">
          Salvar
        </button>
      </div>
    </div>
  );
}

export function ContatosPage() {
  const qc = useQueryClient();
  const [nome, setNome] = useState('');
  const [tipoPessoa, setTipoPessoa] = useState<'PF' | 'PJ'>('PF');
  const query = useQuery({ queryKey: ['financeiro', 'contatos'], queryFn: financeiroApi.listContatos });
  const createMut = useMutation({
    mutationFn: financeiroApi.createContato,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['financeiro', 'contatos'] });
      setNome('');
    },
  });
  const delMut = useMutation({
    mutationFn: financeiroApi.deleteContato,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['financeiro', 'contatos'] }),
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
        <h2 className="text-base font-semibold">Contatos Financeiros (Fornecedores / Parceiros)</h2>
        {(query.data?.data ?? []).map((c) => (
          <div key={c.id} className="flex items-center justify-between border-b border-slate-100 py-2 text-sm">
            <div>
              <p className="font-medium text-slate-900">{c.nome}</p>
              <p className="text-xs text-slate-500">{c.tipo_pessoa}</p>
            </div>
            <button type="button" onClick={() => delMut.mutate(c.id)} className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-500 hover:text-rose-600">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
      <div className="rounded-2xl bg-white p-4 border border-slate-200 space-y-3 h-fit">
        <h3 className="text-sm font-semibold">Novo Contato</h3>
        <select value={tipoPessoa} onChange={(e) => setTipoPessoa(e.target.value as 'PF' | 'PJ')} className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm">
          <option value="PF">Pessoa Física (PF)</option>
          <option value="PJ">Pessoa Jurídica (PJ)</option>
        </select>
        <input type="text" placeholder="Nome / Razão Social" value={nome} onChange={(e) => setNome(e.target.value)} className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm" />
        <button type="button" onClick={() => createMut.mutate({ nome, tipo_pessoa: tipoPessoa })} className="w-full min-h-[44px] rounded-xl bg-primary text-sm font-medium text-white">
          Salvar Contato
        </button>
      </div>
    </div>
  );
}
