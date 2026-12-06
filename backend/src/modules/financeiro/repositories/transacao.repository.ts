import { PoolClient } from 'pg';
import { pool } from '../../../config/database';
import { FinanceiroScope } from '../financeiro-scope';
import { ListTransacoesQuery } from '../schemas/financeiro.schemas';

function scopeWhere(scope: FinanceiroScope, alias = 't'): { clause: string; params: unknown[] } {
  const prefix = alias ? `${alias}.` : '';
  if (scope.escopo === 'PRESBITERIO') {
    return {
      clause: `${prefix}escopo = 'PRESBITERIO' AND ${prefix}presbiterio_id = $1 AND ${prefix}igreja_id IS NULL`,
      params: [scope.presbiterioId],
    };
  }
  return {
    clause: `${prefix}escopo = 'LOCAL' AND ${prefix}igreja_id = $1`,
    params: [scope.igrejaId],
  };
}

export async function findTransacaoByIdRaw(id: string, client?: PoolClient) {
  const executor = client ?? pool;
  const res = await executor.query<{
    id: string;
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterio_id: string | null;
    igreja_id: string | null;
    conta_id: string | null;
    categoria_id: string | null;
    centro_custo_id: string | null;
    contato_id: string | null;
    pessoa_id: string | null;
    celula_id: string | null;
    transacao_par_id: string | null;
    tipo: 'RECEITA' | 'DESPESA' | 'TRANSF_ENVIADA' | 'TRANSF_RECEBIDA';
    status: 'PAGO' | 'PENDENTE';
    descricao: string;
    valor: string;
    data_competencia: string;
    data_vencimento: string;
    data_pagamento: string | null;
  }>(
    `SELECT id, escopo, presbiterio_id, igreja_id, conta_id, categoria_id, centro_custo_id,
            contato_id, pessoa_id, celula_id, transacao_par_id, tipo, status, descricao,
            valor::text, data_competencia::text, data_vencimento::text, data_pagamento::text
     FROM financeiro_transacoes
     WHERE id = $1 AND deleted_at IS NULL
     LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function listTransacoes(scope: FinanceiroScope, query: ListTransacoesQuery) {
  const sw = scopeWhere(scope, 't');
  const params: unknown[] = [...sw.params];
  const conditions: string[] = [sw.clause, 't.deleted_at IS NULL'];

  const now = new Date();
  const defaultInicio = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const defaultFim = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  const dataInicio = query.data_inicio ?? defaultInicio;
  const dataFim = query.data_fim ?? defaultFim;

  params.push(dataInicio, dataFim);
  conditions.push(`t.data_vencimento BETWEEN $${params.length - 1}::date AND $${params.length}::date`);

  if (query.tipos && query.tipos.length > 0) {
    params.push(query.tipos);
    conditions.push(`t.tipo::text = ANY($${params.length}::text[])`);
  }

  if (query.status && query.status.length > 0) {
    params.push(query.status);
    conditions.push(`t.status::text = ANY($${params.length}::text[])`);
  }

  if (query.conta_ids && query.conta_ids.length > 0) {
    const includeNull = query.conta_ids.includes('SEM_CONTA');
    const uuids = query.conta_ids.filter((id) => id !== 'SEM_CONTA');
    if (includeNull && uuids.length > 0) {
      params.push(uuids);
      conditions.push(`(t.conta_id IS NULL OR t.conta_id = ANY($${params.length}::uuid[]))`);
    } else if (includeNull) {
      conditions.push(`t.conta_id IS NULL`);
    } else if (uuids.length > 0) {
      params.push(uuids);
      conditions.push(`t.conta_id = ANY($${params.length}::uuid[])`);
    }
  }

  if (query.centro_custo_ids && query.centro_custo_ids.length > 0) {
    const includeNull = query.centro_custo_ids.includes('SEM_CENTRO_CUSTO');
    const uuids = query.centro_custo_ids.filter((id) => id !== 'SEM_CENTRO_CUSTO');
    if (includeNull && uuids.length > 0) {
      params.push(uuids);
      conditions.push(`(t.centro_custo_id IS NULL OR t.centro_custo_id = ANY($${params.length}::uuid[]))`);
    } else if (includeNull) {
      conditions.push(`t.centro_custo_id IS NULL`);
    } else if (uuids.length > 0) {
      params.push(uuids);
      conditions.push(`t.centro_custo_id = ANY($${params.length}::uuid[])`);
    }
  }

  if (query.categoria_ids && query.categoria_ids.length > 0) {
    const includeNull = query.categoria_ids.includes('SEM_CATEGORIA');
    const uuids = query.categoria_ids.filter((id) => id !== 'SEM_CATEGORIA');
    if (includeNull && uuids.length > 0) {
      params.push(uuids);
      conditions.push(`(t.categoria_id IS NULL OR t.categoria_id = ANY($${params.length}::uuid[]))`);
    } else if (includeNull) {
      conditions.push(`t.categoria_id IS NULL`);
    } else if (uuids.length > 0) {
      params.push(uuids);
      conditions.push(`t.categoria_id = ANY($${params.length}::uuid[])`);
    }
  }

  if (query.q) {
    params.push(`%${query.q}%`);
    conditions.push(`t.descricao ILIKE $${params.length}`);
  }

  const whereSql = conditions.join(' AND ');
  const sortCol =
    query.sort_by === 'descricao'
      ? 't.descricao'
      : query.sort_by === 'valor'
      ? 't.valor'
      : 't.data_vencimento';
  const sortDir = query.sort_dir === 'asc' ? 'ASC' : 'DESC';

  const offset = (query.page - 1) * query.per_page;
  const listParams = [...params, query.per_page, offset];

  const [rowsRes, summaryRes] = await Promise.all([
    pool.query(
      `SELECT
         t.id, t.escopo, t.presbiterio_id, t.igreja_id, t.celula_id,
         t.conta_id, fc.nome AS conta_nome,
         t.categoria_id, cat.nome AS categoria_nome,
         t.centro_custo_id, cc.nome AS centro_custo_nome,
         t.contato_id, con.nome AS contato_nome,
         t.pessoa_id, p.nome_completo AS pessoa_nome,
         t.transacao_par_id, t.tipo, t.status, t.descricao,
         t.valor::text, t.data_competencia::text, t.data_vencimento::text, t.data_pagamento::text,
         t.created_at, t.updated_at
       FROM financeiro_transacoes t
       LEFT JOIN financeiro_contas fc ON fc.id = t.conta_id
       LEFT JOIN financeiro_categorias cat ON cat.id = t.categoria_id
       LEFT JOIN financeiro_centros_custos cc ON cc.id = t.centro_custo_id
       LEFT JOIN financeiro_contatos con ON con.id = t.contato_id
       LEFT JOIN pessoas p ON p.id = t.pessoa_id
       WHERE ${whereSql}
       ORDER BY ${sortCol} ${sortDir}, t.created_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    ),
    pool.query<{
      total: string;
      total_recebido: string;
      total_pago: string;
      a_receber: string;
      a_pagar: string;
    }>(
      `SELECT
         COUNT(*)::text AS total,
         COALESCE(SUM(CASE WHEN t.tipo = 'RECEITA' AND t.status = 'PAGO' THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS total_recebido,
         COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' AND t.status = 'PAGO' THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS total_pago,
         COALESCE(SUM(CASE WHEN t.tipo = 'RECEITA' AND t.status = 'PENDENTE' THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS a_receber,
         COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' AND t.status = 'PENDENTE' THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS a_pagar
       FROM financeiro_transacoes t
       WHERE ${whereSql}`,
      params
    ),
  ]);

  const summary = summaryRes.rows[0]!;
  return {
    items: rowsRes.rows,
    resumo: {
      total_recebido: summary.total_recebido,
      total_pago: summary.total_pago,
      a_receber: summary.a_receber,
      a_pagar: summary.a_pagar,
    },
    meta: {
      total: Number(summary.total),
      page: query.page,
      per_page: query.per_page,
      total_pages: Math.max(1, Math.ceil(Number(summary.total) / query.per_page)),
      moeda: 'BRL' as const,
    },
  };
}

