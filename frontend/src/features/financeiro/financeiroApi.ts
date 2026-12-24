import { apiDownloadBlob, apiFetch } from '../../lib/api-client';

export type FormatoExportacaoRelatorio = 'csv' | 'xlsx' | 'pdf';

export interface ContaFinanceira {
  id: string;
  nome: string;
  descricao: string | null;
  saldo_inicial: string;
  saldo_atual: string;
}

export interface CategoriaFinanceira {
  id: string;
  nome: string;
  descricao: string | null;
  tipo: 'RECEITA' | 'DESPESA';
}

export interface CentroCusto {
  id: string;
  nome: string;
  descricao: string | null;
}

export interface ContatoCategoria {
  id: string;
  nome: string;
}

export interface ContatoFinanceiro {
  id: string;
  categoria_id: string | null;
  categoria_nome?: string | null;
  tipo_pessoa: 'PF' | 'PJ';
  nome: string;
  email: string | null;
  telefone_1: string | null;
  telefone_2: string | null;
  anotacoes: string | null;
}

export interface TransacaoFinanceira {
  id: string;
  tipo: 'RECEITA' | 'DESPESA' | 'TRANSF_ENVIADA' | 'TRANSF_RECEBIDA';
  status: 'PAGO' | 'PENDENTE';
  descricao: string;
  valor: string;
  data_competencia: string;
  data_vencimento: string;
  data_pagamento: string | null;
  conta_id: string | null;
  conta_nome?: string | null;
  categoria_id: string | null;
  categoria_nome?: string | null;
  centro_custo_id: string | null;
  centro_custo_nome?: string | null;
  contato_id: string | null;
  contato_nome?: string | null;
  pessoa_id: string | null;
  pessoa_nome?: string | null;
  transacao_par_id: string | null;
}

export interface VisaoGeralData {
  escopo: 'PRESBITERIO' | 'LOCAL';
  moeda: 'BRL';
  saldo_total: string;
  contas: ContaFinanceira[];
  kpis: {
    recebido_hoje: string;
    pago_hoje: string;
    a_receber_hoje: string;
    a_pagar_hoje: string;
    recebimentos_atraso: string;
    pagamentos_atraso: string;
    janela_receitas: string;
    janela_despesas: string;
  };
  resumo_anual: Array<{ mes: number; receitas: string; despesas: string }>;
  resumo_mensal: Array<{ categoria: string; tipo: string; total: string }>;
}

export interface ConsolidadoPresbiterioData {
  ano_fiscal: number;
  moeda: 'BRL';
  caixa_presbiterio: {
    saldo_atual: string;
    receitas_pagas: string;
    despesas_pagas: string;
  };
  igrejas: Array<{
    igreja_id: string;
    igreja_nome: string;
    slug: string;
    saldo_atual: string;
    receitas_pagas: string;
    despesas_pagas: string;
    orcamento_planejado: string;
  }>;
}

export interface Orcamento {
  id: string;
  ano_fiscal: number;
  nome: string;
  metodo_contabil: 'CAIXA' | 'COMPETENCIA';
  versao_rotulo: string;
  status: 'RASCUNHO' | 'APROVADO' | 'ENCERRADO' | 'CANCELADO';
  observacoes: string | null;
}

export interface OrcamentoDetalhado {
  orcamento: Orcamento;
  moeda: 'BRL';
  resumo: {
    receitas_planejadas: string;
    receitas_realizadas: string;
    despesas_planejadas: string;
    despesas_realizadas: string;
    saldo_planejado: string;
    saldo_realizado: string;
    execucao_receitas_pct: number;
    execucao_despesas_pct: number;
    desvio_saldo: string;
    saldo_projetado: string;
    nao_classificado_receitas: string;
    nao_classificado_despesas: string;
  };
  linhas: Array<{
    id: string;
    categoria_id: string | null;
    categoria_nome: string | null;
    categoria_tipo: 'RECEITA' | 'DESPESA' | null;
    centro_custo_id: string | null;
    centro_custo_nome: string | null;
    mes: number;
    valor_planejado: string;
  }>;
}

