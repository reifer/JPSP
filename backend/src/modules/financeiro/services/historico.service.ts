import { Request } from 'express';
import { pool } from '../../../config/database';
import { resolveFinanceiroScope } from '../financeiro-scope';
import { HistoricoQuery } from '../schemas/financeiro.schemas';

export async function listHistoricoFinanceiro(req: Request, query: HistoricoQuery) {
  const scope = resolveFinanceiroScope(req);
  const params: unknown[] = [];
  const conditions: string[] = [`al.entidade LIKE 'financeiro_%'`];

  if (scope.escopo === 'PRESBITERIO') {
    params.push(scope.presbiterioId);
    conditions.push(`al.presbiterio_id = $${params.length} AND al.igreja_id IS NULL`);
  } else {
    params.push(scope.igrejaId);
    conditions.push(`al.igreja_id = $${params.length}`);
  }

  if (query.data_inicio) {
    params.push(query.data_inicio);
    conditions.push(`al.created_at::date >= $${params.length}::date`);
  }
  if (query.data_fim) {
    params.push(query.data_fim);
    conditions.push(`al.created_at::date <= $${params.length}::date`);
  }
  if (query.entidade) {
    params.push(query.entidade);
    conditions.push(`al.entidade = $${params.length}`);
  }
  if (query.acao) {
    params.push(query.acao);
    conditions.push(`al.acao = $${params.length}`);
  }

  const whereSql = conditions.join(' AND ');
  const offset = (query.page - 1) * query.per_page;
  const listParams = [...params, query.per_page, offset];

  const [rowsRes, countRes] = await Promise.all([
    pool.query(
      `SELECT al.id, al.entidade, al.entidade_id, al.acao,
              al.dados_anteriores, al.dados_novos, al.ip_address, al.created_at,
              u.email_login AS usuario_email, p.nome_completo AS usuario_nome
       FROM audit_logs al
       LEFT JOIN usuarios u ON u.id = al.usuario_id
       LEFT JOIN pessoas p ON p.id = u.pessoa_id
       WHERE ${whereSql}
       ORDER BY al.created_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    ),
    pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM audit_logs al WHERE ${whereSql}`,
      params
    ),
  ]);

  const total = Number(countRes.rows[0]?.total ?? 0);
  return {
    items: rowsRes.rows,
    meta: {
      total,
      page: query.page,
      per_page: query.per_page,
      total_pages: Math.max(1, Math.ceil(total / query.per_page)),
    },
  };
}
