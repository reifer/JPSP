import { PoolClient } from 'pg';
import { pool } from '../../config/database';
import {
  AtribuirDesignacaoInput,
  AtribuirPapelInput,
  AuditLogsQuery,
  CreateIgrejaInput,
  UpdateIgrejaInput,
  UpdatePresbiterioBrandingInput,
} from './core.schemas';

export interface PresbiterioBrandingRow {
  id: string;
  nome: string;
  sigla: string;
  nome_ministerio: string;
  logo_url: string | null;
}

export interface IgrejaRow {
  id: string;
  presbiterio_id: string;
  nome_igreja: string;
  nome_juventude: string;
  slug: string;
  logo_url: string | null;
  cor_primaria: string;
  cidade: string | null;
  bairro: string | null;
  ativo: boolean;
  created_at: Date;
  updated_at: Date;
}

export async function findIgrejaBySlug(slug: string): Promise<IgrejaRow | null> {
  const res = await pool.query<IgrejaRow>(
    `SELECT id, presbiterio_id, nome_igreja, nome_juventude, slug, logo_url, cor_primaria, cidade, bairro, ativo, created_at, updated_at
     FROM igrejas_locais
     WHERE slug = $1 AND deleted_at IS NULL
     LIMIT 1`,
    [slug]
  );
  return res.rows[0] ?? null;
}

export async function findPublicIgrejaBySlug(slug: string): Promise<IgrejaRow | null> {
  const res = await pool.query<IgrejaRow>(
    `SELECT id, presbiterio_id, nome_igreja, nome_juventude, slug, logo_url, cor_primaria, cidade, bairro, ativo, created_at, updated_at
     FROM igrejas_locais
     WHERE slug = $1 AND ativo = TRUE AND deleted_at IS NULL
     LIMIT 1`,
    [slug]
  );
  return res.rows[0] ?? null;
}

