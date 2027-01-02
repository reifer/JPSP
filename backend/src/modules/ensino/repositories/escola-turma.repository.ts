import { PoolClient } from 'pg';
import { pool } from '../../../config/database';
import {
  CreateEscolaInput,
  CreateMatriculaInput,
  CreateTurmaInput,
  EnsinoListQuery,
  UpdateEscolaInput,
  UpdateMatriculaInput,
  UpdateTurmaInput,
} from '../schemas/ensino.schemas';

export async function listEscolas(tenantIgrejaId: string | null) {
  const res = await pool.query(
    `SELECT e.*,
            (SELECT COUNT(*)::int FROM ensino_turmas t WHERE t.escola_id = e.id AND t.deleted_at IS NULL) AS total_turmas
     FROM ensino_escolas e
     WHERE e.deleted_at IS NULL
       AND (e.escopo = 'PRESBITERIO' OR ($1::uuid IS NULL OR e.igreja_id = $1))
     ORDER BY e.escopo ASC, e.nome ASC`,
    [tenantIgrejaId]
  );
  return res.rows;
}

export async function findEscolaById(id: string) {
  const res = await pool.query(
    `SELECT * FROM ensino_escolas WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function countActiveTurmasByEscola(escolaId: string): Promise<number> {
  const res = await pool.query<{ total: string }>(
    `SELECT COUNT(*)::text AS total FROM ensino_turmas WHERE escola_id = $1 AND deleted_at IS NULL`,
    [escolaId]
  );
  return Number(res.rows[0]?.total ?? '0');
}

export async function createEscola(
  params: {
    presbiterioId: string | null;
    igrejaId: string | null;
    input: CreateEscolaInput & { escopo: 'PRESBITERIO' | 'LOCAL' };
  },
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `INSERT INTO ensino_escolas (escopo, presbiterio_id, igreja_id, nome, descricao)
     VALUES ($1::escopo_recurso_enum, $2, $3, $4, $5)
     RETURNING *`,
    [
      params.input.escopo,
      params.input.escopo === 'PRESBITERIO' ? params.presbiterioId : null,
      params.input.escopo === 'LOCAL' ? params.igrejaId : null,
      params.input.nome,
      params.input.descricao ?? null,
    ]
  );
  return res.rows[0]!;
}

export async function updateEscola(id: string, input: UpdateEscolaInput, client?: PoolClient) {
  const db = client ?? pool;
  const hasDescricao = input.descricao !== undefined;
  const res = await db.query(
    `UPDATE ensino_escolas
     SET nome = COALESCE($2, nome),
         descricao = CASE WHEN $3::boolean THEN $4 ELSE descricao END,
         updated_at = NOW()
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING *`,
    [id, input.nome ?? null, hasDescricao, input.descricao ?? null]
  );
  return res.rows[0] ?? null;
}

export async function softDeleteEscola(id: string, client?: PoolClient) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE ensino_escolas SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
    [id]
  );
  return (res.rowCount ?? 0) > 0;
}

export async function listTurmas(tenantIgrejaId: string | null, query: EnsinoListQuery) {
  const conditions = [
    `t.deleted_at IS NULL`,
    `(t.escopo = 'PRESBITERIO' OR ($1::uuid IS NULL OR t.igreja_id = $1))`,
  ];
  const values: unknown[] = [tenantIgrejaId];
  let idx = 2;

  if (query.q) {
    conditions.push(`t.nome ILIKE $${idx++}`);
    values.push(`%${query.q}%`);
  }
  if (query.escopo) {
    conditions.push(`t.escopo = $${idx++}::escopo_recurso_enum`);
    values.push(query.escopo);
  }

  const whereSql = `WHERE ${conditions.join(' AND ')}`;
  const offset = (query.page - 1) * query.per_page;

  const [rowsRes, countRes] = await Promise.all([
    pool.query(
      `SELECT t.*, es.nome AS escola_nome,
              (SELECT COUNT(*)::int FROM ensino_turma_matriculas m WHERE m.turma_id = t.id) AS total_matriculas
       FROM ensino_turmas t
       INNER JOIN ensino_escolas es ON es.id = t.escola_id
       ${whereSql}
       ORDER BY t.created_at DESC
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...values, query.per_page, offset]
    ),
    pool.query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM ensino_turmas t ${whereSql}`, values),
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

export async function findTurmaById(id: string) {
  const res = await pool.query(
    `SELECT t.*, es.nome AS escola_nome
     FROM ensino_turmas t
     INNER JOIN ensino_escolas es ON es.id = t.escola_id
     WHERE t.id = $1 AND t.deleted_at IS NULL
     LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function createTurma(
  params: {
    presbiterioId: string | null;
    igrejaId: string | null;
    input: CreateTurmaInput & { escopo: 'PRESBITERIO' | 'LOCAL' };
  },
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `INSERT INTO ensino_turmas (escopo, presbiterio_id, igreja_id, escola_id, nome, turno, status, descricao)
     VALUES ($1::escopo_recurso_enum, $2, $3, $4, $5, $6::turno_enum, $7::status_turma_enum, $8)
     RETURNING *`,
    [
      params.input.escopo,
      params.input.escopo === 'PRESBITERIO' ? params.presbiterioId : null,
      params.input.escopo === 'LOCAL' ? params.igrejaId : null,
      params.input.escola_id,
      params.input.nome,
      params.input.turno,
      params.input.status,
      params.input.descricao ?? null,
    ]
  );
  return res.rows[0]!;
}

