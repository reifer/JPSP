import { PoolClient } from 'pg';
import { pool } from '../../config/database';
import { ContextoDisponivel, DesignacaoTipo, PapelCodigo } from '../../shared/types/auth.types';

export interface UsuarioAuthRow {
  usuario_id: string;
  pessoa_id: string;
  email_login: string;
  senha_hash: string;
  ativo: boolean;
  precisa_trocar_senha: boolean;
  primeiro_acesso_concluido: boolean;
  primeiro_acesso_concluido_em: string | null;
  senha_redefinida_em: string | null;
  biometria_habilitada: boolean;
  credencial_biometria_id: string | null;
  biometria_sign_count: number;
  versao_token: number;
  nome_completo: string;
  foto_url: string | null;
}

export async function findUsuarioByEmail(email: string): Promise<UsuarioAuthRow | null> {
  const result = await pool.query<UsuarioAuthRow>(
    `SELECT
       u.id AS usuario_id,
       u.pessoa_id,
       u.email_login,
       u.senha_hash,
       u.ativo,
       u.precisa_trocar_senha,
       u.primeiro_acesso_concluido,
       u.primeiro_acesso_concluido_em::text,
       u.senha_redefinida_em::text,
       u.biometria_habilitada,
       u.credencial_biometria_id,
       u.biometria_sign_count::int AS biometria_sign_count,
       u.versao_token,
       p.nome_completo,
       p.foto_url
     FROM usuarios u
     INNER JOIN pessoas p ON p.id = u.pessoa_id
     WHERE LOWER(TRIM(u.email_login)) = LOWER(TRIM($1)) AND p.deleted_at IS NULL
     LIMIT 1`,
    [email]
  );
  return result.rows[0] ?? null;
}

export async function findUsuarioByCredencialBiometriaId(
  credencialId: string
): Promise<UsuarioAuthRow | null> {
  const result = await pool.query<UsuarioAuthRow>(
    `SELECT
       u.id AS usuario_id,
       u.pessoa_id,
       u.email_login,
       u.senha_hash,
       u.ativo,
       u.precisa_trocar_senha,
       u.primeiro_acesso_concluido,
       u.primeiro_acesso_concluido_em::text,
       u.senha_redefinida_em::text,
       u.biometria_habilitada,
       u.credencial_biometria_id,
       u.biometria_sign_count::int AS biometria_sign_count,
       u.versao_token,
       p.nome_completo,
       p.foto_url
     FROM usuarios u
     INNER JOIN pessoas p ON p.id = u.pessoa_id
     WHERE (u.credencial_biometria_id = $1 OR u.credencial_biometria_id LIKE $1 || '.%')
       AND p.deleted_at IS NULL
     LIMIT 1`,
    [credencialId]
  );
  return result.rows[0] ?? null;
}

export async function findUsuarioById(usuarioId: string): Promise<UsuarioAuthRow | null> {
  const result = await pool.query<UsuarioAuthRow>(
    `SELECT
       u.id AS usuario_id,
       u.pessoa_id,
       u.email_login,
       u.senha_hash,
       u.ativo,
       u.precisa_trocar_senha,
       u.primeiro_acesso_concluido,
       u.primeiro_acesso_concluido_em::text,
       u.senha_redefinida_em::text,
       u.biometria_habilitada,
       u.credencial_biometria_id,
       u.biometria_sign_count::int AS biometria_sign_count,
       u.versao_token,
       p.nome_completo,
       p.foto_url
     FROM usuarios u
     INNER JOIN pessoas p ON p.id = u.pessoa_id
     WHERE u.id = $1 AND p.deleted_at IS NULL
     LIMIT 1`,
    [usuarioId]
  );
  return result.rows[0] ?? null;
}

export async function updateUltimoAcesso(usuarioId: string): Promise<void> {
  await pool.query(`UPDATE usuarios SET ultimo_acesso = NOW() WHERE id = $1`, [usuarioId]);
}

