import { Request, Response } from 'express';
import { env } from '../../../config/env';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import * as repo from '../repositories/notificacao.repository';
import {
  ListarNotificacoesQuery,
  PushSubscribeInput,
  PushUnsubscribeInput,
} from '../schemas/notificacao.schemas';

export async function getVapidPublicKeyController(_req: Request, res: Response): Promise<void> {
  res.status(200).json({ public_key: env.VAPID_PUBLIC_KEY });
}

export async function pushSubscribeController(req: Request, res: Response): Promise<void> {
  const input = req.body as PushSubscribeInput;
  const sub = await repo.upsertPushSubscription({
    usuarioId: req.user!.id,
    igrejaId: req.tenantIgrejaId ?? null,
    endpoint: input.endpoint,
    p256dh: input.keys.p256dh,
    auth: input.keys.auth,
    userAgent: req.header('user-agent')?.slice(0, 255) ?? null,
    dispositivoNome: input.dispositivo_nome ?? null,
  });
  await recordAuditLog({
    usuario_id: req.user!.id,
    presbiterio_id: req.presbiterioId ?? null,
    igreja_id: req.tenantIgrejaId ?? null,
    entidade: 'push_subscriptions',
    entidade_id: sub.id ?? req.user!.id,
    acao: 'PUSH_SUBSCRIBE',
    dados_novos: {
      dispositivo_nome: input.dispositivo_nome ?? null,
    },
    ip_address: req.ip ?? null,
  });
  res.status(201).json({ data: sub });
}

export async function pushUnsubscribeController(req: Request, res: Response): Promise<void> {
  const input = req.body as PushUnsubscribeInput;
  const deactivated = await repo.deactivatePushSubscriptionByEndpoint(
    req.user!.id,
    input.endpoint
  );
  await recordAuditLog({
    usuario_id: req.user!.id,
    presbiterio_id: req.presbiterioId ?? null,
    igreja_id: req.tenantIgrejaId ?? null,
    entidade: 'push_subscriptions',
    entidade_id: req.user!.id,
    acao: 'PUSH_UNSUBSCRIBE',
    dados_novos: { deactivated },
    ip_address: req.ip ?? null,
  });
  res.status(200).json({ deactivated });
}

export async function listarNotificacoesController(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as ListarNotificacoesQuery;
  const result = await repo.listNotificacoesByUsuario({
    usuarioId: req.user!.id,
    apenasNaoLidas: query.apenas_nao_lidas,
    page: query.page,
    perPage: query.per_page,
  });
  res.status(200).json(result);
}

export async function marcarLidaController(req: Request, res: Response): Promise<void> {
  const updated = await repo.marcarNotificacaoComoLida(
    String(req.params.id),
    req.user!.id
  );
  if (!updated) {
    throw new AppError(404, 'Notificação não encontrada.', 'NOT_FOUND');
  }
  res.status(200).json({ data: updated });
}

export async function marcarTodasLidasController(req: Request, res: Response): Promise<void> {
  const atualizadas = await repo.marcarTodasComoLidas(req.user!.id);
  res.status(200).json({ atualizadas });
}
