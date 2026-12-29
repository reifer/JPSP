import { pool } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';

export type TipoNotificacao =
  | 'NOVO_ESTUDO'
  | 'ANIVERSARIANTE_DIA'
  | 'RELATORIO_CELULA'
  | 'NOVO_EVENTO_GLOBAL'
  | 'SISTEMA'
  | 'RELATORIO_PENDENTE'
  | 'LEMBRETE_EVENTO'
  | 'ALERTA_EVASAO'
  | 'GRUPO_SEM_REUNIAO';

export interface PushSubscriptionRow {
  id: string;
  usuario_id: string;
  igreja_id: string | null;
  endpoint: string;
  p256dh: string;
  auth: string;
  ativo: boolean;
}

export interface NotificacaoRow {
  id: string;
  presbiterio_id: string | null;
  igreja_id: string | null;
  destinatario_usuario_id: string;
  ator_usuario_id: string | null;
  tipo: TipoNotificacao;
  titulo: string;
  mensagem: string;
  url_destino: string | null;
  entidade_origem: string | null;
  entidade_origem_id: string | null;
  metadados: Record<string, unknown>;
  lida: boolean;
  lida_em: Date | null;
  push_enviado: boolean;
  push_enviado_em: Date | null;
  created_at: Date;
}

export async function findLideresByCelulaIds(celulaIds: string[]): Promise<string[]> {
  if (celulaIds.length === 0) return [];
  const res = await pool.query<{ usuario_id: string }>(
    `SELECT DISTINCT u.id AS usuario_id
     FROM usuarios u
     LEFT JOIN pessoas pe ON pe.id = u.pessoa_id
     WHERE u.ativo = TRUE
       AND (u.pessoa_id IS NULL OR (pe.deleted_at IS NULL AND pe.status = 'ATIVO'))
       AND (
         EXISTS (
           SELECT 1
           FROM celula_membros cm
           INNER JOIN celulas c ON c.id = cm.celula_id
           INNER JOIN igrejas_locais il ON il.id = c.igreja_id
           WHERE cm.pessoa_id = u.pessoa_id
             AND cm.celula_id = ANY($1::uuid[])
             AND cm.ativo = TRUE
             AND cm.funcao IN ('LIDER', 'CO_LIDER')
             AND c.deleted_at IS NULL
             AND c.status != 'ARQUIVADO'
             AND il.deleted_at IS NULL
             AND il.ativo = TRUE
         )
         OR EXISTS (
           SELECT 1
           FROM usuario_papeis up
           INNER JOIN papeis pa ON pa.id = up.papel_id
           INNER JOIN celulas c ON c.id = up.celula_id
           INNER JOIN igrejas_locais il ON il.id = c.igreja_id
           WHERE up.usuario_id = u.id
             AND up.ativo = TRUE
             AND pa.codigo = 'LIDER_CELULA'
             AND up.celula_id = ANY($1::uuid[])
             AND c.deleted_at IS NULL
             AND c.status != 'ARQUIVADO'
             AND il.deleted_at IS NULL
             AND il.ativo = TRUE
         )
       )`,
    [celulaIds]
  );
  return res.rows.map((r) => r.usuario_id);
}