export async function updatePasswordWithResetFlag(
  client: PoolClient,
  usuarioId: string,
  senhaHash: string
): Promise<void> {
  await client.query(
    `UPDATE usuarios
     SET senha_hash = $2,
         precisa_trocar_senha = TRUE,
         senha_redefinida_em = NOW(),
         biometria_habilitada = FALSE,
         credencial_biometria_id = NULL,
         biometria_sign_count = 0,
         versao_token = versao_token + 1,
         updated_at = NOW()
     WHERE id = $1`,
    [usuarioId, senhaHash]
  );
}

export async function updatePasswordForFirstAccess(
  client: PoolClient,
  usuarioId: string,
  senhaHash: string
): Promise<void> {
  await client.query(
    `UPDATE usuarios
     SET senha_hash = $2,
         precisa_trocar_senha = TRUE,
         primeiro_acesso_concluido = FALSE,
         primeiro_acesso_solicitado_em = NOW(),
         senha_redefinida_em = NOW(),
         biometria_habilitada = FALSE,
         credencial_biometria_id = NULL,
         biometria_sign_count = 0,
         versao_token = versao_token + 1,
         updated_at = NOW()
     WHERE id = $1`,
    [usuarioId, senhaHash]
  );
}

export async function hasPendingFirstAccess(): Promise<boolean> {
  const result = await pool.query<{ has_pending: boolean }>(
    `SELECT EXISTS (
       SELECT 1
       FROM usuarios u
       INNER JOIN pessoas p ON p.id = u.pessoa_id
       WHERE u.ativo = TRUE
         AND u.primeiro_acesso_concluido = FALSE
         AND p.deleted_at IS NULL
     ) AS has_pending`
  );
  return Boolean(result.rows[0]?.has_pending);
}

export async function markFirstAccessRequested(
  client: PoolClient,
  usuarioId: string
): Promise<void> {
  await client.query(
    `UPDATE usuarios
     SET primeiro_acesso_solicitado_em = NOW(),
         updated_at = NOW()
     WHERE id = $1`,
    [usuarioId]
  );
}

export async function createUsuarioAccessToken(
  client: PoolClient,
  params: {
    usuarioId: string;
    tipo: 'RESET_SENHA' | 'PRIMEIRO_ACESSO';
    tokenHash: string;
    expiresInMinutes: number;
    ipAddress: string | null;
  }
): Promise<{ id: string; expira_em: string }> {
  await client.query(
    `UPDATE usuario_tokens_acesso
     SET consumido_em = NOW()
     WHERE usuario_id = $1 AND tipo = $2 AND consumido_em IS NULL`,
    [params.usuarioId, params.tipo]
  );

  const res = await client.query<{ id: string; expira_em: string }>(
    `INSERT INTO usuario_tokens_acesso (
       usuario_id, tipo, token_hash, expira_em, ip_solicitacao
     ) VALUES (
       $1, $2, $3, NOW() + ($4::int * INTERVAL '1 minute'), $5
     )
     RETURNING id, expira_em::text`,
    [
      params.usuarioId,
      params.tipo,
      params.tokenHash,
      params.expiresInMinutes,
      params.ipAddress,
    ]
  );
  return res.rows[0]!;
}

export async function deleteUsuarioAccessTokenById(tokenId: string): Promise<void> {
  await pool.query(`DELETE FROM usuario_tokens_acesso WHERE id = $1`, [tokenId]);
}

export async function consumeUsuarioAccessToken(
  client: PoolClient,
  tokenHash: string
): Promise<{ id: string; usuario_id: string; tipo: 'RESET_SENHA' | 'PRIMEIRO_ACESSO' } | null> {
  const res = await client.query<{
    id: string;
    usuario_id: string;
    tipo: 'RESET_SENHA' | 'PRIMEIRO_ACESSO';
  }>(
    `UPDATE usuario_tokens_acesso
     SET consumido_em = NOW()
     WHERE token_hash = $1
       AND consumido_em IS NULL
       AND expira_em > NOW()
     RETURNING id, usuario_id, tipo`,
    [tokenHash]
  );
  return res.rows[0] ?? null;
}

