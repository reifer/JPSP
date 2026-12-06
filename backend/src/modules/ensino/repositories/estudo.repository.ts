import { pool } from '../../../config/database';
import {
  CreateEstudoCategoriaInput,
  CreateEstudoInput,
  EnsinoListQuery,
  UpdateEstudoInput,
} from '../schemas/ensino.schemas';

export async function listCategorias(tenantIgrejaId: string | null) {
  const res = await pool.query(
    `SELECT * FROM ensino_estudo_categorias
     WHERE deleted_at IS NULL
       AND (escopo = 'PRESBITERIO' OR ($1::uuid IS NULL OR igreja_id = $1))
     ORDER BY escopo ASC, nome ASC`,
    [tenantIgrejaId]
  );
  return res.rows;
}

export async function findCategoriaById(id: string) {
  const res = await pool.query(
    `SELECT * FROM ensino_estudo_categorias WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function createCategoria(params: {
  presbiterioId: string | null;
  igrejaId: string | null;
  input: CreateEstudoCategoriaInput;
}) {
  const res = await pool.query(
    `INSERT INTO ensino_estudo_categorias (escopo, presbiterio_id, igreja_id, nome)
     VALUES ($1::escopo_recurso_enum, $2, $3, $4)
     RETURNING *`,
    [
      params.input.escopo,
      params.input.escopo === 'PRESBITERIO' ? params.presbiterioId : null,
      params.input.escopo === 'LOCAL' ? params.igrejaId : null,
      params.input.nome,
    ]
  );
  return res.rows[0]!;
}

export async function softDeleteCategoria(id: string) {
  const res = await pool.query(
    `UPDATE ensino_estudo_categorias SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
    [id]
  );
  return (res.rowCount ?? 0) > 0;
}

export async function listEstudos(tenantIgrejaId: string | null, query: EnsinoListQuery) {
  const conditions = [
    `e.deleted_at IS NULL`,
    `(e.escopo = 'PRESBITERIO' OR ($1::uuid IS NULL OR e.igreja_id = $1))`,
  ];
  const values: unknown[] = [tenantIgrejaId];
  let idx = 2;

  if (query.q) {
    conditions.push(`e.titulo ILIKE $${idx++}`);
    values.push(`%${query.q}%`);
  }
  if (query.escopo) {
    conditions.push(`e.escopo = $${idx++}::escopo_recurso_enum`);
    values.push(query.escopo);
  }

  const whereSql = `WHERE ${conditions.join(' AND ')}`;
  const offset = (query.page - 1) * query.per_page;

  const [rowsRes, countRes] = await Promise.all([
    pool.query(
      `SELECT e.*, ec.nome AS categoria_nome
       FROM ensino_estudos e
       LEFT JOIN ensino_estudo_categorias ec ON ec.id = e.categoria_id
       ${whereSql}
       ORDER BY e.created_at DESC
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...values, query.per_page, offset]
    ),
    pool.query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM ensino_estudos e ${whereSql}`, values),
  ]);

  const total = Number(countRes.rows[0]?.total ?? '0');
  return {
    data: rowsRes.rows,
    meta: {
      page: query.page,
      per_page: query.per_page,
      total,
      total_pages: Math.max(1, Math.ceil(total / query.per_page)),
    },
  };
}

export async function findEstudoById(id: string) {
  const res = await pool.query(
    `SELECT e.*, ec.nome AS categoria_nome
     FROM ensino_estudos e
     LEFT JOIN ensino_estudo_categorias ec ON ec.id = e.categoria_id
     WHERE e.id = $1 AND e.deleted_at IS NULL
     LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function createEstudo(params: {
  presbiterioId: string | null;
  igrejaId: string | null;
  usuarioId: string;
  input: CreateEstudoInput;
}) {
  const res = await pool.query(
    `INSERT INTO ensino_estudos (
       escopo, presbiterio_id, igreja_id, categoria_id, titulo, conteudo_html, anexo_url, criado_por_usuario_id
     ) VALUES ($1::escopo_recurso_enum, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [
      params.input.escopo,
      params.input.escopo === 'PRESBITERIO' ? params.presbiterioId : null,
      params.input.escopo === 'LOCAL' ? params.igrejaId : null,
      params.input.categoria_id ?? null,
      params.input.titulo,
      params.input.conteudo_html ?? null,
      params.input.anexo_url ?? null,
      params.usuarioId,
    ]
  );
  return res.rows[0]!;
}

export async function updateEstudo(id: string, input: UpdateEstudoInput) {
  const res = await pool.query(
    `UPDATE ensino_estudos
     SET categoria_id = COALESCE($2, categoria_id),
         titulo = COALESCE($3, titulo),
         conteudo_html = COALESCE($4, conteudo_html),
         anexo_url = COALESCE($5, anexo_url),
         updated_at = NOW()
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING *`,
    [
      id,
      input.categoria_id ?? null,
      input.titulo ?? null,
      input.conteudo_html ?? null,
      input.anexo_url ?? null,
    ]
  );
  return res.rows[0] ?? null;
}

export async function softDeleteEstudo(id: string) {
  const res = await pool.query(
    `UPDATE ensino_estudos SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
    [id]
  );
  return (res.rowCount ?? 0) > 0;
}
