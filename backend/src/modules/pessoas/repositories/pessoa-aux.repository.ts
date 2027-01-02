import { PoolClient } from 'pg';
import { pool } from '../../../config/database';
import { toDateOnlyISO } from '../../../shared/utils/timezone';

export async function listCategorias(tenantIgrejaId: string | null) {
  const res = await pool.query(
    `SELECT pc.id, pc.codigo, pc.escopo, pc.presbiterio_id, pc.igreja_id, pc.nome, pc.descricao, pc.created_at,
            COUNT(DISTINCT p.id)::int AS total_pessoas
     FROM pessoa_categorias pc
     LEFT JOIN pessoa_categoria_vinculos pcv ON pcv.categoria_id = pc.id
     LEFT JOIN pessoas p ON p.id = pcv.pessoa_id AND p.deleted_at IS NULL AND ($1::uuid IS NULL OR p.igreja_id = $1)
     WHERE pc.deleted_at IS NULL
       AND (pc.escopo = 'PRESBITERIO' OR ($1::uuid IS NULL OR pc.igreja_id = $1))
     GROUP BY pc.id
     ORDER BY pc.escopo ASC, pc.nome ASC`,
    [tenantIgrejaId]
  );
  return res.rows;
}

export async function findCategoriaByNomeEscopo(params: {
  escopo: 'PRESBITERIO' | 'LOCAL';
  presbiterioId: string | null;
  igrejaId: string | null;
  nome: string;
  excludeId?: string;
}) {
  const res = await pool.query(
    `SELECT id, nome
     FROM pessoa_categorias
     WHERE deleted_at IS NULL
       AND escopo = $1::escopo_recurso_enum
       AND (
         ($1 = 'PRESBITERIO' AND presbiterio_id = $2)
         OR ($1 = 'LOCAL' AND igreja_id = $3)
       )
       AND LOWER(TRIM(nome)) = LOWER(TRIM($4))
       AND ($5::uuid IS NULL OR id <> $5)
     LIMIT 1`,
    [params.escopo, params.presbiterioId, params.igrejaId, params.nome, params.excludeId ?? null]
  );
  return res.rows[0] ?? null;
}

export async function countActivePessoasByCategoria(categoriaId: string): Promise<number> {
  const res = await pool.query<{ total: number }>(
    `SELECT COUNT(DISTINCT p.id)::int AS total
     FROM pessoa_categoria_vinculos pcv
     INNER JOIN pessoas p ON p.id = pcv.pessoa_id
     WHERE pcv.categoria_id = $1 AND p.deleted_at IS NULL`,
    [categoriaId]
  );
  return res.rows[0]?.total ?? 0;
}

export async function deleteVinculosByCategoria(client: PoolClient, categoriaId: string): Promise<void> {
  await client.query(`DELETE FROM pessoa_categoria_vinculos WHERE categoria_id = $1`, [categoriaId]);
}

export async function listCategoriasByPessoa(pessoaId: string) {
  const res = await pool.query<{
    id: string;
    codigo: number;
    escopo: string;
    nome: string;
    descricao: string | null;
  }>(
    `SELECT pc.id, pc.codigo, pc.escopo, pc.nome, pc.descricao
     FROM pessoa_categoria_vinculos pcv
     INNER JOIN pessoa_categorias pc ON pc.id = pcv.categoria_id
     WHERE pcv.pessoa_id = $1 AND pc.deleted_at IS NULL
     ORDER BY pc.nome ASC`,
    [pessoaId]
  );
  return res.rows;
}

export async function createCategoria(
  params: {
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterioId: string | null;
    igrejaId: string | null;
    nome: string;
    descricao?: string | null;
  },
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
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

export async function findCategoriaById(id: string, client?: PoolClient) {
  const db = client ?? pool;
  const res = await db.query(
    `SELECT * FROM pessoa_categorias WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function updateCategoria(
  id: string,
  input: { nome?: string; descricao?: string | null },
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE pessoa_categorias
     SET nome = COALESCE($2, nome),
         descricao = CASE WHEN $3::boolean THEN $4 ELSE descricao END
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING *`,
    [id, input.nome ?? null, input.descricao !== undefined, input.descricao ?? null]
  );
  return res.rows[0] ?? null;
}

export async function softDeleteCategoria(id: string, client?: PoolClient) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE pessoa_categorias SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
    [id]
  );
  return (res.rowCount ?? 0) > 0;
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

export async function createCargo(
  params: {
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterioId: string | null;
    igrejaId: string | null;
    nome: string;
  },
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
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

export async function findCargoById(id: string, client?: PoolClient) {
  const db = client ?? pool;
  const res = await db.query(
    `SELECT * FROM pessoa_cargos WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function updateCargo(
  id: string,
  input: { nome?: string },
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE pessoa_cargos
     SET nome = COALESCE($2, nome)
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING *`,
    [id, input.nome ?? null]
  );
  return res.rows[0] ?? null;
}

export async function softDeleteCargo(id: string, client?: PoolClient) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE pessoa_cargos SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
    [id]
  );
  return (res.rowCount ?? 0) > 0;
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