export async function findIgrejaById(id: string): Promise<IgrejaRow | null> {
  const res = await pool.query<IgrejaRow>(
    `SELECT id, presbiterio_id, nome_igreja, nome_juventude, slug, logo_url, cor_primaria, cidade, bairro, ativo, created_at, updated_at
     FROM igrejas_locais
     WHERE id = $1 AND deleted_at IS NULL
     LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function listIgrejas(igrejaIds?: string[], ativo?: boolean): Promise<IgrejaRow[]> {
  const conditions: string[] = ['deleted_at IS NULL'];
  const params: unknown[] = [];

  if (igrejaIds && igrejaIds.length > 0) {
    params.push(igrejaIds);
    conditions.push(`id = ANY($${params.length}::uuid[])`);
  }

  if (ativo !== undefined) {
    params.push(ativo);
    conditions.push(`ativo = $${params.length}`);
  }

  const res = await pool.query<IgrejaRow>(
    `SELECT id, presbiterio_id, nome_igreja, nome_juventude, slug, logo_url, cor_primaria, cidade, bairro, ativo, created_at, updated_at
     FROM igrejas_locais
     WHERE ${conditions.join(' AND ')}
     ORDER BY nome_igreja ASC`,
    params
  );
  return res.rows;
}

export async function softDeleteIgreja(
  id: string,
  client?: PoolClient
): Promise<IgrejaRow | null> {
  const db = client ?? pool;
  const res = await db.query<IgrejaRow>(
    `UPDATE igrejas_locais
     SET ativo = FALSE, deleted_at = NOW(), updated_at = NOW()
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING id, presbiterio_id, nome_igreja, nome_juventude, slug, logo_url, cor_primaria, cidade, bairro, ativo, created_at, updated_at`,
    [id]
  );
  const deleted = res.rows[0] ?? null;
  if (!deleted) return null;

  const deactRolesRes = await db.query<{ usuario_id: string }>(
    `UPDATE usuario_papeis
     SET ativo = FALSE
     WHERE ativo = TRUE
       AND (
         igreja_id = $1
         OR celula_id IN (SELECT id FROM celulas WHERE igreja_id = $1)
       )
     RETURNING usuario_id`,
    [id]
  );

  await db.query(
    `UPDATE igreja_designacoes
     SET ativo = FALSE, revogado_em = NOW()
     WHERE igreja_id = $1 AND ativo = TRUE`,
    [id]
  );

  await db.query(
    `UPDATE celula_membros
     SET ativo = FALSE, data_saida = COALESCE(data_saida, CURRENT_DATE)
     WHERE igreja_id = $1 AND ativo = TRUE`,
    [id]
  );

  await db.query(
    `UPDATE push_subscriptions
     SET ativo = FALSE, updated_at = NOW()
     WHERE igreja_id = $1 AND ativo = TRUE`,
    [id]
  );

  const affectedUsersRes = await db.query<{ id: string }>(
    `SELECT u.id
     FROM usuarios u
     INNER JOIN pessoas p ON p.id = u.pessoa_id
     WHERE p.igreja_id = $1`,
    [id]
  );
  const affectedUserIds = Array.from(
    new Set([
      ...deactRolesRes.rows.map((r) => r.usuario_id),
      ...affectedUsersRes.rows.map((r) => r.id),
    ])
  );
  if (affectedUserIds.length > 0) {
    await db.query(
      `UPDATE usuarios
       SET versao_token = versao_token + 1,
           updated_at = NOW()
       WHERE id = ANY($1::uuid[])`,
      [affectedUserIds]
    );
  }

  return deleted;
}

export async function getDefaultPresbiterioId(): Promise<string | null> {
  const res = await pool.query<{ id: string }>(`SELECT id FROM presbiterios LIMIT 1`);
  return res.rows[0]?.id ?? null;
}

export async function getPresbiterioBranding(
  presbiterioId?: string | null
): Promise<PresbiterioBrandingRow | null> {
  const res = presbiterioId
    ? await pool.query<PresbiterioBrandingRow>(
        `SELECT id, nome, sigla, nome_ministerio, logo_url FROM presbiterios WHERE id = $1 LIMIT 1`,
        [presbiterioId]
      )
    : await pool.query<PresbiterioBrandingRow>(
        `SELECT id, nome, sigla, nome_ministerio, logo_url FROM presbiterios LIMIT 1`
      );
  return res.rows[0] ?? null;
}

export async function updatePresbiterioBranding(
  presbiterioId: string,
  input: UpdatePresbiterioBrandingInput,
  client?: PoolClient
): Promise<PresbiterioBrandingRow | null> {
  const db = client ?? pool;
  const fields: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  if (input.nome_ministerio !== undefined) {
    fields.push(`nome_ministerio = $${idx++}`);
    values.push(input.nome_ministerio);
  }
  if (input.logo_url !== undefined) {
    fields.push(`logo_url = $${idx++}`);
    values.push(input.logo_url);
  }

  if (fields.length === 0) {
    return getPresbiterioBranding(presbiterioId);
  }

  fields.push(`updated_at = NOW()`);
  values.push(presbiterioId);

  const res = await db.query<PresbiterioBrandingRow>(
    `UPDATE presbiterios
     SET ${fields.join(', ')}
     WHERE id = $${idx}
     RETURNING id, nome, sigla, nome_ministerio, logo_url`,
    values
  );
  return res.rows[0] ?? null;
}

export async function createIgreja(
  presbiterioId: string,
  input: CreateIgrejaInput,
  client?: PoolClient
): Promise<IgrejaRow> {
  const db = client ?? pool;
  const res = await db.query<IgrejaRow>(
    `INSERT INTO igrejas_locais (presbiterio_id, nome_igreja, nome_juventude, slug, logo_url, cor_primaria, cidade, bairro)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, presbiterio_id, nome_igreja, nome_juventude, slug, logo_url, cor_primaria, cidade, bairro, ativo, created_at, updated_at`,
    [
      presbiterioId,
      input.nome_igreja,
      input.nome_juventude,
      input.slug,
      input.logo_url ?? null,
      input.cor_primaria,
      input.cidade ?? null,
      input.bairro ?? null,
    ]
  );
  return res.rows[0]!;
}

export async function updateIgreja(
  id: string,
  input: UpdateIgrejaInput,
  client?: PoolClient
): Promise<IgrejaRow | null> {
  const db = client ?? pool;
  const fields: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  const map: Array<[keyof UpdateIgrejaInput, string]> = [
    ['nome_igreja', 'nome_igreja'],
    ['nome_juventude', 'nome_juventude'],
    ['slug', 'slug'],
    ['logo_url', 'logo_url'],
    ['cor_primaria', 'cor_primaria'],
    ['cidade', 'cidade'],
    ['bairro', 'bairro'],
    ['ativo', 'ativo'],
  ];

  for (const [key, col] of map) {
    if (input[key] !== undefined) {
      fields.push(`${col} = $${idx++}`);
      values.push(input[key]);
    }
  }

  if (fields.length === 0) {
    return findIgrejaById(id);
  }

  fields.push(`updated_at = NOW()`);
  values.push(id);

  const res = await db.query<IgrejaRow>(
    `UPDATE igrejas_locais
     SET ${fields.join(', ')}
     WHERE id = $${idx} AND deleted_at IS NULL
     RETURNING id, presbiterio_id, nome_igreja, nome_juventude, slug, logo_url, cor_primaria, cidade, bairro, ativo, created_at, updated_at`,
    values
  );
  return res.rows[0] ?? null;
}

export async function listPapeisByIgreja(igrejaId: string) {
  const res = await pool.query(
    `SELECT
       up.id AS usuario_papel_id,
       up.usuario_id,
       u.email_login,
       p.nome_completo,
       pa.codigo AS papel_codigo,
       pa.nome AS papel_nome,
       up.igreja_id,
       up.celula_id,
       c.nome AS celula_nome,
       up.ativo,
       up.atribuido_em
     FROM usuario_papeis up
     INNER JOIN usuarios u ON u.id = up.usuario_id
     INNER JOIN pessoas p ON p.id = u.pessoa_id
     INNER JOIN papeis pa ON pa.id = up.papel_id
     LEFT JOIN celulas c ON c.id = up.celula_id
     WHERE up.igreja_id = $1 AND up.ativo = TRUE
     ORDER BY p.nome_completo ASC`,
    [igrejaId]
  );
  return res.rows;
}

export async function findUsuarioTargetForPapel(usuarioId: string) {
  const res = await pool.query<{
    id: string;
    ativo: boolean;
    pessoa_id: string;
    igreja_id: string | null;
    deleted_at: Date | null;
  }>(
    `SELECT u.id, u.ativo, p.id AS pessoa_id, p.igreja_id, p.deleted_at
     FROM usuarios u
     INNER JOIN pessoas p ON p.id = u.pessoa_id
     WHERE u.id = $1
     LIMIT 1`,
    [usuarioId]
  );
  return res.rows[0] ?? null;
}

export async function findCelulaTargetForPapel(celulaId: string) {
  const res = await pool.query<{ id: string; igreja_id: string }>(
    `SELECT id, igreja_id FROM celulas WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [celulaId]
  );
  return res.rows[0] ?? null;
}

