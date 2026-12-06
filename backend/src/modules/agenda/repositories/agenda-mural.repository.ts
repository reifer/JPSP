import { pool } from '../../../config/database';
import { CreateMuralInput, UpdateMuralInput } from '../schemas/agenda.schemas';

export async function listMurais(params: {
  tenantIgrejaId: string | null;
  apenasAtivos: boolean;
}) {
  const expiraFilter = params.apenasAtivos
    ? `AND (expira_em IS NULL OR expira_em > NOW())`
    : '';

  const res = await pool.query(
    `SELECT *
     FROM agenda_murais
     WHERE deleted_at IS NULL
       AND (escopo = 'PRESBITERIO' OR ($1::uuid IS NULL OR igreja_id = $1))
       ${expiraFilter}
     ORDER BY ordem_exibicao ASC, created_at DESC`,
    [params.tenantIgrejaId]
  );
  return res.rows;
}

export async function findMuralById(id: string) {
  const res = await pool.query(
    `SELECT * FROM agenda_murais WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function createMural(params: {
  escopo: 'PRESBITERIO' | 'LOCAL';
  presbiterioId: string | null;
  igrejaId: string | null;
  input: CreateMuralInput;
}) {
  const res = await pool.query(
    `INSERT INTO agenda_murais (
       escopo, presbiterio_id, igreja_id, tipo_item, titulo,
       conteudo_texto, imagem_url, ordem_exibicao, expira_em
     ) VALUES ($1::escopo_recurso_enum, $2, $3, $4::tipo_mural_enum, $5, $6, $7, $8, $9::timestamptz)
     RETURNING *`,
    [
      params.escopo,
      params.escopo === 'PRESBITERIO' ? params.presbiterioId : null,
      params.escopo === 'LOCAL' ? params.igrejaId : null,
      params.input.tipo_item,
      params.input.titulo ?? null,
      params.input.conteudo_texto ?? null,
      params.input.imagem_url ?? null,
      params.input.ordem_exibicao,
      params.input.expira_em ?? null,
    ]
  );
  return res.rows[0]!;
}

export async function updateMural(id: string, input: UpdateMuralInput) {
  const res = await pool.query(
    `UPDATE agenda_murais
     SET titulo = COALESCE($2, titulo),
         conteudo_texto = COALESCE($3, conteudo_texto),
         imagem_url = COALESCE($4, imagem_url),
         ordem_exibicao = COALESCE($5, ordem_exibicao),
         expira_em = COALESCE($6::timestamptz, expira_em),
         updated_at = NOW()
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING *`,
    [
      id,
      input.titulo ?? null,
      input.conteudo_texto ?? null,
      input.imagem_url ?? null,
      input.ordem_exibicao ?? null,
      input.expira_em ?? null,
    ]
  );
  return res.rows[0] ?? null;
}

export async function softDeleteMural(id: string) {
  const res = await pool.query(
    `UPDATE agenda_murais SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
    [id]
  );
  return (res.rowCount ?? 0) > 0;
}