export async function createCampoAdicional(
  params: {
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterioId: string | null;
    igrejaId: string | null;
    rotulo: string;
    tipoCampo: string;
    opcoesJson?: string[] | null;
  },
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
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

export async function findCampoAdicionalById(id: string) {
  const res = await pool.query(
    `SELECT * FROM pessoa_campos_adicionais WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function updateCampoAdicional(
  id: string,
  input: { rotulo?: string; tipo_campo?: string; opcoes_json?: string[] | null },
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE pessoa_campos_adicionais
     SET rotulo = COALESCE($2, rotulo),
         tipo_campo = COALESCE($3::tipo_campo_adicional_enum, tipo_campo),
         opcoes_json = CASE WHEN $4::boolean THEN $5::jsonb ELSE opcoes_json END
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING *`,
    [
      id,
      input.rotulo ?? null,
      input.tipo_campo ?? null,
      input.opcoes_json !== undefined,
      input.opcoes_json ? JSON.stringify(input.opcoes_json) : null,
    ]
  );
  return res.rows[0] ?? null;
}

export async function softDeleteCampoAdicional(id: string, client?: PoolClient) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE pessoa_campos_adicionais SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
    [id]
  );
  return (res.rowCount ?? 0) > 0;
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

export async function listCargosByPessoa(pessoaId: string) {
  const res = await pool.query<{
    id: string;
    escopo: string;
    nome: string;
  }>(
    `SELECT pc.id, pc.escopo, pc.nome
     FROM pessoa_cargo_vinculos pcv
     INNER JOIN pessoa_cargos pc ON pc.id = pcv.cargo_id
     WHERE pcv.pessoa_id = $1 AND pc.deleted_at IS NULL
     ORDER BY pc.nome ASC`,
    [pessoaId]
  );
  return res.rows;
}

export async function listValoresCamposAdicionaisByPessoa(pessoaId: string) {
  const res = await pool.query<{
    campo_id: string;
    rotulo: string;
    tipo_campo: string;
    valor_texto: string | null;
    valor_data: string | null;
    valor_json: unknown;
    arquivo_url: string | null;
  }>(
    `SELECT pv.campo_id,
            pca.rotulo,
            pca.tipo_campo::text AS tipo_campo,
            pv.valor_texto,
            CASE WHEN pv.valor_data IS NOT NULL THEN TO_CHAR(pv.valor_data, 'YYYY-MM-DD') ELSE NULL END AS valor_data,
            pv.valor_json,
            pv.arquivo_url
     FROM pessoa_valores_campos_adicionais pv
     INNER JOIN pessoa_campos_adicionais pca ON pca.id = pv.campo_id
     WHERE pv.pessoa_id = $1 AND pca.deleted_at IS NULL
     ORDER BY pca.rotulo ASC`,
    [pessoaId]
  );
  return res.rows;
}