export async function upsertPushSubscription(params: {
  usuarioId: string;
  igrejaId: string | null;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent: string | null;
  dispositivoNome: string | null;
}): Promise<PushSubscriptionRow> {
  const res = await pool.query<PushSubscriptionRow>(
    `INSERT INTO push_subscriptions (
       usuario_id, igreja_id, endpoint, p256dh, auth, user_agent, dispositivo_nome,
       ativo, falhas_consecutivas, ultimo_erro
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, 0, NULL)
     ON CONFLICT (endpoint) DO UPDATE SET
       usuario_id = EXCLUDED.usuario_id,
       igreja_id = EXCLUDED.igreja_id,
       p256dh = EXCLUDED.p256dh,
       auth = EXCLUDED.auth,
       user_agent = EXCLUDED.user_agent,
       dispositivo_nome = EXCLUDED.dispositivo_nome,
       ativo = TRUE,
       falhas_consecutivas = 0,
       ultimo_erro = NULL,
       updated_at = NOW()
     WHERE push_subscriptions.usuario_id = EXCLUDED.usuario_id
        OR push_subscriptions.ativo = FALSE
        OR (push_subscriptions.p256dh = EXCLUDED.p256dh AND push_subscriptions.auth = EXCLUDED.auth)
     RETURNING id, usuario_id, igreja_id, endpoint, p256dh, auth, ativo`,
    [
      params.usuarioId,
      params.igrejaId,
      params.endpoint,
      params.p256dh,
      params.auth,
      params.userAgent,
      params.dispositivoNome,
    ]
  );
  const row = res.rows[0];
  if (!row) {
    throw new AppError(
      409,
      'Endpoint de push já vinculado a outra sessão ativa.',
      'PUSH_ENDPOINT_CONFLICT'
    );
  }
  return row;
}

export async function deactivatePushSubscriptionByEndpoint(
  usuarioId: string,
  endpoint: string
): Promise<boolean> {
  const res = await pool.query(
    `UPDATE push_subscriptions
     SET ativo = FALSE, updated_at = NOW()
     WHERE usuario_id = $1 AND endpoint = $2 AND ativo = TRUE`,
    [usuarioId, endpoint]
  );
  return (res.rowCount ?? 0) > 0;
}

export async function listActiveSubscriptionsByUsuarioIds(
  usuarioIds: string[]
): Promise<PushSubscriptionRow[]> {
  if (usuarioIds.length === 0) return [];
  const res = await pool.query<PushSubscriptionRow>(
    `SELECT id, usuario_id, igreja_id, endpoint, p256dh, auth, ativo
     FROM push_subscriptions
     WHERE usuario_id = ANY($1::uuid[]) AND ativo = TRUE`,
    [usuarioIds]
  );
  return res.rows;
}

export async function deactivatePushSubscriptionById(
  subscriptionId: string,
  erro: string
): Promise<void> {
  await pool.query(
    `UPDATE push_subscriptions
     SET ativo = FALSE, ultimo_erro = $2, updated_at = NOW()
     WHERE id = $1`,
    [subscriptionId, erro]
  );
}

export async function recordPushSubscriptionFailure(
  subscriptionId: string,
  erro: string,
  maxConsecutiveFailures: number = 5
): Promise<void> {
  await pool.query(
    `UPDATE push_subscriptions
     SET falhas_consecutivas = falhas_consecutivas + 1,
         ativo = CASE WHEN falhas_consecutivas + 1 >= $3 THEN FALSE ELSE ativo END,
         ultimo_erro = $2,
         updated_at = NOW()
     WHERE id = $1`,
    [subscriptionId, erro, maxConsecutiveFailures]
  );
}

export async function insertNotificacoesBatch(params: {
  presbiterioId: string | null;
  igrejaId: string | null;
  atorUsuarioId: string | null;
  destinatarioUsuarioIds: string[];
  tipo: TipoNotificacao;
  titulo: string;
  mensagem: string;
  urlDestino: string;
  entidadeOrigem: string;
  entidadeOrigemId: string;
  metadados: Record<string, unknown>;
}): Promise<string[]> {
  if (params.destinatarioUsuarioIds.length === 0) return [];

  const res = await pool.query<{ id: string }>(
    `INSERT INTO notificacoes (
       presbiterio_id, igreja_id, destinatario_usuario_id, ator_usuario_id,
       tipo, titulo, mensagem, url_destino, entidade_origem, entidade_origem_id, metadados
     )
     SELECT $1, $2, uid, $3, $4::tipo_notificacao_enum, $5, $6, $7, $8, $9, $10::jsonb
     FROM UNNEST($11::uuid[]) AS uid
     RETURNING id`,
    [
      params.presbiterioId,
      params.igrejaId,
      params.atorUsuarioId,
      params.tipo,
      params.titulo,
      params.mensagem,
      params.urlDestino,
      params.entidadeOrigem,
      params.entidadeOrigemId,
      JSON.stringify(params.metadados),
      params.destinatarioUsuarioIds,
    ]
  );
  return res.rows.map((r) => r.id);
}

