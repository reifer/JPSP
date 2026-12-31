import { PoolClient } from 'pg';
import { pool } from '../../../config/database';
import { AddMembroCelulaInput, UpdateMembroCelulaInput } from '../schemas/celula.schemas';

export async function listMembrosByCelula(celulaId: string, incluirInativos = false) {
  const activeFilter = incluirInativos ? '' : 'AND cm.ativo = TRUE';
  const res = await pool.query(
    `SELECT cm.id, cm.codigo, cm.celula_id, cm.pessoa_id, cm.funcao, cm.data_entrada, cm.data_saida, cm.ativo,
            p.nome_completo, p.foto_url, p.telefone, p.email, p.status AS pessoa_status
     FROM celula_membros cm
     INNER JOIN pessoas p ON p.id = cm.pessoa_id
     WHERE cm.celula_id = $1 AND p.deleted_at IS NULL ${activeFilter}
     ORDER BY
       CASE cm.funcao
         WHEN 'LIDER' THEN 1
         WHEN 'CO_LIDER' THEN 2
         WHEN 'ANFITRIAO' THEN 3
         WHEN 'MEMBRO' THEN 4
         ELSE 5
       END,
       p.nome_completo ASC`,
    [celulaId]
  );
  return res.rows;
}

export async function isPessoaActiveInCelula(celulaId: string, pessoaId: string): Promise<boolean> {
  const res = await pool.query(
    `SELECT 1 FROM celula_membros WHERE celula_id = $1 AND pessoa_id = $2 AND ativo = TRUE LIMIT 1`,
    [celulaId, pessoaId]
  );
  return (res.rowCount ?? 0) > 0;
}

export async function syncPessoaSemCelula(
  client: PoolClient,
  pessoaId: string
): Promise<void> {
  await client.query(
    `UPDATE pessoas p
     SET sem_celula = NOT EXISTS (
       SELECT 1
       FROM celula_membros cm
       INNER JOIN celulas c ON c.id = cm.celula_id
       WHERE cm.pessoa_id = p.id
         AND cm.ativo = TRUE
         AND c.deleted_at IS NULL
     ),
     updated_at = NOW()
     WHERE p.id = $1
       AND p.deleted_at IS NULL
       AND p.sem_celula IS DISTINCT FROM NOT EXISTS (
         SELECT 1
         FROM celula_membros cm
         INNER JOIN celulas c ON c.id = cm.celula_id
         WHERE cm.pessoa_id = p.id
           AND cm.ativo = TRUE
           AND c.deleted_at IS NULL
       )`,
    [pessoaId]
  );
}

export async function addMembro(
  client: PoolClient,
  igrejaId: string,
  celulaId: string,
  input: AddMembroCelulaInput
) {
  const res = await client.query(
    `INSERT INTO celula_membros (igreja_id, celula_id, pessoa_id, funcao, data_entrada, ativo)
     VALUES ($1, $2, $3, $4::funcao_celula_enum, COALESCE($5::date, CURRENT_DATE), TRUE)
     RETURNING *`,
    [igrejaId, celulaId, input.pessoa_id, input.funcao, input.data_entrada ?? null]
  );
  await client.query(
    `UPDATE pessoas
     SET sem_celula = FALSE, updated_at = NOW()
     WHERE id = $1 AND sem_celula = TRUE`,
    [input.pessoa_id]
  );
  return res.rows[0]!;
}

export async function updateMembro(
  client: PoolClient,
  celulaId: string,
  membroId: string,
  input: UpdateMembroCelulaInput
) {
  const fields: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  if (input.funcao !== undefined) {
    fields.push(`funcao = $${idx++}::funcao_celula_enum`);
    values.push(input.funcao);
  }
  if (input.ativo !== undefined) {
    fields.push(`ativo = $${idx++}`);
    values.push(input.ativo);
    if (input.ativo === false && input.data_saida === undefined) {
      fields.push(`data_saida = CURRENT_DATE`);
    }
  }
  if (input.data_saida !== undefined) {
    fields.push(`data_saida = $${idx++}::date`);
    values.push(input.data_saida);
  }

  if (fields.length === 0) return null;

  values.push(membroId, celulaId);
  const res = await client.query(
    `UPDATE celula_membros SET ${fields.join(', ')} WHERE id = $${idx++} AND celula_id = $${idx} RETURNING *`,
    values
  );
  const updated = res.rows[0] ?? null;
  if (updated?.pessoa_id) {
    await syncPessoaSemCelula(client, updated.pessoa_id as string);
  }
  return updated;
}