export async function findActiveUsuarioPapel(params: {
  usuarioId: string;
  papelCodigo: string;
  igrejaId: string;
  celulaId: string | null;
}) {
  const res = await pool.query<{ id: string }>(
    `SELECT up.id
     FROM usuario_papeis up
     INNER JOIN papeis p ON p.id = up.papel_id
     WHERE up.usuario_id = $1
       AND p.codigo = $2
       AND up.igreja_id = $3
       AND up.celula_id IS NOT DISTINCT FROM $4
       AND up.ativo = TRUE
     LIMIT 1`,
    [params.usuarioId, params.papelCodigo, params.igrejaId, params.celulaId]
  );
  return res.rows[0] ?? null;
}

export async function atribuirPapel(
  igrejaId: string,
  atribuidoPorUsuarioId: string,
  input: AtribuirPapelInput,
  client?: PoolClient
) {
  const db = client ?? pool;
  const papelRes = await db.query<{ id: string }>(
    `SELECT id FROM papeis WHERE codigo = $1 LIMIT 1`,
    [input.papel_codigo]
  );
  const papelId = papelRes.rows[0]?.id;
  if (!papelId) {
    return null;
  }

  const res = await db.query(
    `INSERT INTO usuario_papeis (usuario_id, papel_id, presbiterio_id, igreja_id, celula_id, ativo, atribuido_por_usuario_id)
     VALUES ($1, $2, NULL, $3, $4, TRUE, $5)
     ON CONFLICT DO NOTHING
     RETURNING id, usuario_id, papel_id, igreja_id, celula_id, ativo, atribuido_em`,
    [
      input.usuario_id,
      papelId,
      igrejaId,
      input.papel_codigo === 'LIDER_CELULA' ? input.celula_id ?? null : null,
      atribuidoPorUsuarioId,
    ]
  );
  return res.rows[0] ?? null;
}

