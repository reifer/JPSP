import { PoolClient } from 'pg';
import { pool } from '../../../config/database';
import { CreateCelulaInput, ListCelulasQuery, UpdateCelulaInput } from '../schemas/celula.schemas';

export interface CelulaRow {
  id: string;
  codigo: number;
  igreja_id: string;
  igreja_nome?: string;
  celula_origem_id: string | null;
  celula_origem_nome?: string | null;
  nome: string;
  descricao: string | null;
  capa_url: string | null;
  avatar_url: string | null;
  categorias?: Array<{ id: string; codigo?: number; nome: string; is_sistema?: boolean }>;
  lideres?: Array<{ pessoa_id: string; nome_completo: string; foto_url: string | null }>;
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
    conditions.push(
      `(c.nome ILIKE $${idx} OR COALESCE(c.bairro, '') ILIKE $${idx} OR COALESCE(c.descricao, '') ILIKE $${idx})`
    );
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

  if (query.horario) {
    conditions.push(`to_char(c.horario, 'HH24:MI') = $${idx++}`);
    values.push(query.horario);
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
              (SELECT COUNT(*)::int
               FROM celula_membros cm
               INNER JOIN pessoas p ON p.id = cm.pessoa_id
               WHERE cm.celula_id = c.id AND cm.ativo = TRUE AND p.deleted_at IS NULL) AS total_membros,
              COALESCE(
                (SELECT json_agg(json_build_object('id', cc.id, 'codigo', cc.codigo, 'nome', cc.nome) ORDER BY cc.nome)
                 FROM celula_categoria_vinculos ccv
                 INNER JOIN celula_categorias cc ON cc.id = ccv.categoria_id
                 WHERE ccv.celula_id = c.id AND cc.deleted_at IS NULL),
                '[]'::json
              ) AS categorias,
              COALESCE(
                (SELECT json_agg(json_build_object('pessoa_id', p.id, 'nome_completo', p.nome_completo, 'foto_url', p.foto_url) ORDER BY p.nome_completo)
                 FROM celula_membros cm
                 INNER JOIN pessoas p ON p.id = cm.pessoa_id
                 WHERE cm.celula_id = c.id AND cm.ativo = TRUE AND cm.funcao IN ('LIDER', 'CO_LIDER') AND p.deleted_at IS NULL),
                '[]'::json
              ) AS lideres
       FROM celulas c
       INNER JOIN igrejas_locais il ON il.id = c.igreja_id AND il.deleted_at IS NULL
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

export async function findCelulaById(id: string, client?: PoolClient): Promise<CelulaRow | null> {
  const db = client ?? pool;
  const res = await db.query<CelulaRow>(
    `SELECT c.*, il.nome_juventude AS igreja_nome, orig.nome AS celula_origem_nome,
            (SELECT COUNT(*)::int
             FROM celula_membros cm
             INNER JOIN pessoas p ON p.id = cm.pessoa_id
             WHERE cm.celula_id = c.id AND cm.ativo = TRUE AND p.deleted_at IS NULL) AS total_membros
     FROM celulas c
     INNER JOIN igrejas_locais il ON il.id = c.igreja_id AND il.deleted_at IS NULL
     LEFT JOIN celulas orig ON orig.id = c.celula_origem_id AND orig.deleted_at IS NULL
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
       igreja_id, celula_origem_id, nome, descricao, capa_url, avatar_url, data_abertura,
       dia_semana, horario, turno, perfil_genero,
       endereco, numero, bairro, cidade, estado, pais,
       latitude, longitude, anotacoes
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7,
       $8::dia_semana_enum, $9, $10::turno_enum, $11::perfil_genero_celula_enum,
       $12, $13, $14, $15, $16, $17,
       $18, $19, $20
     )
     RETURNING *`,
    [
      igrejaId,
      input.celula_origem_id ?? null,
      input.nome,
      input.descricao ?? null,
      input.capa_url ?? null,
      input.avatar_url ?? null,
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
    ['descricao', 'descricao'],
    ['celula_origem_id', 'celula_origem_id'],
    ['capa_url', 'capa_url'],
    ['avatar_url', 'avatar_url'],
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

  if (fields.length === 0) return findCelulaById(id, client);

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
  const archived = res.rows[0] ?? null;
  if (!archived) return null;

  const affectedMembersRes = await client.query<{ pessoa_id: string }>(
    `UPDATE celula_membros
     SET ativo = FALSE, data_saida = COALESCE(data_saida, CURRENT_DATE)
     WHERE celula_id = $1 AND ativo = TRUE
     RETURNING pessoa_id`,
    [id]
  );
  const affectedPessoaIds = Array.from(new Set(affectedMembersRes.rows.map((r) => r.pessoa_id)));
  if (affectedPessoaIds.length > 0) {
    await client.query(
      `UPDATE pessoas p
       SET sem_celula = TRUE, updated_at = NOW()
       WHERE p.id = ANY($1::uuid[])
         AND p.igreja_id = $2
         AND p.deleted_at IS NULL
         AND NOT EXISTS (
           SELECT 1
           FROM celula_membros cm
           INNER JOIN celulas c ON c.id = cm.celula_id
           WHERE cm.pessoa_id = p.id
             AND cm.ativo = TRUE
             AND c.deleted_at IS NULL
         )`,
      [affectedPessoaIds, archived.igreja_id]
    );
  }

  const deactRolesRes = await client.query<{ usuario_id: string }>(
    `UPDATE usuario_papeis
     SET ativo = FALSE
     WHERE celula_id = $1 AND ativo = TRUE
     RETURNING usuario_id`,
    [id]
  );
  const affectedUserIds = Array.from(new Set(deactRolesRes.rows.map((r) => r.usuario_id)));
  for (const usuarioId of affectedUserIds) {
    const remainingRes = await client.query<{ id: string }>(
      `SELECT id FROM usuario_papeis WHERE usuario_id = $1 AND ativo = TRUE LIMIT 1`,
      [usuarioId]
    );
    if (!remainingRes.rows[0]) {
      await client.query(
        `INSERT INTO usuario_papeis (usuario_id, papel_id, presbiterio_id, igreja_id, celula_id, ativo)
         SELECT $1, p.id, NULL, $2, NULL, TRUE
         FROM papeis p
         WHERE p.codigo = 'MEMBRO'
         ON CONFLICT DO NOTHING`,
        [usuarioId, archived.igreja_id]
      );
    }
  }
  if (affectedUserIds.length > 0) {
    await client.query(
      `UPDATE usuarios
       SET versao_token = versao_token + 1,
           updated_at = NOW()
       WHERE id = ANY($1::uuid[])`,
      [affectedUserIds]
    );
  }

  return archived;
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

export async function listCategoriasByCelula(celulaId: string) {
  const res = await pool.query<{
    id: string;
    codigo: number;
    nome: string;
    is_sistema: boolean;
  }>(
    `SELECT cc.id, cc.codigo, cc.nome, cc.is_sistema
     FROM celula_categoria_vinculos ccv
     INNER JOIN celula_categorias cc ON cc.id = ccv.categoria_id
     WHERE ccv.celula_id = $1 AND cc.deleted_at IS NULL
     ORDER BY cc.nome ASC`,
    [celulaId]
  );
  return res.rows;
}
