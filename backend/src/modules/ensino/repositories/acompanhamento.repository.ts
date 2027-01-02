import { PoolClient } from 'pg';
import { pool } from '../../../config/database';
import { CreateAcompanhamentoInput, UpdateAcompanhamentoInput } from '../schemas/ensino.schemas';

export async function listAcompanhamentos(params: {
  tenantIgrejaId: string | null;
  allowedCelulaIds?: string[];
  restrictToCelulas: boolean;
  membroPessoaId?: string | null;
}) {
  const conditions = [`a.deleted_at IS NULL`];
  const values: unknown[] = [];
  let idx = 1;

  if (params.tenantIgrejaId) {
    conditions.push(`a.igreja_id = $${idx++}`);
    values.push(params.tenantIgrejaId);
  }
  if (params.restrictToCelulas) {
    const cids =
      params.allowedCelulaIds && params.allowedCelulaIds.length > 0
        ? params.allowedCelulaIds
        : ['00000000-0000-0000-0000-000000000000'];
    conditions.push(`a.celula_id = ANY($${idx++}::uuid[])`);
    values.push(cids);
  } else if (params.membroPessoaId) {
    conditions.push(
      `EXISTS (SELECT 1 FROM ensino_acompanhamento_participantes ap WHERE ap.acompanhamento_id = a.id AND ap.pessoa_id = $${idx++})`
    );
    values.push(params.membroPessoaId);
  }

  const res = await pool.query(
    `SELECT a.*, c.nome AS celula_nome,
            COALESCE(
              JSON_AGG(
                JSON_BUILD_OBJECT('pessoa_id', ap.pessoa_id, 'papel', ap.papel, 'nome_completo', p.nome_completo)
              ) FILTER (WHERE ap.pessoa_id IS NOT NULL),
              '[]'
            ) AS participantes
     FROM ensino_acompanhamentos a
     LEFT JOIN celulas c ON c.id = a.celula_id
     LEFT JOIN ensino_acompanhamento_participantes ap ON ap.acompanhamento_id = a.id
     LEFT JOIN pessoas p ON p.id = ap.pessoa_id
     WHERE ${conditions.join(' AND ')}
     GROUP BY a.id, c.nome
     ORDER BY a.created_at DESC`,
    values
  );
  return res.rows;
}

export async function findAcompanhamentoById(id: string) {
  const res = await pool.query(
    `SELECT * FROM ensino_acompanhamentos WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function createAcompanhamento(
  client: PoolClient,
  igrejaId: string,
  input: CreateAcompanhamentoInput,
  initialStatus: 'EM_ANDAMENTO' | 'CONCLUIDO'
) {
  const res = await client.query(
    `INSERT INTO ensino_acompanhamentos (igreja_id, celula_id, titulo, progresso_percentual, data_limite, status)
     VALUES ($1, $2, $3, $4, $5::date, $6::status_acompanhamento_enum)
     RETURNING *`,
    [
      igrejaId,
      input.celula_id ?? null,
      input.titulo,
      input.progresso_percentual,
      input.data_limite ?? null,
      initialStatus,
    ]
  );
  const acomp = res.rows[0]!;

  for (const part of input.participantes) {
    await client.query(
      `INSERT INTO ensino_acompanhamento_participantes (acompanhamento_id, pessoa_id, papel)
       VALUES ($1, $2, $3::papel_acompanhamento_enum)
       ON CONFLICT DO NOTHING`,
      [acomp.id, part.pessoa_id, part.papel]
    );
  }

  return acomp;
}

export async function updateAcompanhamento(
  client: PoolClient,
  id: string,
  input: UpdateAcompanhamentoInput
) {
  const hasCelulaId = input.celula_id !== undefined;
  const hasDataLimite = input.data_limite !== undefined;

  const res = await client.query(
    `UPDATE ensino_acompanhamentos
     SET celula_id = CASE WHEN $2::boolean THEN $3::uuid ELSE celula_id END,
         titulo = COALESCE($4, titulo),
         progresso_percentual = COALESCE($5, progresso_percentual),
         data_limite = CASE WHEN $6::boolean THEN $7::date ELSE data_limite END,
         status = COALESCE($8::status_acompanhamento_enum, status),
         updated_at = NOW()
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING *`,
    [
      id,
      hasCelulaId,
      input.celula_id ?? null,
      input.titulo ?? null,
      input.progresso_percentual ?? null,
      hasDataLimite,
      input.data_limite ?? null,
      input.status ?? null,
    ]
  );
  const acomp = res.rows[0] ?? null;
  if (!acomp) return null;

  if (input.participantes !== undefined) {
    await client.query(
      `DELETE FROM ensino_acompanhamento_participantes WHERE acompanhamento_id = $1`,
      [id]
    );
    for (const part of input.participantes) {
      await client.query(
        `INSERT INTO ensino_acompanhamento_participantes (acompanhamento_id, pessoa_id, papel)
         VALUES ($1, $2, $3::papel_acompanhamento_enum)
         ON CONFLICT DO NOTHING`,
        [id, part.pessoa_id, part.papel]
      );
    }
  }

  return acomp;
}

export async function softDeleteAcompanhamento(id: string, client?: PoolClient) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE ensino_acompanhamentos SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
    [id]
  );
  return (res.rowCount ?? 0) > 0;
}