export async function updateTurma(id: string, input: UpdateTurmaInput, client?: PoolClient) {
  const db = client ?? pool;
  const hasDescricao = input.descricao !== undefined;
  const res = await db.query(
    `UPDATE ensino_turmas
     SET nome = COALESCE($2, nome),
         turno = COALESCE($3::turno_enum, turno),
         status = COALESCE($4::status_turma_enum, status),
         descricao = CASE WHEN $5::boolean THEN $6 ELSE descricao END,
         updated_at = NOW()
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING *`,
    [
      id,
      input.nome ?? null,
      input.turno ?? null,
      input.status ?? null,
      hasDescricao,
      input.descricao ?? null,
    ]
  );
  return res.rows[0] ?? null;
}

export async function softDeleteTurma(id: string, client?: PoolClient) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE ensino_turmas SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
    [id]
  );
  return (res.rowCount ?? 0) > 0;
}

export async function isProfessorDaTurma(turmaId: string, pessoaId: string): Promise<boolean> {
  const res = await pool.query(
    `SELECT 1 FROM ensino_turma_matriculas
     WHERE turma_id = $1 AND pessoa_id = $2 AND papel = 'PROFESSOR'
     LIMIT 1`,
    [turmaId, pessoaId]
  );
  return (res.rowCount ?? 0) > 0;
}

export async function listMatriculasByTurma(
  turmaId: string,
  tenantIgrejaId: string | null,
  allowedCelulaIds?: string[]
) {
  const celulaFilter =
    allowedCelulaIds !== undefined
      ? `AND EXISTS (SELECT 1 FROM celula_membros cm WHERE cm.pessoa_id = m.pessoa_id AND cm.ativo = TRUE AND cm.celula_id = ANY($3::uuid[]))`
      : '';

  const values: unknown[] = [turmaId, tenantIgrejaId];
  if (allowedCelulaIds !== undefined) values.push(allowedCelulaIds);

  const res = await pool.query(
    `SELECT m.*, p.nome_completo, p.email, p.telefone, il.nome_juventude AS igreja_nome
     FROM ensino_turma_matriculas m
     INNER JOIN pessoas p ON p.id = m.pessoa_id
     INNER JOIN igrejas_locais il ON il.id = m.igreja_id
     WHERE m.turma_id = $1
       AND ($2::uuid IS NULL OR m.igreja_id = $2)
       ${celulaFilter}
     ORDER BY m.papel DESC, p.nome_completo ASC`,
    values
  );
  return res.rows;
}

export async function createMatricula(
  turmaId: string,
  igrejaId: string,
  input: CreateMatriculaInput,
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `INSERT INTO ensino_turma_matriculas (turma_id, pessoa_id, igreja_id, papel, status_matricula)
     VALUES ($1, $2, $3, $4::papel_turma_enum, 'ATIVO')
     RETURNING *`,
    [turmaId, input.pessoa_id, igrejaId, input.papel]
  );
  return res.rows[0]!;
}

export async function findMatricula(turmaId: string, pessoaId: string) {
  const res = await pool.query<{
    turma_id: string;
    pessoa_id: string;
    igreja_id: string;
    papel: string;
    status_matricula: string;
  }>(
    `SELECT * FROM ensino_turma_matriculas WHERE turma_id = $1 AND pessoa_id = $2 LIMIT 1`,
    [turmaId, pessoaId]
  );
  return res.rows[0] ?? null;
}

export async function updateMatricula(
  turmaId: string,
  pessoaId: string,
  input: UpdateMatriculaInput,
  tenantIgrejaId: string | null = null,
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE ensino_turma_matriculas
     SET papel = COALESCE($3::papel_turma_enum, papel),
         status_matricula = COALESCE($4::status_matricula_enum, status_matricula)
     WHERE turma_id = $1 AND pessoa_id = $2 AND ($5::uuid IS NULL OR igreja_id = $5)
     RETURNING *`,
    [turmaId, pessoaId, input.papel ?? null, input.status_matricula ?? null, tenantIgrejaId]
  );
  return res.rows[0] ?? null;
}

export async function deleteMatricula(
  turmaId: string,
  pessoaId: string,
  tenantIgrejaId: string | null = null,
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `DELETE FROM ensino_turma_matriculas
     WHERE turma_id = $1 AND pessoa_id = $2 AND ($3::uuid IS NULL OR igreja_id = $3)
     RETURNING turma_id`,
    [turmaId, pessoaId, tenantIgrejaId]
  );
  return (res.rowCount ?? 0) > 0;
}
