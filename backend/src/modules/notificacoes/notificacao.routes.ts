import { Router } from 'express';
import { authMiddleware } from '../../shared/middlewares/auth.middleware';
import { tenantGuard } from '../../shared/middlewares/tenant-guard.middleware';
import { validateDto } from '../../shared/middlewares/validate-dto.middleware';
import { asyncHandler } from '../../shared/utils/async-handler';
import {
  getVapidPublicKeyController,
  listarNotificacoesController,
  marcarLidaController,
  marcarTodasLidasController,
  pushSubscribeController,
  pushUnsubscribeController,
} from './controllers/notificacao.controller';
import {
  listarNotificacoesQuerySchema,
  notificacaoIdParamSchema,
  pushSubscribeSchema,
  pushUnsubscribeSchema,
} from './schemas/notificacao.schemas';

export const notificacoesRouter = Router();
notificacoesRouter.use(authMiddleware, tenantGuard);

notificacoesRouter.get('/vapid-public-key', asyncHandler(getVapidPublicKeyController));
notificacoesRouter.post(
  '/push/subscribe',
  validateDto({ body: pushSubscribeSchema }),
  asyncHandler(pushSubscribeController)
);
notificacoesRouter.post(
  '/push/unsubscribe',
  validateDto({ body: pushUnsubscribeSchema }),
  asyncHandler(pushUnsubscribeController)
);
notificacoesRouter.get(
  '/',
  validateDto({ query: listarNotificacoesQuerySchema }),
  asyncHandler(listarNotificacoesController)
);
notificacoesRouter.patch('/marcar-todas-lidas', asyncHandler(marcarTodasLidasController));
notificacoesRouter.patch(
  '/:id/lida',
  validateDto({ params: notificacaoIdParamSchema }),
  asyncHandler(marcarLidaController)
);