export async function syncPessoaCamposAdicionais(
  client: PoolClient,
  pessoaId: string,
  valores: Array<{
    campo_id: string;
    valor_texto?: string | null;
    valor_data?: Date | string | null;
    valor_json?: unknown;
    arquivo_url?: string | null;
  }>
): Promise<void> {
  await client.query(`DELETE FROM pessoa_valores_campos_adicionais WHERE pessoa_id = $1`, [
    pessoaId,
  ]);
  for (const item of valores) {
    const valorTexto =
      typeof item.valor_texto === 'string' && item.valor_texto.trim().length > 0
        ? item.valor_texto.trim()
        : null;
    const valorData =
      item.valor_data instanceof Date
        ? toDateOnlyISO(item.valor_data)
        : typeof item.valor_data === 'string' && item.valor_data.trim().length > 0
        ? item.valor_data.trim().slice(0, 10)
        : null;
    const hasValorJson =
      item.valor_json !== undefined &&
      item.valor_json !== null &&
      (!Array.isArray(item.valor_json) || item.valor_json.length > 0);
    const arquivoUrl =
      typeof item.arquivo_url === 'string' && item.arquivo_url.trim().length > 0
        ? item.arquivo_url.trim()
        : null;

    if (!valorTexto && !valorData && !hasValorJson && !arquivoUrl) {
      continue;
    }

    await client.query(
      `INSERT INTO pessoa_valores_campos_adicionais (
         pessoa_id, campo_id, valor_texto, valor_data, valor_json, arquivo_url, updated_at
       ) VALUES ($1, $2, $3, $4::date, $5::jsonb, $6, NOW())
       ON CONFLICT (pessoa_id, campo_id) DO UPDATE SET
         valor_texto = EXCLUDED.valor_texto,
         valor_data = EXCLUDED.valor_data,
         valor_json = EXCLUDED.valor_json,
         arquivo_url = EXCLUDED.arquivo_url,
         updated_at = NOW()`,
      [
        pessoaId,
        item.campo_id,
        valorTexto,
        valorData,
        hasValorJson ? JSON.stringify(item.valor_json) : null,
        arquivoUrl,
      ]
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

export async function createVinculoFamiliar(
  params: {
    igrejaId: string;
    pessoaId: string;
    pessoaRelacionadaId: string;
    tipoVinculo: string;
  },
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `INSERT INTO pessoa_vinculos_familiares (igreja_id, pessoa_id, pessoa_relacionada_id, tipo_vinculo)
     VALUES ($1, $2, $3, $4::tipo_vinculo_familiar_enum)
     RETURNING *`,
    [params.igrejaId, params.pessoaId, params.pessoaRelacionadaId, params.tipoVinculo]
  );
  return res.rows[0]!;
}

export async function findVinculoFamiliarById(pessoaId: string, vinculoId: string) {
  const res = await pool.query<{
    id: string;
    igreja_id: string;
    pessoa_id: string;
    pessoa_relacionada_id: string;
    tipo_vinculo: string;
    created_at: Date;
  }>(
    `SELECT * FROM pessoa_vinculos_familiares WHERE id = $1 AND pessoa_id = $2 LIMIT 1`,
    [vinculoId, pessoaId]
  );
  return res.rows[0] ?? null;
}

export async function deleteVinculoFamiliar(
  pessoaId: string,
  vinculoId: string,
  tenantIgrejaId: string | null = null,
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `DELETE FROM pessoa_vinculos_familiares
     WHERE id = $1 AND pessoa_id = $2 AND ($3::uuid IS NULL OR igreja_id = $3)
     RETURNING id`,
    [vinculoId, pessoaId, tenantIgrejaId]
  );
  return (res.rowCount ?? 0) > 0;
}

export async function syncConjugeVinculoFamiliar(
  client: PoolClient,
  params: {
    igrejaId: string | null;
    pessoaId: string;
    conjugePessoaId: string | null;
  }
): Promise<void> {
  await client.query(
    `DELETE FROM pessoa_vinculos_familiares
     WHERE tipo_vinculo = 'SPOUSE'
       AND (
         (pessoa_id = $1 AND ($2::uuid IS NULL OR pessoa_relacionada_id <> $2))
         OR (pessoa_relacionada_id = $1 AND ($2::uuid IS NULL OR pessoa_id <> $2))
       )`,
    [params.pessoaId, params.conjugePessoaId]
  );

  if (!params.conjugePessoaId || !params.igrejaId || params.conjugePessoaId === params.pessoaId) {
    return;
  }

  await client.query(
    `INSERT INTO pessoa_vinculos_familiares (igreja_id, pessoa_id, pessoa_relacionada_id, tipo_vinculo)
     VALUES ($1, $2, $3, 'SPOUSE'::tipo_vinculo_familiar_enum)
     ON CONFLICT (pessoa_id, pessoa_relacionada_id, tipo_vinculo) DO NOTHING`,
    [params.igrejaId, params.pessoaId, params.conjugePessoaId]
  );
  await client.query(
    `INSERT INTO pessoa_vinculos_familiares (igreja_id, pessoa_id, pessoa_relacionada_id, tipo_vinculo)
     VALUES ($1, $3, $2, 'SPOUSE'::tipo_vinculo_familiar_enum)
     ON CONFLICT (pessoa_id, pessoa_relacionada_id, tipo_vinculo) DO NOTHING`,
    [params.igrejaId, params.pessoaId, params.conjugePessoaId]
  );
  await client.query(
    `UPDATE pessoas
     SET conjuge_pessoa_id = $2,
         estado_civil = 'CASADO'::estado_civil_enum,
         updated_at = NOW()
     WHERE id = $1
       AND deleted_at IS NULL
       AND (conjuge_pessoa_id IS NULL OR conjuge_pessoa_id = $2)`,
    [params.conjugePessoaId, params.pessoaId]
  );
}

export async function listTransferenciasByPessoa(pessoaId: string) {
  const res = await pool.query(
    `SELECT pt.*,
            COALESCE(NULLIF(TRIM(io.nome_igreja), ''), io.nome_juventude) AS igreja_origem_nome,
            COALESCE(NULLIF(TRIM(idest.nome_igreja), ''), idest.nome_juventude) AS igreja_destino_nome
     FROM pessoa_transferencias pt
     INNER JOIN igrejas_locais io ON io.id = pt.igreja_origem_id
     INNER JOIN igrejas_locais idest ON idest.id = pt.igreja_destino_id
     WHERE pt.pessoa_id = $1
     ORDER BY pt.data_transferencia DESC`,
    [pessoaId]
  );
  return res.rows;
}