export async function listMeusComprovantes(pessoaId: string) {
  const res = await pool.query(
    `SELECT
       t.id, t.escopo, t.igreja_id, ig.nome_igreja AS igreja_nome,
       t.tipo, t.status, t.descricao, t.valor::text,
       t.data_competencia::text, t.data_vencimento::text, t.data_pagamento::text,
       cat.nome AS categoria_nome, cc.nome AS centro_custo_nome,
       ae.titulo AS evento_titulo
     FROM financeiro_transacoes t
     LEFT JOIN igrejas_locais ig ON ig.id = t.igreja_id
     LEFT JOIN financeiro_categorias cat ON cat.id = t.categoria_id
     LEFT JOIN financeiro_centros_custos cc ON cc.id = t.centro_custo_id
     LEFT JOIN agenda_evento_inscricoes aei ON aei.transacao_financeira_id = t.id
     LEFT JOIN agenda_eventos ae ON ae.id = aei.evento_id
     WHERE t.pessoa_id = $1 AND t.deleted_at IS NULL
     ORDER BY COALESCE(t.data_pagamento, t.data_vencimento) DESC, t.created_at DESC`,
    [pessoaId]
  );
  return res.rows;
}

export async function getVisaoGeral(scope: FinanceiroScope, janela = 'mes_atual') {
  const sw = scopeWhere(scope, 't');
  const params = [...sw.params];

  let janelaCond = `DATE_TRUNC('month', t.data_vencimento) = DATE_TRUNC('month', CURRENT_DATE)`;
  if (janela === 'hoje') {
    janelaCond = `t.data_vencimento = CURRENT_DATE`;
  } else if (janela === '7d') {
    janelaCond = `t.data_vencimento BETWEEN CURRENT_DATE AND (CURRENT_DATE + INTERVAL '7 days')`;
  } else if (janela === '1m') {
    janelaCond = `t.data_vencimento BETWEEN CURRENT_DATE AND (CURRENT_DATE + INTERVAL '1 month')`;
  } else if (janela === '3m') {
    janelaCond = `t.data_vencimento BETWEEN CURRENT_DATE AND (CURRENT_DATE + INTERVAL '3 months')`;
  } else if (janela === 'todo') {
    janelaCond = `TRUE`;
  }

  const [kpisRes, anualRes, mensalCatRes] = await Promise.all([
    pool.query<{
      recebido_hoje: string;
      pago_hoje: string;
      a_receber_hoje: string;
      a_pagar_hoje: string;
      recebimentos_atraso: string;
      pagamentos_atraso: string;
      janela_receitas: string;
      janela_despesas: string;
    }>(
      `SELECT
         COALESCE(SUM(CASE WHEN t.tipo = 'RECEITA' AND t.status = 'PAGO' AND t.data_pagamento = CURRENT_DATE THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS recebido_hoje,
         COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' AND t.status = 'PAGO' AND t.data_pagamento = CURRENT_DATE THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS pago_hoje,
         COALESCE(SUM(CASE WHEN t.tipo = 'RECEITA' AND t.status = 'PENDENTE' AND t.data_vencimento = CURRENT_DATE THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS a_receber_hoje,
         COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' AND t.status = 'PENDENTE' AND t.data_vencimento = CURRENT_DATE THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS a_pagar_hoje,
         COALESCE(SUM(CASE WHEN t.tipo = 'RECEITA' AND t.status = 'PENDENTE' AND t.data_vencimento < CURRENT_DATE THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS recebimentos_atraso,
         COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' AND t.status = 'PENDENTE' AND t.data_vencimento < CURRENT_DATE THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS pagamentos_atraso,
         COALESCE(SUM(CASE WHEN t.tipo = 'RECEITA' AND ${janelaCond} THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS janela_receitas,
         COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' AND ${janelaCond} THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS janela_despesas
       FROM financeiro_transacoes t
       WHERE ${sw.clause} AND t.deleted_at IS NULL AND t.tipo IN ('RECEITA', 'DESPESA')`,
      params
    ),
    pool.query<{ mes: number; receitas: string; despesas: string }>(
      `SELECT
         EXTRACT(MONTH FROM t.data_competencia)::int AS mes,
         COALESCE(SUM(CASE WHEN t.tipo = 'RECEITA' AND t.status = 'PAGO' THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS receitas,
         COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' AND t.status = 'PAGO' THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS despesas
       FROM financeiro_transacoes t
       WHERE ${sw.clause}
         AND t.deleted_at IS NULL
         AND t.tipo IN ('RECEITA', 'DESPESA')
         AND EXTRACT(YEAR FROM t.data_competencia) = EXTRACT(YEAR FROM CURRENT_DATE)
       GROUP BY 1
       ORDER BY 1 ASC`,
      params
    ),
    pool.query<{ categoria: string; tipo: string; total: string }>(
      `SELECT
         COALESCE(cat.nome, 'Não Classificado') AS categoria,
         t.tipo::text,
         COALESCE(SUM(t.valor), 0)::numeric(15,2)::text AS total
       FROM financeiro_transacoes t
       LEFT JOIN financeiro_categorias cat ON cat.id = t.categoria_id
       WHERE ${sw.clause}
         AND t.deleted_at IS NULL
         AND t.status = 'PAGO'
         AND t.tipo IN ('RECEITA', 'DESPESA')
         AND DATE_TRUNC('month', t.data_competencia) = DATE_TRUNC('month', CURRENT_DATE)
       GROUP BY 1, 2
       ORDER BY SUM(t.valor) DESC`,
      params
    ),
  ]);

  return {
    kpis: kpisRes.rows[0]!,
    resumo_anual: anualRes.rows,
    resumo_mensal: mensalCatRes.rows,
  };
}

