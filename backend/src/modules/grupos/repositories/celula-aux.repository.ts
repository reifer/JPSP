import { PoolClient } from 'pg';
import { pool } from '../../../config/database';
import { RelatorioCelulaQuery } from '../schemas/celula.schemas';

export async function listCategorias(tenantIgrejaId: string | null) {
  const res = await pool.query(
    `SELECT cc.id, cc.codigo, cc.presbiterio_id, cc.igreja_id, cc.nome, cc.descricao, cc.is_sistema, cc.created_at,
            COUNT(DISTINCT c.id)::int AS total_celulas
     FROM celula_categorias cc
     LEFT JOIN celula_categoria_vinculos ccv ON ccv.categoria_id = cc.id
     LEFT JOIN celulas c ON c.id = ccv.celula_id AND c.deleted_at IS NULL
     WHERE cc.deleted_at IS NULL
       AND (cc.is_sistema = TRUE OR cc.presbiterio_id IS NOT NULL OR ($1::uuid IS NULL OR cc.igreja_id = $1))
     GROUP BY cc.id
     ORDER BY cc.is_sistema DESC, cc.nome ASC`,
    [tenantIgrejaId]
  );
  return res.rows;
}

export async function findCategoriaByNomeEscopo(params: {
  presbiterioId: string | null;
  igrejaId: string | null;
  nome: string;
  excludeId?: string;
}) {
  const res = await pool.query(
    `SELECT id, nome
     FROM celula_categorias
     WHERE deleted_at IS NULL
       AND is_sistema = FALSE
       AND (
         ($1::uuid IS NOT NULL AND presbiterio_id = $1)
         OR ($2::uuid IS NOT NULL AND igreja_id = $2)
       )
       AND LOWER(TRIM(nome)) = LOWER(TRIM($3))
       AND ($4::uuid IS NULL OR id <> $4)
     LIMIT 1`,
    [params.presbiterioId, params.igrejaId, params.nome, params.excludeId ?? null]
  );
  return res.rows[0] ?? null;
}

export async function countActiveCelulasByCategoria(categoriaId: string): Promise<number> {
  const res = await pool.query<{ total: number }>(
    `SELECT COUNT(DISTINCT c.id)::int AS total
     FROM celula_categoria_vinculos ccv
     INNER JOIN celulas c ON c.id = ccv.celula_id
     WHERE ccv.categoria_id = $1 AND c.deleted_at IS NULL`,
    [categoriaId]
  );
  return res.rows[0]?.total ?? 0;
}

export async function deleteVinculosByCategoria(client: PoolClient, categoriaId: string): Promise<void> {
  await client.query(`DELETE FROM celula_categoria_vinculos WHERE categoria_id = $1`, [categoriaId]);
}

