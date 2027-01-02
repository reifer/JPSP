import { PoolClient } from 'pg';
import { pool, withTransaction } from '../../../config/database';
import { FinanceiroScope } from '../financeiro-scope';
import {
  CreateOrcamentoInput,
  UpdateOrcamentoInput,
  UpsertOrcamentoLinhasInput,
} from '../schemas/financeiro.schemas';

function scopeWhere(scope: FinanceiroScope, alias = 'o'): { clause: string; params: unknown[] } {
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

export async function listOrcamentos(
  scope: FinanceiroScope,
  filters?: { ano_fiscal?: number; status?: string }
) {
  const sw = scopeWhere(scope, 'o');
  const params: unknown[] = [...sw.params];
  const conditions: string[] = [sw.clause, 'o.deleted_at IS NULL'];

  if (filters?.ano_fiscal) {
    params.push(filters.ano_fiscal);
    conditions.push(`o.ano_fiscal = $${params.length}`);
  }
  if (filters?.status) {
    params.push(filters.status);
    conditions.push(`o.status = $${params.length}`);
  }

  const res = await pool.query(
    `SELECT o.id, o.escopo, o.presbiterio_id, o.igreja_id, o.ano_fiscal, o.nome,
            o.metodo_contabil, o.versao_rotulo, o.status, o.observacoes,
            o.created_at, o.updated_at
     FROM financeiro_orcamentos o
     WHERE ${conditions.join(' AND ')}
     ORDER BY o.ano_fiscal DESC, o.created_at DESC`,
    params
  );
  return res.rows;
}

export async function findOrcamentoByIdRaw(id: string) {
  const res = await pool.query<{
    id: string;
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterio_id: string | null;
    igreja_id: string | null;
    ano_fiscal: number;
    nome: string;
    metodo_contabil: 'CAIXA' | 'COMPETENCIA';
    versao_rotulo: string;
    status: 'RASCUNHO' | 'APROVADO' | 'ENCERRADO' | 'CANCELADO';
    observacoes: string | null;
  }>(
    `SELECT id, escopo, presbiterio_id, igreja_id, ano_fiscal, nome,
            metodo_contabil, versao_rotulo, status, observacoes
     FROM financeiro_orcamentos
     WHERE id = $1 AND deleted_at IS NULL
     LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function createOrcamento(
  scope: FinanceiroScope,
  input: CreateOrcamentoInput,
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `INSERT INTO financeiro_orcamentos (
       escopo, presbiterio_id, igreja_id, ano_fiscal, nome,
       metodo_contabil, versao_rotulo, observacoes
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [
      scope.escopo,
      scope.presbiterioId,
      scope.igrejaId,
      input.ano_fiscal,
      input.nome,
      input.metodo_contabil,
      input.versao_rotulo,
      input.observacoes ?? null,
    ]
  );
  return res.rows[0];
}

export async function updateOrcamento(
  id: string,
  input: UpdateOrcamentoInput,
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE financeiro_orcamentos
     SET nome = COALESCE($2, nome),
         metodo_contabil = COALESCE($3, metodo_contabil),
         versao_rotulo = COALESCE($4, versao_rotulo),
         status = COALESCE($5, status),
         observacoes = CASE WHEN $6::boolean THEN $7 ELSE observacoes END,
         updated_at = NOW()
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING *`,
    [
      id,
      input.nome ?? null,
      input.metodo_contabil ?? null,
      input.versao_rotulo ?? null,
      input.status ?? null,
      input.observacoes !== undefined,
      input.observacoes ?? null,
    ]
  );
  return res.rows[0] ?? null;
}

export async function softDeleteOrcamento(id: string, client?: PoolClient) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE financeiro_orcamentos
     SET deleted_at = NOW(), updated_at = NOW()
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING id`,
    [id]
  );
  return (res.rowCount ?? 0) > 0;
}

export async function replaceOrcamentoLinhas(
  orcamentoId: string,
  linhas: UpsertOrcamentoLinhasInput['linhas'],
  client?: PoolClient
) {
  const dedupedMap = new Map<string, UpsertOrcamentoLinhasInput['linhas'][number]>();
  for (const l of linhas) {
    const key = `${l.categoria_id ?? ''}|${l.centro_custo_id ?? ''}|${l.mes}`;
    dedupedMap.set(key, l);
  }
  const deduped = Array.from(dedupedMap.values());

  const execute = async (db: PoolClient) => {
    for (const l of deduped) {
      await db.query(
        `INSERT INTO financeiro_orcamento_linhas (
           orcamento_id, categoria_id, centro_custo_id, mes, valor_planejado
         ) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (
           orcamento_id,
           COALESCE(categoria_id, '00000000-0000-0000-0000-000000000000'::uuid),
           COALESCE(centro_custo_id, '00000000-0000-0000-0000-000000000000'::uuid),
           mes
         )
         DO UPDATE SET valor_planejado = EXCLUDED.valor_planejado`,
        [orcamentoId, l.categoria_id ?? null, l.centro_custo_id ?? null, l.mes, l.valor_planejado]
      );
    }
  };

  if (client) {
    await execute(client);
    return;
  }

  await withTransaction(execute);
}

export async function getOrcamentoDetalhado(scope: FinanceiroScope, orcamentoId: string) {
  const orc = await findOrcamentoByIdRaw(orcamentoId);
  if (!orc) return null;

  const swT = scopeWhere(scope, 't');
  const dateField = orc.metodo_contabil === 'CAIXA' ? 't.data_pagamento' : 't.data_competencia';
  const statusCond = orc.metodo_contabil === 'CAIXA' ? `AND t.status = 'PAGO'` : '';

  const [linhasRes, realizadosRes, naoClassRes] = await Promise.all([
    pool.query<{
      id: string;
      categoria_id: string | null;
      categoria_nome: string | null;
      categoria_tipo: 'RECEITA' | 'DESPESA' | null;
      centro_custo_id: string | null;
      centro_custo_nome: string | null;
      mes: number;
      valor_planejado: string;
    }>(
      `SELECT l.id, l.categoria_id, cat.nome AS categoria_nome, cat.tipo AS categoria_tipo,
              l.centro_custo_id, cc.nome AS centro_custo_nome,
              l.mes, l.valor_planejado::text
       FROM financeiro_orcamento_linhas l
       LEFT JOIN financeiro_categorias cat ON cat.id = l.categoria_id
       LEFT JOIN financeiro_centros_custos cc ON cc.id = l.centro_custo_id
       WHERE l.orcamento_id = $1
       ORDER BY cat.tipo ASC NULLS LAST, cat.nome ASC NULLS LAST, l.mes ASC`,
      [orcamentoId]
    ),
    pool.query<{
      tipo: 'RECEITA' | 'DESPESA';
      categoria_id: string | null;
      centro_custo_id: string | null;
      mes: number;
      total_realizado: string;
    }>(
      `SELECT
         t.tipo::text AS tipo,
         t.categoria_id,
         t.centro_custo_id,
         EXTRACT(MONTH FROM ${dateField})::int AS mes,
         COALESCE(SUM(t.valor), 0)::numeric(15,2)::text AS total_realizado
       FROM financeiro_transacoes t
       WHERE ${swT.clause}
         AND t.deleted_at IS NULL
         AND t.tipo IN ('RECEITA', 'DESPESA')
         ${statusCond}
         AND ${dateField} IS NOT NULL
         AND EXTRACT(YEAR FROM ${dateField}) = $2
       GROUP BY 1, 2, 3, 4`,
      [...swT.params, orc.ano_fiscal]
    ),
    pool.query<{ nao_classificado_receitas: string; nao_classificado_despesas: string }>(
      `SELECT
         COALESCE(SUM(CASE WHEN t.tipo = 'RECEITA' THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS nao_classificado_receitas,
         COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS nao_classificado_despesas
       FROM financeiro_transacoes t
       WHERE ${swT.clause}
         AND t.deleted_at IS NULL
         AND t.categoria_id IS NULL
         AND t.tipo IN ('RECEITA', 'DESPESA')
         ${statusCond}
         AND ${dateField} IS NOT NULL
         AND EXTRACT(YEAR FROM ${dateField}) = $2`,
      [...swT.params, orc.ano_fiscal]
    ),
  ]);

  let receitasPlanejadas = 0;
  let despesasPlanejadas = 0;
  for (const l of linhasRes.rows) {
    const val = Number(l.valor_planejado);
    if (l.categoria_tipo === 'DESPESA') despesasPlanejadas += val;
    else receitasPlanejadas += val;
  }

  let receitasRealizadas = 0;
  let despesasRealizadas = 0;
  for (const r of realizadosRes.rows) {
    const val = Number(r.total_realizado);
    if (r.tipo === 'RECEITA') receitasRealizadas += val;
    else despesasRealizadas += val;
  }

  const saldoPlanejado = receitasPlanejadas - despesasPlanejadas;
  const saldoRealizado = receitasRealizadas - despesasRealizadas;
  const currentMonth = Math.max(1, new Date().getUTCMonth() + 1);
  const saldoProjetado = (saldoRealizado / currentMonth) * 12;

  return {
    orcamento: orc,
    moeda: 'BRL' as const,
    resumo: {
      receitas_planejadas: receitasPlanejadas.toFixed(2),
      receitas_realizadas: receitasRealizadas.toFixed(2),
      despesas_planejadas: despesasPlanejadas.toFixed(2),
      despesas_realizadas: despesasRealizadas.toFixed(2),
      saldo_planejado: saldoPlanejado.toFixed(2),
      saldo_realizado: saldoRealizado.toFixed(2),
      execucao_receitas_pct:
        receitasPlanejadas > 0 ? Number(((receitasRealizadas / receitasPlanejadas) * 100).toFixed(2)) : 0,
      execucao_despesas_pct:
        despesasPlanejadas > 0 ? Number(((despesasRealizadas / despesasPlanejadas) * 100).toFixed(2)) : 0,
      desvio_saldo: (saldoRealizado - saldoPlanejado).toFixed(2),
      saldo_projetado: saldoProjetado.toFixed(2),
      nao_classificado_receitas: naoClassRes.rows[0]?.nao_classificado_receitas ?? '0.00',
      nao_classificado_despesas: naoClassRes.rows[0]?.nao_classificado_despesas ?? '0.00',
    },
    linhas: linhasRes.rows,
    realizados: realizadosRes.rows,
  };
}