export async function getConsolidadoPresbiterio(presbiterioId: string, anoFiscal?: number) {
  const ano = anoFiscal ?? new Date().getUTCFullYear();
  const [igrejasRes, presbRes] = await Promise.all([
    pool.query(
      `SELECT
         ig.id AS igreja_id,
         ig.nome_igreja AS igreja_nome,
         ig.slug,
         COALESCE((
           SELECT SUM(
             c.saldo_inicial
             + COALESCE((SELECT SUM(t.valor) FROM financeiro_transacoes t WHERE t.conta_id = c.id AND t.deleted_at IS NULL AND t.status = 'PAGO' AND t.tipo IN ('RECEITA', 'TRANSF_RECEBIDA')), 0)
             - COALESCE((SELECT SUM(t.valor) FROM financeiro_transacoes t WHERE t.conta_id = c.id AND t.deleted_at IS NULL AND t.status = 'PAGO' AND t.tipo IN ('DESPESA', 'TRANSF_ENVIADA')), 0)
           )
           FROM financeiro_contas c
           WHERE c.escopo = 'LOCAL' AND c.igreja_id = ig.id AND c.deleted_at IS NULL
         ), 0)::numeric(15,2)::text AS saldo_atual,
         COALESCE((
           SELECT SUM(t.valor) FROM financeiro_transacoes t
           WHERE t.escopo = 'LOCAL' AND t.igreja_id = ig.id AND t.deleted_at IS NULL
             AND t.tipo = 'RECEITA' AND t.status = 'PAGO'
             AND EXTRACT(YEAR FROM t.data_competencia) = $2
         ), 0)::numeric(15,2)::text AS receitas_pagas,
         COALESCE((
           SELECT SUM(t.valor) FROM financeiro_transacoes t
           WHERE t.escopo = 'LOCAL' AND t.igreja_id = ig.id AND t.deleted_at IS NULL
             AND t.tipo = 'DESPESA' AND t.status = 'PAGO'
             AND EXTRACT(YEAR FROM t.data_competencia) = $2
         ), 0)::numeric(15,2)::text AS despesas_pagas,
         COALESCE((
           SELECT SUM(ol.valor_planejado)
           FROM financeiro_orcamentos o
           JOIN financeiro_orcamento_linhas ol ON ol.orcamento_id = o.id
           WHERE o.escopo = 'LOCAL' AND o.igreja_id = ig.id AND o.deleted_at IS NULL
             AND o.ano_fiscal = $2 AND o.status IN ('APROVADO', 'RASCUNHO')
         ), 0)::numeric(15,2)::text AS orcamento_planejado
       FROM igrejas_locais ig
       WHERE ig.presbiterio_id = $1 AND ig.deleted_at IS NULL
       ORDER BY ig.nome_igreja ASC`,
      [presbiterioId, ano]
    ),
    pool.query(
      `SELECT
         COALESCE((
           SELECT SUM(
             c.saldo_inicial
             + COALESCE((SELECT SUM(t.valor) FROM financeiro_transacoes t WHERE t.conta_id = c.id AND t.deleted_at IS NULL AND t.status = 'PAGO' AND t.tipo IN ('RECEITA', 'TRANSF_RECEBIDA')), 0)
             - COALESCE((SELECT SUM(t.valor) FROM financeiro_transacoes t WHERE t.conta_id = c.id AND t.deleted_at IS NULL AND t.status = 'PAGO' AND t.tipo IN ('DESPESA', 'TRANSF_ENVIADA')), 0)
           )
           FROM financeiro_contas c
           WHERE c.escopo = 'PRESBITERIO' AND c.presbiterio_id = $1 AND c.igreja_id IS NULL AND c.deleted_at IS NULL
         ), 0)::numeric(15,2)::text AS saldo_atual,
         COALESCE((
           SELECT SUM(t.valor) FROM financeiro_transacoes t
           WHERE t.escopo = 'PRESBITERIO' AND t.presbiterio_id = $1 AND t.igreja_id IS NULL AND t.deleted_at IS NULL
             AND t.tipo = 'RECEITA' AND t.status = 'PAGO'
             AND EXTRACT(YEAR FROM t.data_competencia) = $2
         ), 0)::numeric(15,2)::text AS receitas_pagas,
         COALESCE((
           SELECT SUM(t.valor) FROM financeiro_transacoes t
           WHERE t.escopo = 'PRESBITERIO' AND t.presbiterio_id = $1 AND t.igreja_id IS NULL AND t.deleted_at IS NULL
             AND t.tipo = 'DESPESA' AND t.status = 'PAGO'
             AND EXTRACT(YEAR FROM t.data_competencia) = $2
         ), 0)::numeric(15,2)::text AS despesas_pagas`,
      [presbiterioId, ano]
    ),
  ]);

  return {
    ano_fiscal: ano,
    moeda: 'BRL' as const,
    caixa_presbiterio: presbRes.rows[0]!,
    igrejas: igrejasRes.rows,
  };
}

export async function findDuplicateCandidate(
  scope: FinanceiroScope,
  input: { data_vencimento: string; valor: number; descricao: string }
) {
  const sw = scopeWhere(scope, 't');
  const res = await pool.query<{ id: string }>(
    `SELECT t.id FROM financeiro_transacoes t
     WHERE ${sw.clause}
       AND t.deleted_at IS NULL
       AND t.data_vencimento = $2::date
       AND t.valor = $3::numeric(15,2)
       AND LOWER(t.descricao) = LOWER($4)
     LIMIT 1`,
    [...sw.params, input.data_vencimento, input.valor, input.descricao]
  );
  return res.rows[0] ?? null;
}