export const financeiroApi = {
  getVisaoGeral: (janela = 'mes_atual') =>
    apiFetch<{ data: VisaoGeralData }>(`/financeiro/visao-geral?janela=${encodeURIComponent(janela)}`),

  getConsolidadoPresbiterio: (ano?: number) =>
    apiFetch<{ data: ConsolidadoPresbiterioData }>(
      `/financeiro/consolidado-presbiterio${ano ? `?ano_fiscal=${ano}` : ''}`
    ),

  listTransacoes: (params: URLSearchParams) =>
    apiFetch<{
      data: TransacaoFinanceira[];
      resumo: {
        total_recebido: string;
        total_pago: string;
        a_receber: string;
        a_pagar: string;
      };
      meta: { total: number; page: number; per_page: number; total_pages: number; moeda: 'BRL' };
    }>(`/financeiro/transacoes?${params.toString()}`),

  listMeusComprovantes: () =>
    apiFetch<{
      data: Array<{
        id: string;
        igreja_nome: string | null;
        tipo: string;
        status: string;
        descricao: string;
        valor: string;
        data_vencimento: string;
        data_pagamento: string | null;
        categoria_nome: string | null;
        evento_titulo: string | null;
      }>;
    }>('/financeiro/transacoes/meus-comprovantes'),

  createTransacao: (payload: Record<string, unknown>) =>
    apiFetch<{ data: TransacaoFinanceira }>('/financeiro/transacoes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createTransferencia: (payload: {
    conta_origem_id: string;
    conta_destino_id: string;
    valor: number;
    data_transferencia: string;
    descricao: string;
  }) =>
    apiFetch('/financeiro/transacoes/transferencia', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  importarTransacoes: (payload: {
    formato: 'CSV' | 'OFX';
    conteudo: string;
    conta_id?: string | null;
    confirmar: boolean;
  }) =>
    apiFetch<{
      data: {
        confirmado: boolean;
        total_lidos: number;
        novos?: number;
        duplicados?: number;
        importados?: number;
        duplicados_ignorados?: number;
        itens: Array<{
          linha: number;
          data: string;
          descricao: string;
          valor: number;
          tipo: 'RECEITA' | 'DESPESA';
          duplicada: boolean;
        }>;
      };
    }>('/financeiro/transacoes/importar', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  batchStatus: (payload: { ids: string[]; status: 'PAGO' | 'PENDENTE'; data_pagamento?: string | null }) =>
    apiFetch('/financeiro/transacoes/lote/status', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  updateTransacao: (id: string, payload: Record<string, unknown>) =>
    apiFetch<{ data: TransacaoFinanceira }>(`/financeiro/transacoes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteTransacao: (id: string) =>
    apiFetch(`/financeiro/transacoes/${id}`, { method: 'DELETE' }),

  listContas: () => apiFetch<{ data: ContaFinanceira[] }>('/financeiro/contas'),
  createConta: (payload: { nome: string; descricao?: string; saldo_inicial: number }) =>
    apiFetch<{ data: ContaFinanceira }>('/financeiro/contas', { method: 'POST', body: JSON.stringify(payload) }),
  updateConta: (id: string, payload: { nome?: string; descricao?: string; saldo_inicial?: number }) =>
    apiFetch<{ data: ContaFinanceira }>(`/financeiro/contas/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteConta: (id: string) => apiFetch(`/financeiro/contas/${id}`, { method: 'DELETE' }),

  listCategorias: () => apiFetch<{ data: CategoriaFinanceira[] }>('/financeiro/categorias'),
  createCategoria: (payload: { nome: string; descricao?: string; tipo: 'RECEITA' | 'DESPESA' }) =>
    apiFetch<{ data: CategoriaFinanceira }>('/financeiro/categorias', { method: 'POST', body: JSON.stringify(payload) }),
  updateCategoria: (id: string, payload: { nome?: string; descricao?: string; tipo?: 'RECEITA' | 'DESPESA' }) =>
    apiFetch<{ data: CategoriaFinanceira }>(`/financeiro/categorias/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteCategoria: (id: string) => apiFetch(`/financeiro/categorias/${id}`, { method: 'DELETE' }),

  listCentrosCustos: () => apiFetch<{ data: CentroCusto[] }>('/financeiro/centros-custos'),
  createCentroCusto: (payload: { nome: string; descricao?: string }) =>
    apiFetch<{ data: CentroCusto }>('/financeiro/centros-custos', { method: 'POST', body: JSON.stringify(payload) }),
  updateCentroCusto: (id: string, payload: { nome?: string; descricao?: string }) =>
    apiFetch<{ data: CentroCusto }>(`/financeiro/centros-custos/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteCentroCusto: (id: string) => apiFetch(`/financeiro/centros-custos/${id}`, { method: 'DELETE' }),

  listContatoCategorias: () => apiFetch<{ data: ContatoCategoria[] }>('/financeiro/contato-categorias'),
  listContatos: () => apiFetch<{ data: ContatoFinanceiro[] }>('/financeiro/contatos'),
  createContato: (payload: Record<string, unknown>) =>
    apiFetch<{ data: ContatoFinanceiro }>('/financeiro/contatos', { method: 'POST', body: JSON.stringify(payload) }),
  updateContato: (id: string, payload: Record<string, unknown>) =>
    apiFetch<{ data: ContatoFinanceiro }>(`/financeiro/contatos/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteContato: (id: string) => apiFetch(`/financeiro/contatos/${id}`, { method: 'DELETE' }),

  listOrcamentos: (ano?: number) =>
    apiFetch<{ data: Orcamento[] }>(`/financeiro/orcamentos${ano ? `?ano_fiscal=${ano}` : ''}`),
  getOrcamentoDetalhado: (id: string) =>
    apiFetch<{ data: OrcamentoDetalhado }>(`/financeiro/orcamentos/${id}`),
  createOrcamento: (payload: Record<string, unknown>) =>
    apiFetch<{ data: Orcamento }>('/financeiro/orcamentos', { method: 'POST', body: JSON.stringify(payload) }),
  updateOrcamento: (id: string, payload: Record<string, unknown>) =>
    apiFetch<{ data: Orcamento }>(`/financeiro/orcamentos/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteOrcamento: (id: string) =>
    apiFetch(`/financeiro/orcamentos/${id}`, { method: 'DELETE' }),
  upsertOrcamentoLinhas: (id: string, linhas: Array<Record<string, unknown>>) =>
    apiFetch<{ data: OrcamentoDetalhado }>(`/financeiro/orcamentos/${id}/linhas`, {
      method: 'PATCH',
      body: JSON.stringify({ linhas }),
    }),

  getRelatorio: (tipo: string, dataInicio?: string, dataFim?: string) => {
    const qs = new URLSearchParams({ formato: 'json' });
    if (dataInicio) qs.set('data_inicio', dataInicio);
    if (dataFim) qs.set('data_fim', dataFim);
    return apiFetch<{
      data: {
        tipo: string;
        titulo: string;
        moeda: 'BRL';
        colunas: string[];
        linhas: Array<Record<string, unknown>>;
      };
    }>(`/financeiro/relatorios/${encodeURIComponent(tipo)}?${qs.toString()}`);
  },

  exportRelatorio: async (
    tipo: string,
    formato: FormatoExportacaoRelatorio,
    dataInicio?: string,
    dataFim?: string
  ) => {
    const qs = new URLSearchParams({ formato });
    if (dataInicio) qs.set('data_inicio', dataInicio);
    if (dataFim) qs.set('data_fim', dataFim);
    const result = await apiDownloadBlob(
      `/financeiro/relatorios/${encodeURIComponent(tipo)}?${qs.toString()}`
    );
    const fallbackExt = formato === 'xlsx' ? 'xls' : formato;
    return {
      ...result,
      filename: result.filename ?? `${tipo}.${fallbackExt}`,
    };
  },

  listHistorico: (page = 1) =>
    apiFetch<{
      data: Array<{
        id: string;
        entidade: string;
        acao: string;
        dados_novos: unknown;
        created_at: string;
        usuario_nome: string | null;
        usuario_email: string | null;
      }>;
      meta: { total: number; page: number; total_pages: number };
    }>(`/financeiro/historico?page=${page}`),
};
