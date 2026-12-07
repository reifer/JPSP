import { PoolClient } from 'pg';
import { pool } from '../../../config/database';
import { CreateCelulaInput, ListCelulasQuery, UpdateCelulaInput } from '../schemas/celula.schemas';

export interface CelulaRow {
  id: string;
  igreja_id: string;
  igreja_nome?: string;
  celula_origem_id: string | null;
  nome: string;
  capa_url: string | null;
  data_abertura: string | null;
  dia_semana: string;
  horario: string | null;
  turno: string | null;
  perfil_genero: string;
  endereco: string | null;
  numero: string | null;
  bairro: string | null;
  cidade: string | null;
  estado: string | null;
  pais: string | null;
  latitude: string | null;
  longitude: string | null;
  anotacoes: string | null;
  ultima_reuniao_em: Date | null;
  status: 'ATIVO' | 'INATIVO' | 'ARQUIVADO';
  ativo: boolean;
  total_membros?: number;
  created_at: Date;
  updated_at: Date;
}

export async function listCelulas(params: {
  query: ListCelulasQuery;
  tenantIgrejaId: string | null;
  allowedCelulaIds?: string[];
  restrictToAllowedCelulas: boolean;
  membroPessoaId?: string | null;
}) {
  const { query, tenantIgrejaId, allowedCelulaIds, restrictToAllowedCelulas, membroPessoaId } = params;
  const conditions: string[] = ['c.deleted_at IS NULL'];
  const values: unknown[] = [];
  let idx = 1;

  const effectiveIgrejaId = tenantIgrejaId ?? query.igrejaId ?? null;
  if (effectiveIgrejaId) {
    conditions.push(`c.igreja_id = $${idx++}`);
    values.push(effectiveIgrejaId);
  }

  if (restrictToAllowedCelulas) {
    const ids = allowedCelulaIds && allowedCelulaIds.length > 0 ? allowedCelulaIds : ['00000000-0000-0000-0000-000000000000'];
    conditions.push(`c.id = ANY($${idx++}::uuid[])`);
    values.push(ids);
  } else if (membroPessoaId) {
    conditions.push(
      `EXISTS (SELECT 1 FROM celula_membros cm WHERE cm.celula_id = c.id AND cm.pessoa_id = $${idx++} AND cm.ativo = TRUE)`
    );
    values.push(membroPessoaId);
  }

  if (query.status && query.status.length > 0) {
    conditions.push(`c.status::text = ANY($${idx++}::text[])`);
    values.push(query.status);
  }

  if (query.q) {
    conditions.push(`(c.nome ILIKE $${idx} OR c.bairro ILIKE $${idx})`);
    values.push(`%${query.q}%`);
    idx++;
  }

  if (query.dia_semana && query.dia_semana.length > 0) {
    conditions.push(`c.dia_semana::text = ANY($${idx++}::text[])`);
    values.push(query.dia_semana);
  }

  if (query.turno && query.turno.length > 0) {
    conditions.push(`c.turno::text = ANY($${idx++}::text[])`);
    values.push(query.turno);
  }

  if (query.perfil_genero && query.perfil_genero.length > 0) {
    conditions.push(`c.perfil_genero::text = ANY($${idx++}::text[])`);
    values.push(query.perfil_genero);
  }

  if (query.categoria_ids && query.categoria_ids.length > 0) {
    conditions.push(
      `EXISTS (SELECT 1 FROM celula_categoria_vinculos ccv WHERE ccv.celula_id = c.id AND ccv.categoria_id = ANY($${idx++}::uuid[]))`
    );
    values.push(query.categoria_ids);
  }

  const whereSql = `WHERE ${conditions.join(' AND ')}`;
  const offset = (query.page - 1) * query.per_page;

  const [rowsRes, countRes] = await Promise.all([
    pool.query<CelulaRow>(
      `SELECT c.*, il.nome_juventude AS igreja_nome,
              (SELECT COUNT(*)::int FROM celula_membros cm WHERE cm.celula_id = c.id AND cm.ativo = TRUE) AS total_membros
       FROM celulas c
       INNER JOIN igrejas_locais il ON il.id = c.igreja_id
       ${whereSql}
       ORDER BY c.nome ASC
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...values, query.per_page, offset]
    ),
    pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM celulas c ${whereSql}`,
      values
    ),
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

export async function findCelulaById(id: string): Promise<CelulaRow | null> {
  const res = await pool.query<CelulaRow>(
    `SELECT c.*, il.nome_juventude AS igreja_nome,
            (SELECT COUNT(*)::int FROM celula_membros cm WHERE cm.celula_id = c.id AND cm.ativo = TRUE) AS total_membros
     FROM celulas c
     INNER JOIN igrejas_locais il ON il.id = c.igreja_id
     WHERE c.id = $1 AND c.deleted_at IS NULL
     LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function checkCycleInOrigemChain(
  celulaId: string,
  candidateOrigemId: string
): Promise<boolean> {
  if (celulaId === candidateOrigemId) return true;

  const res = await pool.query<{ found_cycle: boolean }>(
    `WITH RECURSIVE cadeia AS (
       SELECT id, celula_origem_id
       FROM celulas
       WHERE id = $1 AND deleted_at IS NULL
       UNION ALL
       SELECT c.id, c.celula_origem_id
       FROM celulas c
       INNER JOIN cadeia cad ON cad.celula_origem_id = c.id
       WHERE c.deleted_at IS NULL
     )
     SELECT EXISTS (SELECT 1 FROM cadeia WHERE id = $2) AS found_cycle`,
    [candidateOrigemId, celulaId]
  );
  return Boolean(res.rows[0]?.found_cycle);
}

export async function createCelula(
  client: PoolClient,
  igrejaId: string,
  input: CreateCelulaInput
): Promise<CelulaRow> {
  const res = await client.query<CelulaRow>(
    `INSERT INTO celulas (
       igreja_id, celula_origem_id, nome, capa_url, data_abertura,
       dia_semana, horario, turno, perfil_genero,
       endereco, numero, bairro, cidade, estado, pais,
       latitude, longitude, anotacoes
     ) VALUES (
       $1, $2, $3, $4, $5,
       $6::dia_semana_enum, $7, $8::turno_enum, $9::perfil_genero_celula_enum,
       $10, $11, $12, $13, $14, $15,
       $16, $17, $18
     )
     RETURNING *`,
    [
      igrejaId,
      input.celula_origem_id ?? null,
      input.nome,
      input.capa_url ?? null,
      input.data_abertura ?? null,
      input.dia_semana,
      input.horario ?? null,
      input.turno,
      input.perfil_genero,
      input.endereco ?? null,
      input.numero ?? null,
      input.bairro ?? null,
      input.cidade,
      input.estado,
      input.pais,
      input.latitude ?? null,
      input.longitude ?? null,
      input.anotacoes ?? null,
    ]
  );
  return res.rows[0]!;
}

export async function updateCelula(
  client: PoolClient,
  id: string,
  input: UpdateCelulaInput
): Promise<CelulaRow | null> {
  const fields: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  const cols: Array<[keyof UpdateCelulaInput, string, string?]> = [
    ['nome', 'nome'],
    ['celula_origem_id', 'celula_origem_id'],
    ['capa_url', 'capa_url'],
    ['data_abertura', 'data_abertura'],
    ['dia_semana', 'dia_semana', 'dia_semana_enum'],
    ['horario', 'horario'],
    ['turno', 'turno', 'turno_enum'],
    ['perfil_genero', 'perfil_genero', 'perfil_genero_celula_enum'],
    ['endereco', 'endereco'],
    ['numero', 'numero'],
    ['bairro', 'bairro'],
    ['cidade', 'cidade'],
    ['estado', 'estado'],
    ['pais', 'pais'],
    ['latitude', 'latitude'],
    ['longitude', 'longitude'],
    ['anotacoes', 'anotacoes'],
  ];

  for (const [key, col, cast] of cols) {
    if (input[key] !== undefined) {
      fields.push(`${col} = $${idx++}${cast ? `::${cast}` : ''}`);
      values.push(input[key]);
    }
  }

  if (fields.length === 0) return findCelulaById(id);

  fields.push(`updated_at = NOW()`);
  values.push(id);

  const res = await client.query<CelulaRow>(
    `UPDATE celulas SET ${fields.join(', ')} WHERE id = $${idx} AND deleted_at IS NULL RETURNING *`,
    values
  );
  return res.rows[0] ?? null;
}

export async function archiveCelula(client: PoolClient, id: string): Promise<CelulaRow | null> {
  const res = await client.query<CelulaRow>(
    `UPDATE celulas
     SET status = 'ARQUIVADO', ativo = FALSE, deleted_at = NOW(), updated_at = NOW()
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING *`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function syncCelulaCategorias(
  client: PoolClient,
  celulaId: string,
  categoriaIds: string[]
): Promise<void> {
  await client.query(`DELETE FROM celula_categoria_vinculos WHERE celula_id = $1`, [celulaId]);
  if (categoriaIds.length > 0) {
    await client.query(
      `INSERT INTO celula_categoria_vinculos (celula_id, categoria_id)
       SELECT $1, cid FROM UNNEST($2::uuid[]) AS cid
       ON CONFLICT DO NOTHING`,
      [celulaId, categoriaIds]
    );
  }
}

export async function listFilhasByOrigemId(celulaId: string) {
  const res = await pool.query(
    `SELECT id, nome, status FROM celulas WHERE celula_origem_id = $1 AND deleted_at IS NULL ORDER BY nome ASC`,
    [celulaId]
  );
  return res.rows;
}