export async function invalidateRemainingTokensForUsuario(
  client: PoolClient,
  usuarioId: string
): Promise<void> {
  await client.query(
    `UPDATE usuario_tokens_acesso
     SET consumido_em = NOW()
     WHERE usuario_id = $1 AND consumido_em IS NULL`,
    [usuarioId]
  );
}

export async function applyConfirmedPasswordToken(
  client: PoolClient,
  usuarioId: string,
  senhaHash: string
): Promise<void> {
  await client.query(
    `UPDATE usuarios
     SET senha_hash = $2,
         precisa_trocar_senha = FALSE,
         primeiro_acesso_concluido = TRUE,
         primeiro_acesso_concluido_em = COALESCE(primeiro_acesso_concluido_em, NOW()),
         senha_redefinida_em = NOW(),
         biometria_habilitada = FALSE,
         credencial_biometria_id = NULL,
         biometria_sign_count = 0,
         versao_token = versao_token + 1,
         updated_at = NOW()
     WHERE id = $1`,
    [usuarioId, senhaHash]
  );
}

export async function updatePasswordAndClearResetFlag(
  client: PoolClient,
  usuarioId: string,
  senhaHash: string
): Promise<void> {
  await client.query(
    `UPDATE usuarios
     SET senha_hash = $2,
         precisa_trocar_senha = FALSE,
         primeiro_acesso_concluido = TRUE,
         primeiro_acesso_concluido_em = COALESCE(primeiro_acesso_concluido_em, NOW()),
         biometria_habilitada = FALSE,
         credencial_biometria_id = NULL,
         biometria_sign_count = 0,
         versao_token = CASE WHEN precisa_trocar_senha THEN versao_token ELSE versao_token + 1 END,
         updated_at = NOW()
     WHERE id = $1`,
    [usuarioId, senhaHash]
  );
}

export async function getContextosDisponiveis(usuarioId: string): Promise<ContextoDisponivel[]> {
  const result = await pool.query<{
    papel_codigo: PapelCodigo;
    papel_nome: string;
    presbiterio_id: string | null;
    igreja_id: string | null;
    igreja_slug: string | null;
    nome_igreja: string | null;
    nome_juventude: string | null;
    logo_url: string | null;
    cor_primaria: string | null;
    celula_id: string | null;
    celula_nome: string | null;
  }>(
    `SELECT
       pa.codigo AS papel_codigo,
       pa.nome AS papel_nome,
       up.presbiterio_id,
       up.igreja_id,
       il.slug AS igreja_slug,
       il.nome_igreja,
       il.nome_juventude,
       il.logo_url,
       il.cor_primaria,
       up.celula_id,
       c.nome AS celula_nome
     FROM usuario_papeis up
     INNER JOIN papeis pa ON pa.id = up.papel_id
     LEFT JOIN igrejas_locais il ON il.id = up.igreja_id
     LEFT JOIN celulas c ON c.id = up.celula_id
     WHERE up.usuario_id = $1
       AND up.ativo = TRUE
       AND (up.igreja_id IS NULL OR (il.id IS NOT NULL AND il.deleted_at IS NULL AND il.ativo = TRUE))
       AND (up.celula_id IS NULL OR (c.id IS NOT NULL AND c.deleted_at IS NULL))
     ORDER BY pa.nivel_escopo, il.nome_juventude NULLS FIRST`,
    [usuarioId]
  );

  return result.rows.map((row) => ({
    modo: row.presbiterio_id ? 'PRESBITERIO' : 'LOCAL',
    papel_codigo: row.papel_codigo,
    papel_nome: row.papel_nome,
    presbiterio_id: row.presbiterio_id,
    igreja_id: row.igreja_id,
    igreja_slug: row.igreja_slug,
    nome_igreja: row.nome_igreja,
    nome_juventude: row.nome_juventude,
    logo_url: row.logo_url,
    cor_primaria: row.cor_primaria,
    celula_id: row.celula_id,
    celula_nome: row.celula_nome,
  }));
}

