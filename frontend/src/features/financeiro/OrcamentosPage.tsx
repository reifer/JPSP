import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { financeiroApi } from './financeiroApi';
import { formatBRL } from './formatBRL';

export function OrcamentosPage() {
  const qc = useQueryClient();
  const [ano, setAno] = useState(new Date().getFullYear());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [nome, setNome] = useState('');
  const [metodo, setMetodo] = useState<'CAIXA' | 'COMPETENCIA'>('CAIXA');
  const [versao, setVersao] = useState('Versão inicial');

  const listQuery = useQuery({
    queryKey: ['financeiro', 'orcamentos', ano],
    queryFn: () => financeiroApi.listOrcamentos(ano),
  });

  const activeId = selectedId ?? listQuery.data?.data[0]?.id ?? null;

  const detailQuery = useQuery({
    queryKey: ['financeiro', 'orcamento', activeId],
    queryFn: () => financeiroApi.getOrcamentoDetalhado(activeId!),
    enabled: Boolean(activeId),
  });

  const createMut = useMutation({
    mutationFn: financeiroApi.createOrcamento,
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['financeiro', 'orcamentos'] });
      setSelectedId(res.data.id);
      setNome('');
    },
  });

  const detail = detailQuery.data?.data;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white p-4 border border-slate-200 shadow-sm flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-xs text-slate-500 mb-1">Ano Fiscal</label>
          <input
            type="number"
            value={ano}
            onChange={(e) => setAno(Number(e.target.value))}
            className="min-h-[44px] w-28 rounded-xl border border-slate-200 px-3 text-sm"
          />
        </div>
        <div className="flex-1 min-w-[180px]">
          <label className="block text-xs text-slate-500 mb-1">Novo Orçamento (R$)</label>
          <input
            type="text"
            placeholder="Ex.: Orçamento Anual 2026"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-sm"
          />
        </div>
        <select
          value={metodo}
          onChange={(e) => setMetodo(e.target.value as 'CAIXA' | 'COMPETENCIA')}
          className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
        >
          <option value="CAIXA">Regime de Caixa</option>
          <option value="COMPETENCIA">Regime de Competência</option>
        </select>
        <input
          type="text"
          value={versao}
          onChange={(e) => setVersao(e.target.value)}
          className="min-h-[44px] w-40 rounded-xl border border-slate-200 px-3 text-sm"
        />
        <button
          type="button"
          disabled={!nome.trim()}
          onClick={() =>
            createMut.mutate({
              ano_fiscal: ano,
              nome: nome.trim(),
              metodo_contabil: metodo,
              versao_rotulo: versao,
            })
          }
          className="min-h-[44px] rounded-xl bg-primary px-4 text-sm font-medium text-white disabled:opacity-40"
        >
          Criar Orçamento
        </button>
      </div>

      {/* Lista de versões */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {(listQuery.data?.data ?? []).map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => setSelectedId(o.id)}
            className={`min-h-[44px] shrink-0 rounded-xl border px-3 text-xs font-medium ${
              activeId === o.id
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200'
            }`}
          >
            {o.nome} · {o.versao_rotulo} ({o.metodo_contabil})
          </button>
        ))}
      </div>

      {detail && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl bg-white p-4 border border-slate-200">
            <p className="text-xs text-slate-500">Receitas Planejado vs Realizado</p>
            <p className="text-sm font-bold text-emerald-700 mt-1">
              {formatBRL(detail.resumo.receitas_realizadas)} / {formatBRL(detail.resumo.receitas_planejadas)}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">Execução: {detail.resumo.execucao_receitas_pct}%</p>
          </div>
          <div className="rounded-2xl bg-white p-4 border border-slate-200">
            <p className="text-xs text-slate-500">Despesas Planejado vs Realizado</p>
            <p className="text-sm font-bold text-rose-700 mt-1">
              {formatBRL(detail.resumo.despesas_realizadas)} / {formatBRL(detail.resumo.despesas_planejadas)}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">Execução: {detail.resumo.execucao_despesas_pct}%</p>
          </div>
          <div className="rounded-2xl bg-white p-4 border border-slate-200">
            <p className="text-xs text-slate-500">Desvio / Saldo Projetado</p>
            <p className="text-sm font-bold text-slate-900 mt-1">
              {formatBRL(detail.resumo.desvio_saldo)}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              Projetado: {formatBRL(detail.resumo.saldo_projetado)}
            </p>
          </div>
          <div className="rounded-2xl bg-white p-4 border border-slate-200">
            <p className="text-xs text-slate-500">Não Classificado</p>
            <p className="text-sm font-bold text-amber-700 mt-1">
              Rec: {formatBRL(detail.resumo.nao_classificado_receitas)}
            </p>
            <p className="text-xs text-amber-700 mt-0.5">
              Desp: {formatBRL(detail.resumo.nao_classificado_despesas)}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
