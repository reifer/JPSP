import { PoolClient } from 'pg';
import { pool } from '../../../config/database';

export async function listCategorias(tenantIgrejaId: string | null) {
  const res = await pool.query(
    `SELECT id, escopo, presbiterio_id, igreja_id, nome, descricao, created_at
     FROM pessoa_categorias
     WHERE deleted_at IS NULL
       AND (escopo = 'PRESBITERIO' OR ($1::uuid IS NULL OR igreja_id = $1))
     ORDER BY escopo ASC, nome ASC`,
    [tenantIgrejaId]
  );
  return res.rows;
}

export async function createCategoria(params: {
  escopo: 'PRESBITERIO' | 'LOCAL';
  presbiterioId: string | null;
  igrejaId: string | null;
  nome: string;
  descricao?: string | null;
}) {
  const res = await pool.query(
    `INSERT INTO pessoa_categorias (escopo, presbiterio_id, igreja_id, nome, descricao)
     VALUES ($1::escopo_recurso_enum, $2, $3, $4, $5)
     RETURNING *`,
    [
      params.escopo,
      params.escopo === 'PRESBITERIO' ? params.presbiterioId : null,
      params.escopo === 'LOCAL' ? params.igrejaId : null,
      params.nome,
      params.descricao ?? null,
    ]
  );
  return res.rows[0]!;
}

export async function listCargos(tenantIgrejaId: string | null) {
  const res = await pool.query(
    `SELECT id, escopo, presbiterio_id, igreja_id, nome, created_at
     FROM pessoa_cargos
     WHERE deleted_at IS NULL
       AND (escopo = 'PRESBITERIO' OR ($1::uuid IS NULL OR igreja_id = $1))
     ORDER BY escopo ASC, nome ASC`,
    [tenantIgrejaId]
  );
  return res.rows;
}

export async function createCargo(params: {
  escopo: 'PRESBITERIO' | 'LOCAL';
  presbiterioId: string | null;
  igrejaId: string | null;
  nome: string;
}) {
  const res = await pool.query(
    `INSERT INTO pessoa_cargos (escopo, presbiterio_id, igreja_id, nome)
     VALUES ($1::escopo_recurso_enum, $2, $3, $4)
     RETURNING *`,
    [
      params.escopo,
      params.escopo === 'PRESBITERIO' ? params.presbiterioId : null,
      params.escopo === 'LOCAL' ? params.igrejaId : null,
      params.nome,
    ]
  );
  return res.rows[0]!;
}

export async function listCamposAdicionais(tenantIgrejaId: string | null) {
  const res = await pool.query(
    `SELECT id, escopo, presbiterio_id, igreja_id, rotulo, tipo_campo, opcoes_json, created_at
     FROM pessoa_campos_adicionais
     WHERE deleted_at IS NULL
       AND (escopo = 'PRESBITERIO' OR ($1::uuid IS NULL OR igreja_id = $1))
     ORDER BY escopo ASC, rotulo ASC`,
    [tenantIgrejaId]
  );
  return res.rows;
}

export async function createCampoAdicional(params: {
  escopo: 'PRESBITERIO' | 'LOCAL';
  presbiterioId: string | null;
  igrejaId: string | null;
  rotulo: string;
  tipoCampo: string;
  opcoesJson?: string[] | null;
}) {
  const res = await pool.query(
    `INSERT INTO pessoa_campos_adicionais (escopo, presbiterio_id, igreja_id, rotulo, tipo_campo, opcoes_json)
     VALUES ($1::escopo_recurso_enum, $2, $3, $4, $5::tipo_campo_adicional_enum, $6::jsonb)
     RETURNING *`,
    [
      params.escopo,
      params.escopo === 'PRESBITERIO' ? params.presbiterioId : null,
      params.escopo === 'LOCAL' ? params.igrejaId : null,
      params.rotulo,
      params.tipoCampo,
      params.opcoesJson ? JSON.stringify(params.opcoesJson) : null,
    ]
  );
  return res.rows[0]!;
}

export async function syncPessoaCategorias(
  client: PoolClient,
  pessoaId: string,
  categoriaIds: string[]
): Promise<void> {
  await client.query(`DELETE FROM pessoa_categoria_vinculos WHERE pessoa_id = $1`, [pessoaId]);
  if (categoriaIds.length > 0) {
    await client.query(
      `INSERT INTO pessoa_categoria_vinculos (pessoa_id, categoria_id)
       SELECT $1, cid FROM UNNEST($2::uuid[]) AS cid
       ON CONFLICT DO NOTHING`,
      [pessoaId, categoriaIds]
    );
  }
}

export async function syncPessoaCargos(
  client: PoolClient,
  pessoaId: string,
  cargoIds: string[]
): Promise<void> {
  await client.query(`DELETE FROM pessoa_cargo_vinculos WHERE pessoa_id = $1`, [pessoaId]);
  if (cargoIds.length > 0) {
    await client.query(
      `INSERT INTO pessoa_cargo_vinculos (pessoa_id, cargo_id)
       SELECT $1, cid FROM UNNEST($2::uuid[]) AS cid
       ON CONFLICT DO NOTHING`,
      [pessoaId, cargoIds]
    );
  }
}

export async function listVinculosFamiliares(pessoaId: string) {
  const res = await pool.query(
    `SELECT vf.id, vf.pessoa_relacionada_id, p.nome_completo, vf.tipo_vinculo, vf.created_at
     FROM pessoa_vinculos_familiares vf
     INNER JOIN pessoas p ON p.id = vf.pessoa_relacionada_id
     WHERE vf.pessoa_id = $1 AND p.deleted_at IS NULL
     ORDER BY p.nome_completo ASC`,
    [pessoaId]
  );
  return res.rows;
}

export async function createVinculoFamiliar(params: {
  igrejaId: string;
  pessoaId: string;
  pessoaRelacionadaId: string;
  tipoVinculo: string;
}) {
  const res = await pool.query(
    `INSERT INTO pessoa_vinculos_familiares (igreja_id, pessoa_id, pessoa_relacionada_id, tipo_vinculo)
     VALUES ($1, $2, $3, $4::tipo_vinculo_familiar_enum)
     RETURNING *`,
    [params.igrejaId, params.pessoaId, params.pessoaRelacionadaId, params.tipoVinculo]
  );
  return res.rows[0]!;
}

export async function deleteVinculoFamiliar(pessoaId: string, vinculoId: string) {
  const res = await pool.query(
    `DELETE FROM pessoa_vinculos_familiares WHERE id = $1 AND pessoa_id = $2 RETURNING id`,
    [vinculoId, pessoaId]
  );
  return (res.rowCount ?? 0) > 0;
}

export async function listTransferenciasByPessoa(pessoaId: string) {
  const res = await pool.query(
    `SELECT pt.*, io.nome_juventude AS igreja_origem_nome, idest.nome_juventude AS igreja_destino_nome
     FROM pessoa_transferencias pt
     INNER JOIN igrejas_locais io ON io.id = pt.igreja_origem_id
     INNER JOIN igrejas_locais idest ON idest.id = pt.igreja_destino_id
     WHERE pt.pessoa_id = $1
     ORDER BY pt.data_transferencia DESC`,
    [pessoaId]
  );
  return res.rows;
}