export async function markPushEnviado(
  notificacaoIds: string[],
  destinatarioUsuarioIds?: string[]
): Promise<void> {
  if (notificacaoIds.length === 0) return;
  if (destinatarioUsuarioIds) {
    if (destinatarioUsuarioIds.length === 0) return;
    await pool.query(
      `UPDATE notificacoes
       SET push_enviado = TRUE, push_enviado_em = NOW()
       WHERE id = ANY($1::uuid[])
         AND destinatario_usuario_id = ANY($2::uuid[])`,
      [notificacaoIds, destinatarioUsuarioIds]
    );
    return;
  }
  await pool.query(
    `UPDATE notificacoes
     SET push_enviado = TRUE, push_enviado_em = NOW()
     WHERE id = ANY($1::uuid[])`,
    [notificacaoIds]
  );
}

export async function listNotificacoesByUsuario(params: {
  usuarioId: string;
  apenasNaoLidas?: boolean;
  page: number;
  perPage: number;
}) {
  const offset = (params.page - 1) * params.perPage;
  const whereNaoLida = params.apenasNaoLidas ? 'AND lida = FALSE' : '';

  const [itemsRes, countRes, unreadRes] = await Promise.all([
    pool.query<NotificacaoRow>(
      `SELECT id, presbiterio_id, igreja_id, destinatario_usuario_id, ator_usuario_id,
              tipo, titulo, mensagem, url_destino, entidade_origem, entidade_origem_id,
              metadados, lida, lida_em, push_enviado, push_enviado_em, created_at
       FROM notificacoes
       WHERE destinatario_usuario_id = $1 ${whereNaoLida}
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [params.usuarioId, params.perPage, offset]
    ),
    pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM notificacoes
       WHERE destinatario_usuario_id = $1 ${whereNaoLida}`,
      [params.usuarioId]
    ),
    pool.query<{ total_nao_lidas: string }>(
      `SELECT COUNT(*)::text AS total_nao_lidas
       FROM notificacoes
       WHERE destinatario_usuario_id = $1 AND lida = FALSE`,
      [params.usuarioId]
    ),
  ]);

  return {
    data: itemsRes.rows,
    total: Number(countRes.rows[0]?.total ?? '0'),
    total_nao_lidas: Number(unreadRes.rows[0]?.total_nao_lidas ?? '0'),
    page: params.page,
    per_page: params.perPage,
  };
}

export async function marcarNotificacaoComoLida(
  notificacaoId: string,
  usuarioId: string
): Promise<NotificacaoRow | null> {
  const res = await pool.query<NotificacaoRow>(
    `UPDATE notificacoes
     SET lida = TRUE, lida_em = COALESCE(lida_em, NOW())
     WHERE id = $1 AND destinatario_usuario_id = $2
     RETURNING id, presbiterio_id, igreja_id, destinatario_usuario_id, ator_usuario_id,
               tipo, titulo, mensagem, url_destino, entidade_origem, entidade_origem_id,
               metadados, lida, lida_em, push_enviado, push_enviado_em, created_at`,
    [notificacaoId, usuarioId]
  );
  return res.rows[0] ?? null;
}

export async function marcarTodasComoLidas(usuarioId: string): Promise<number> {
  const res = await pool.query(
    `UPDATE notificacoes
     SET lida = TRUE, lida_em = NOW()
     WHERE destinatario_usuario_id = $1 AND lida = FALSE`,
    [usuarioId]
  );
  return res.rowCount ?? 0;
}

// ============================================================================
// Queries DISTINCT para resolução de destinatários dos 4 gatilhos
// ============================================================================