export async function revogarPapel(
  igrejaId: string,
  usuarioPapelId: string,
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query<{
    id: string;
    usuario_id: string;
    papel_id: string;
    papel_codigo: string;
    igreja_id: string | null;
    celula_id: string | null;
    ativo: boolean;
  }>(
    `UPDATE usuario_papeis up
     SET ativo = FALSE
     FROM papeis p
     WHERE up.id = $1
       AND up.igreja_id = $2
       AND up.ativo = TRUE
       AND p.id = up.papel_id
     RETURNING up.id, up.usuario_id, up.papel_id, p.codigo AS papel_codigo, up.igreja_id, up.celula_id, up.ativo`,
    [usuarioPapelId, igrejaId]
  );
  return res.rows[0] ?? null;
}

export async function listAuditLogs(
  query: AuditLogsQuery,
  forcedIgrejaId: string | null
) {
  const conditions: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  const targetIgrejaId = forcedIgrejaId ?? query.igreja_id;
  if (targetIgrejaId) {
    conditions.push(`al.igreja_id = $${idx++}`);
    values.push(targetIgrejaId);
  }
  if (query.entidade) {
    conditions.push(`al.entidade = $${idx++}`);
    values.push(query.entidade);
  }
  if (query.acao) {
    conditions.push(`al.acao = $${idx++}`);
    values.push(query.acao);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  values.push(query.limit, query.offset);

  const res = await pool.query(
    `SELECT
       al.id, al.usuario_id, u.email_login, al.presbiterio_id, al.igreja_id,
       al.entidade, al.entidade_id, al.acao, al.dados_anteriores, al.dados_novos,
       al.ip_address, al.created_at
     FROM audit_logs al
     LEFT JOIN usuarios u ON u.id = al.usuario_id
     ${whereClause}
     ORDER BY al.created_at DESC
     LIMIT $${idx++} OFFSET $${idx}`,
    values
  );

  return res.rows;
}

export async function listDesignacoesByIgreja(igrejaId: string) {
  const res = await pool.query(
    `SELECT
       d.id,
       d.igreja_id,
       d.pessoa_id,
       d.tipo_designacao,
       d.ativo,
       d.atribuido_em,
       p.nome_completo,
       p.email,
       p.foto_url
     FROM igreja_designacoes d
     INNER JOIN pessoas p ON p.id = d.pessoa_id
     WHERE d.igreja_id = $1 AND d.ativo = TRUE AND p.deleted_at IS NULL
     ORDER BY d.tipo_designacao ASC, p.nome_completo ASC`,
    [igrejaId]
  );
  return res.rows;
}

export async function findPessoaAtivaNaIgreja(pessoaId: string, igrejaId: string) {
  const res = await pool.query<{ id: string; nome_completo: string }>(
    `SELECT id, nome_completo
     FROM pessoas
     WHERE id = $1 AND igreja_id = $2 AND status = 'ATIVO' AND deleted_at IS NULL
     LIMIT 1`,
    [pessoaId, igrejaId]
  );
  return res.rows[0] ?? null;
}

export async function atribuirDesignacao(
  igrejaId: string,
  atribuidoPorUsuarioId: string,
  input: AtribuirDesignacaoInput,
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `INSERT INTO igreja_designacoes (igreja_id, pessoa_id, tipo_designacao, ativo, atribuido_por_usuario_id)
     VALUES ($1, $2, $3, TRUE, $4)
     ON CONFLICT (igreja_id, pessoa_id, tipo_designacao) WHERE ativo = TRUE
     DO UPDATE SET atribuido_por_usuario_id = EXCLUDED.atribuido_por_usuario_id
     RETURNING id, igreja_id, pessoa_id, tipo_designacao, ativo, atribuido_em`,
    [igrejaId, input.pessoa_id, input.tipo_designacao, atribuidoPorUsuarioId]
  );
  return res.rows[0] ?? null;
}

export async function revogarDesignacao(
  igrejaId: string,
  designacaoId: string,
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE igreja_designacoes
     SET ativo = FALSE, revogado_em = NOW()
     WHERE id = $1 AND igreja_id = $2 AND ativo = TRUE
     RETURNING id, igreja_id, pessoa_id, tipo_designacao, ativo, revogado_em`,
    [designacaoId, igrejaId]
  );
  return res.rows[0] ?? null;
}