export async function findCategoriaById(id: string) {
  const res = await pool.query(
    `SELECT * FROM celula_categorias WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function createCategoria(
  params: {
    presbiterioId: string | null;
    igrejaId: string | null;
    nome: string;
    descricao?: string | null;
  },
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `INSERT INTO celula_categorias (presbiterio_id, igreja_id, nome, descricao, is_sistema)
     VALUES ($1, $2, $3, $4, FALSE)
     RETURNING *`,
    [params.presbiterioId, params.igrejaId, params.nome, params.descricao ?? null]
  );
  return res.rows[0]!;
}

export async function updateCategoria(
  id: string,
  nome?: string,
  descricao?: string | null,
  client?: PoolClient
) {
  const db = client ?? pool;
  const hasDescricao = descricao !== undefined;
  const res = await db.query(
    `UPDATE celula_categorias
     SET nome = COALESCE($2, nome),
         descricao = CASE WHEN $3::boolean THEN $4 ELSE descricao END
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING *`,
    [id, nome ?? null, hasDescricao, descricao ?? null]
  );
  return res.rows[0] ?? null;
}

export async function softDeleteCategoria(id: string, client?: PoolClient) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE celula_categorias SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
    [id]
  );
  return (res.rowCount ?? 0) > 0;
}

export async function getRelatorioCelula(
  tipo: string,
  tenantIgrejaId: string | null,
  query: RelatorioCelulaQuery
) {
  const params: unknown[] = [tenantIgrejaId];
  let idx = 2;
  const pushParam = (val: unknown) => {
    params.push(val);
    return `$${idx++}`;
  };

  const celulaIdParam = query.celula_id ? pushParam(query.celula_id) : null;
  const categoriaIdParam = query.categoria_id ? pushParam(query.categoria_id) : null;
  const dataInicioParam = query.data_inicio ? pushParam(query.data_inicio) : null;
  const dataFimParam = query.data_fim ? pushParam(query.data_fim) : null;

  const celulaFilter = (alias: string) => {
    const conds: string[] = [];
    if (celulaIdParam) conds.push(`${alias}.id = ${celulaIdParam}::uuid`);
    if (categoriaIdParam) {
      conds.push(
        `EXISTS (SELECT 1 FROM celula_categoria_vinculos ccv_f WHERE ccv_f.celula_id = ${alias}.id AND ccv_f.categoria_id = ${categoriaIdParam}::uuid)`
      );
    }
    return conds.length ? `AND ${conds.join(' AND ')}` : '';
  };

  const reuniaoFilter = (alias: string) => {
    const conds: string[] = [];
    if (celulaIdParam) conds.push(`${alias}.celula_id = ${celulaIdParam}::uuid`);
    if (categoriaIdParam) {
      conds.push(
        `EXISTS (SELECT 1 FROM celula_categoria_vinculos ccv_f WHERE ccv_f.celula_id = ${alias}.celula_id AND ccv_f.categoria_id = ${categoriaIdParam}::uuid)`
      );
    }
    if (dataInicioParam) conds.push(`${alias}.data_reuniao >= ${dataInicioParam}::date`);
    if (dataFimParam) conds.push(`${alias}.data_reuniao <= ${dataFimParam}::date`);
    return conds.length ? `AND ${conds.join(' AND ')}` : '';
  };

  let sql = '';
  switch (tipo) {
    case 'reunioes':
      sql = `SELECT c.nome AS label, COUNT(cr.id)::int AS total
             FROM celulas c
             LEFT JOIN celula_reunioes cr ON cr.celula_id = c.id ${reuniaoFilter('cr')}
             WHERE c.deleted_at IS NULL AND ($1::uuid IS NULL OR c.igreja_id = $1) ${celulaFilter('c')}
             GROUP BY c.nome ORDER BY total DESC`;
      break;
    case 'pessoas_vs_visitantes':
      sql = `SELECT 'Membros Presentes' AS label, COUNT(*) FILTER (WHERE crp.presente = TRUE)::int AS total
             FROM celula_reuniao_presencas crp
             INNER JOIN celula_reunioes cr ON cr.id = crp.reuniao_id
             WHERE ($1::uuid IS NULL OR cr.igreja_id = $1) ${reuniaoFilter('cr')}
             UNION ALL
             SELECT 'Visitantes' AS label, COALESCE(SUM(cr.qtd_visitantes), 0)::int AS total
             FROM celula_reunioes cr
             WHERE ($1::uuid IS NULL OR cr.igreja_id = $1) ${reuniaoFilter('cr')}`;
      break;
    case 'pessoas_ausentes':
      sql = `SELECT p.nome_completo AS label, COUNT(*)::int AS total
             FROM celula_reuniao_presencas crp
             INNER JOIN celula_reunioes cr ON cr.id = crp.reuniao_id
             INNER JOIN pessoas p ON p.id = crp.pessoa_id
             WHERE crp.presente = FALSE AND ($1::uuid IS NULL OR cr.igreja_id = $1) ${reuniaoFilter('cr')}
             GROUP BY p.nome_completo ORDER BY total DESC LIMIT 20`;
      break;
    case 'pessoas_presentes':
      sql = `SELECT p.nome_completo AS label, COUNT(*)::int AS total
             FROM celula_reuniao_presencas crp
             INNER JOIN celula_reunioes cr ON cr.id = crp.reuniao_id
             INNER JOIN pessoas p ON p.id = crp.pessoa_id
             WHERE crp.presente = TRUE AND ($1::uuid IS NULL OR cr.igreja_id = $1) ${reuniaoFilter('cr')}
             GROUP BY p.nome_completo ORDER BY total DESC LIMIT 20`;
      break;
    case 'pessoas_sem_grupos':
      sql = `SELECT p.id, p.nome_completo AS label, p.telefone, p.email, 1 AS total
             FROM pessoas p
             WHERE p.deleted_at IS NULL AND p.status = 'ATIVO'
               AND ($1::uuid IS NULL OR p.igreja_id = $1)
               AND NOT EXISTS (
                 SELECT 1 FROM celula_membros cm
                 INNER JOIN celulas c ON c.id = cm.celula_id
                 WHERE cm.pessoa_id = p.id AND cm.ativo = TRUE AND c.deleted_at IS NULL
               )
             ORDER BY p.nome_completo ASC`;
      break;
    case 'categorias':
      sql = `SELECT cc.nome AS label, COUNT(ccv.celula_id)::int AS total
             FROM celula_categorias cc
             LEFT JOIN celula_categoria_vinculos ccv ON ccv.categoria_id = cc.id
             LEFT JOIN celulas c ON c.id = ccv.celula_id AND c.deleted_at IS NULL
             WHERE cc.deleted_at IS NULL AND ($1::uuid IS NULL OR c.igreja_id = $1 OR c.id IS NULL)
               ${categoriaIdParam ? `AND cc.id = ${categoriaIdParam}::uuid` : ''}
               ${celulaIdParam ? `AND c.id = ${celulaIdParam}::uuid` : ''}
             GROUP BY cc.nome ORDER BY total DESC`;
      break;
    case 'novos_grupos':
      sql = `SELECT COALESCE(TO_CHAR(c.data_abertura, 'YYYY-MM'), 'Sem data') AS label, COUNT(*)::int AS total
             FROM celulas c
             WHERE c.deleted_at IS NULL AND ($1::uuid IS NULL OR c.igreja_id = $1) ${celulaFilter('c')}
               ${dataInicioParam ? `AND c.data_abertura >= ${dataInicioParam}::date` : ''}
               ${dataFimParam ? `AND c.data_abertura <= ${dataFimParam}::date` : ''}
             GROUP BY label ORDER BY label DESC`;
      break;
    case 'grupos_ativos':
      sql = `SELECT c.nome AS label, 1 AS total FROM celulas c
             WHERE c.deleted_at IS NULL AND c.status = 'ATIVO' AND ($1::uuid IS NULL OR c.igreja_id = $1) ${celulaFilter('c')}
             ORDER BY c.nome ASC`;
      break;
    case 'grupos_inativos':
      sql = `SELECT c.nome AS label, 1 AS total FROM celulas c
             WHERE c.deleted_at IS NULL AND c.status = 'INATIVO' AND ($1::uuid IS NULL OR c.igreja_id = $1) ${celulaFilter('c')}
             ORDER BY c.nome ASC`;
      break;
    case 'lideres':
    case 'co_lideres':
    case 'anfitrioes': {
      const funcao =
        tipo === 'lideres' ? 'LIDER' : tipo === 'co_lideres' ? 'CO_LIDER' : 'ANFITRIAO';
      sql = `SELECT p.nome_completo AS label, COUNT(cm.celula_id)::int AS total
             FROM celula_membros cm
             INNER JOIN celulas c ON c.id = cm.celula_id
             INNER JOIN pessoas p ON p.id = cm.pessoa_id
             WHERE cm.ativo = TRUE AND c.deleted_at IS NULL AND p.deleted_at IS NULL
               AND cm.funcao = '${funcao}'::funcao_celula_enum
               AND ($1::uuid IS NULL OR cm.igreja_id = $1) ${celulaFilter('c')}
             GROUP BY p.nome_completo ORDER BY total DESC`;
      break;
    }
    case 'mapa_grupos':
      sql = `SELECT c.id, c.nome AS label, c.latitude, c.longitude, c.bairro, c.cidade, 1 AS total
             FROM celulas c
             WHERE c.deleted_at IS NULL AND ($1::uuid IS NULL OR c.igreja_id = $1) ${celulaFilter('c')}
             ORDER BY c.nome ASC`;
      break;
    case 'dias_horarios':
    default:
      sql = `SELECT c.dia_semana::text || ' - ' || COALESCE(c.turno::text, 'NAO_DEFINIDO') AS label, COUNT(*)::int AS total
             FROM celulas c
             WHERE c.deleted_at IS NULL AND ($1::uuid IS NULL OR c.igreja_id = $1) ${celulaFilter('c')}
             GROUP BY label ORDER BY total DESC`;
      break;
  }

  const res = await pool.query(sql, params);
  return res.rows;
}