export async function findLideresCelulaUsuarios(params: {
  presbiterioId: string;
  igrejaId?: string | null;
}): Promise<string[]> {
  if (params.igrejaId) {
    const res = await pool.query<{ usuario_id: string }>(
      `SELECT DISTINCT up.usuario_id
       FROM usuario_papeis up
       INNER JOIN papeis p ON p.id = up.papel_id
       INNER JOIN usuarios u ON u.id = up.usuario_id
       INNER JOIN igrejas_locais il ON il.id = up.igreja_id
       LEFT JOIN pessoas pe ON pe.id = u.pessoa_id
       WHERE up.ativo = TRUE AND u.ativo = TRUE
         AND il.deleted_at IS NULL AND il.ativo = TRUE
         AND (u.pessoa_id IS NULL OR (pe.deleted_at IS NULL AND pe.status = 'ATIVO'))
         AND p.codigo = 'LIDER_CELULA' AND up.igreja_id = $1`,
      [params.igrejaId]
    );
    return res.rows.map((r) => r.usuario_id);
  }

  const res = await pool.query<{ usuario_id: string }>(
    `SELECT DISTINCT up.usuario_id
     FROM usuario_papeis up
     INNER JOIN papeis p ON p.id = up.papel_id
     INNER JOIN usuarios u ON u.id = up.usuario_id
     INNER JOIN igrejas_locais il ON il.id = up.igreja_id
     LEFT JOIN pessoas pe ON pe.id = u.pessoa_id
     WHERE up.ativo = TRUE AND u.ativo = TRUE
       AND il.presbiterio_id = $1 AND il.deleted_at IS NULL AND il.ativo = TRUE
       AND (u.pessoa_id IS NULL OR (pe.deleted_at IS NULL AND pe.status = 'ATIVO'))
       AND p.codigo = 'LIDER_CELULA'`,
    [params.presbiterioId]
  );
  return res.rows.map((r) => r.usuario_id);
}

export async function findAniversarianteDestinatarios(params: {
  igrejaId: string;
  celulaIds: string[];
}): Promise<string[]> {
  const res = await pool.query<{ usuario_id: string }>(
    `SELECT DISTINCT up.usuario_id
     FROM usuario_papeis up
     INNER JOIN papeis p ON p.id = up.papel_id
     INNER JOIN usuarios u ON u.id = up.usuario_id
     INNER JOIN igrejas_locais il ON il.id = up.igreja_id
     LEFT JOIN pessoas pe ON pe.id = u.pessoa_id
     LEFT JOIN celulas c ON c.id = up.celula_id
     WHERE up.ativo = TRUE AND u.ativo = TRUE
       AND il.deleted_at IS NULL AND il.ativo = TRUE
       AND (u.pessoa_id IS NULL OR (pe.deleted_at IS NULL AND pe.status = 'ATIVO'))
       AND up.igreja_id = $1
       AND (
         p.codigo = 'ADMIN_LOCAL'
         OR (
           p.codigo = 'LIDER_CELULA'
           AND up.celula_id = ANY($2::uuid[])
           AND c.deleted_at IS NULL
           AND c.status != 'ARQUIVADO'
         )
       )`,
    [params.igrejaId, params.celulaIds]
  );
  return res.rows.map((r) => r.usuario_id);
}

export async function findRelatorioCelulaDestinatarios(params: {
  presbiterioId: string;
  igrejaId: string;
}): Promise<string[]> {
  const res = await pool.query<{ usuario_id: string }>(
    `SELECT DISTINCT up.usuario_id
     FROM usuario_papeis up
     INNER JOIN papeis p ON p.id = up.papel_id
     INNER JOIN usuarios u ON u.id = up.usuario_id
     LEFT JOIN pessoas pe ON pe.id = u.pessoa_id
     WHERE up.ativo = TRUE AND u.ativo = TRUE
       AND (u.pessoa_id IS NULL OR (pe.deleted_at IS NULL AND pe.status = 'ATIVO'))
       AND (
         (p.codigo = 'ADMIN_LOCAL' AND up.igreja_id = $1)
         OR (p.codigo = 'ADMIN_GLOBAL' AND up.presbiterio_id = $2)
       )`,
    [params.igrejaId, params.presbiterioId]
  );
  return res.rows.map((r) => r.usuario_id);
}