export async function findIgrejaBrandingById(igrejaId: string): Promise<{
  id: string;
  presbiterio_id: string;
  slug: string;
  nome_igreja: string;
  nome_juventude: string;
  logo_url: string | null;
  cor_primaria: string;
} | null> {
  const result = await pool.query<{
    id: string;
    presbiterio_id: string;
    slug: string;
    nome_igreja: string;
    nome_juventude: string;
    logo_url: string | null;
    cor_primaria: string;
  }>(
    `SELECT id, presbiterio_id, slug, nome_igreja, nome_juventude, logo_url, cor_primaria
     FROM igrejas_locais
     WHERE id = $1 AND deleted_at IS NULL AND ativo = TRUE
     LIMIT 1`,
    [igrejaId]
  );
  return result.rows[0] ?? null;
}

export async function getPresbiterioBrandingDefault(presbiterioId?: string | null): Promise<{
  id: string;
  nome: string;
  sigla: string;
  nome_ministerio: string;
  logo_url: string | null;
} | null> {
  const result = presbiterioId
    ? await pool.query<{
        id: string;
        nome: string;
        sigla: string;
        nome_ministerio: string;
        logo_url: string | null;
      }>(
        `SELECT id, nome, sigla, nome_ministerio, logo_url
         FROM presbiterios
         WHERE id = $1
         LIMIT 1`,
        [presbiterioId]
      )
    : await pool.query<{
        id: string;
        nome: string;
        sigla: string;
        nome_ministerio: string;
        logo_url: string | null;
      }>(
        `SELECT id, nome, sigla, nome_ministerio, logo_url
         FROM presbiterios
         LIMIT 1`
      );
  return result.rows[0] ?? null;
}

export async function getCelulasLideradas(usuarioId: string): Promise<
  Array<{ id: string; nome: string; igreja_id: string }>
> {
  const result = await pool.query<{ id: string; nome: string; igreja_id: string }>(
    `SELECT DISTINCT c.id, c.nome, c.igreja_id
     FROM celulas c
     WHERE c.deleted_at IS NULL
       AND (
         EXISTS (
           SELECT 1
           FROM usuario_papeis up
           INNER JOIN papeis pa ON pa.id = up.papel_id
           WHERE up.usuario_id = $1
             AND up.ativo = TRUE
             AND pa.codigo = 'LIDER_CELULA'
             AND up.celula_id = c.id
         )
         OR EXISTS (
           SELECT 1
           FROM usuarios u
           INNER JOIN celula_membros cm ON cm.pessoa_id = u.pessoa_id
           WHERE u.id = $1
             AND cm.celula_id = c.id
             AND cm.ativo = TRUE
             AND cm.funcao IN ('LIDER', 'CO_LIDER')
         )
       )
     ORDER BY c.nome ASC`,
    [usuarioId]
  );
  return result.rows;
}

export async function getDesignacoesAtivasByPessoa(
  pessoaId: string,
  igrejaId?: string | null
): Promise<Array<{ igreja_id: string; tipo_designacao: DesignacaoTipo }>> {
  const result = igrejaId
    ? await pool.query<{ igreja_id: string; tipo_designacao: DesignacaoTipo }>(
        `SELECT igreja_id, tipo_designacao
         FROM igreja_designacoes
         WHERE pessoa_id = $1 AND igreja_id = $2 AND ativo = TRUE`,
        [pessoaId, igrejaId]
      )
    : await pool.query<{ igreja_id: string; tipo_designacao: DesignacaoTipo }>(
        `SELECT igreja_id, tipo_designacao
         FROM igreja_designacoes
         WHERE pessoa_id = $1 AND ativo = TRUE`,
        [pessoaId]
      );
  return result.rows;
}