export async function findEventoGlobalDestinatarios(params: {
  presbiterioId: string;
}): Promise<string[]> {
  const res = await pool.query<{ usuario_id: string }>(
    `SELECT DISTINCT up.usuario_id
     FROM usuario_papeis up
     INNER JOIN papeis p ON p.id = up.papel_id
     INNER JOIN usuarios u ON u.id = up.usuario_id
     INNER JOIN igrejas_locais il ON il.id = up.igreja_id
     LEFT JOIN pessoas pe ON pe.id = u.pessoa_id
     WHERE up.ativo = TRUE AND u.ativo = TRUE
       AND il.presbiterio_id = $1 AND il.deleted_at IS NULL AND il.ativo = TRUE
       AND (u.pessoa_id IS NULL OR (pe.deleted_at IS NULL AND pe.status = 'ATIVO'))
       AND p.codigo IN ('ADMIN_LOCAL', 'LIDER_CELULA')`,
    [params.presbiterioId]
  );
  return res.rows.map((r) => r.usuario_id);
}

export async function findEventoLocalDestinatarios(igrejaId: string): Promise<string[]> {
  const res = await pool.query<{ usuario_id: string }>(
    `SELECT DISTINCT up.usuario_id
     FROM usuario_papeis up
     INNER JOIN papeis p ON p.id = up.papel_id
     INNER JOIN usuarios u ON u.id = up.usuario_id
     INNER JOIN igrejas_locais il ON il.id = up.igreja_id
     LEFT JOIN pessoas pe ON pe.id = u.pessoa_id
     WHERE up.ativo = TRUE AND u.ativo = TRUE
       AND il.deleted_at IS NULL AND il.ativo = TRUE
       AND (u.pessoa_id IS NULL OR (pe.deleted_at IS NULL AND pe.status = 'ATIVO'))
       AND up.igreja_id = $1
       AND p.codigo IN ('ADMIN_LOCAL', 'LIDER_CELULA')`,
    [igrejaId]
  );
  return res.rows.map((r) => r.usuario_id);
}

export async function findEventoInscritosUsuarios(eventoId: string): Promise<string[]> {
  const res = await pool.query<{ usuario_id: string }>(
    `SELECT DISTINCT u.id AS usuario_id
     FROM agenda_evento_inscricoes aei
     INNER JOIN usuarios u ON u.pessoa_id = aei.pessoa_id
     INNER JOIN pessoas pe ON pe.id = aei.pessoa_id
     WHERE aei.evento_id = $1
       AND aei.status_inscricao IN ('PENDENTE', 'CONFIRMADA', 'LISTA_ESPERA')
       AND u.ativo = TRUE
       AND pe.deleted_at IS NULL
       AND pe.status = 'ATIVO'`,
    [eventoId]
  );
  return res.rows.map((r) => r.usuario_id);
}

export async function findCuidadoPastoralDestinatarios(params: {
  igrejaId: string;
  celulaId: string;
}): Promise<string[]> {
  const [lideres, adminsRes] = await Promise.all([
    findLideresByCelulaIds([params.celulaId]),
    pool.query<{ usuario_id: string }>(
      `SELECT DISTINCT up.usuario_id
       FROM usuario_papeis up
       INNER JOIN papeis p ON p.id = up.papel_id
       INNER JOIN usuarios u ON u.id = up.usuario_id
       INNER JOIN igrejas_locais il ON il.id = up.igreja_id
       LEFT JOIN pessoas pe ON pe.id = u.pessoa_id
       WHERE up.ativo = TRUE AND u.ativo = TRUE
         AND il.deleted_at IS NULL AND il.ativo = TRUE
         AND (u.pessoa_id IS NULL OR (pe.deleted_at IS NULL AND pe.status = 'ATIVO'))
         AND up.igreja_id = $1
         AND p.codigo = 'ADMIN_LOCAL'`,
      [params.igrejaId]
    ),
  ]);

  return Array.from(new Set([...lideres, ...adminsRes.rows.map((r) => r.usuario_id)]));
}
