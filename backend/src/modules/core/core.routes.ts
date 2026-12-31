import express, { Router } from 'express';
import { z } from 'zod';
import { authMiddleware } from '../../shared/middlewares/auth.middleware';
import { roleGuard } from '../../shared/middlewares/role-guard.middleware';
import { tenantGuard } from '../../shared/middlewares/tenant-guard.middleware';
import { validateDto } from '../../shared/middlewares/validate-dto.middleware';
import { asyncHandler } from '../../shared/utils/async-handler';
import { saveBase64Image } from '../uploads/uploads.routes';
import * as coreService from './core.service';
import { pwaIconRateLimit } from './pwa-icon-rate-limit';
import {
  atribuirDesignacaoController,
  atribuirPapelController,
  createIgrejaController,
  deleteIgrejaController,
  getIgrejaByIdController,
  getManifestController,
  getPresbiterioBrandingController,
  getPublicIgrejaBrandingController,
  getPwaIconController,
  listAuditLogsController,
  listDesignacoesController,
  listIgrejasController,
  listPapeisController,
  revogarDesignacaoController,
  revogarPapelController,
  updateIgrejaController,
  updatePresbiterioBrandingController,
} from './core.controller';
import {
  atribuirDesignacaoSchema,
  atribuirPapelSchema,
  auditLogsQuerySchema,
  createIgrejaSchema,
  igrejaPapeisParamsSchema,
  publicSlugParamSchema,
  revogarDesignacaoParamsSchema,
  revogarPapelParamsSchema,
  updateIgrejaSchema,
  updatePresbiterioBrandingSchema,
  uuidParamSchema,
} from './core.schemas';

export const publicCoreRouter = Router();
publicCoreRouter.get('/manifest.webmanifest', asyncHandler(getManifestController));
publicCoreRouter.get('/manifest', asyncHandler(getManifestController));
publicCoreRouter.get('/icone-pwa/:variante', pwaIconRateLimit, asyncHandler(getPwaIconController));
publicCoreRouter.get(
  '/igrejas/:slug/branding',
  validateDto({ params: publicSlugParamSchema }),
  asyncHandler(getPublicIgrejaBrandingController)
);

export const igrejasRouter = Router();
igrejasRouter.use(authMiddleware, tenantGuard);

igrejasRouter.get('/', asyncHandler(listIgrejasController));
igrejasRouter.get(
  '/:id',
  validateDto({ params: uuidParamSchema }),
  asyncHandler(getIgrejaByIdController)
);
igrejasRouter.post(
  '/',
  roleGuard('ADMIN_GLOBAL'),
  validateDto({ body: createIgrejaSchema }),
  asyncHandler(createIgrejaController)
);
igrejasRouter.patch(
  '/:id',
  roleGuard('ADMIN_GLOBAL'),
  validateDto({ params: uuidParamSchema, body: updateIgrejaSchema }),
  asyncHandler(updateIgrejaController)
);
igrejasRouter.delete(
  '/:id',
  roleGuard('ADMIN_GLOBAL'),
  validateDto({ params: uuidParamSchema }),
  asyncHandler(deleteIgrejaController)
);
igrejasRouter.get(
  '/:igrejaId/papeis',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: igrejaPapeisParamsSchema }),
  asyncHandler(listPapeisController)
);
igrejasRouter.post(
  '/:igrejaId/papeis',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: igrejaPapeisParamsSchema, body: atribuirPapelSchema }),
  asyncHandler(atribuirPapelController)
);
igrejasRouter.delete(
  '/:igrejaId/papeis/:usuarioPapelId',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: revogarPapelParamsSchema }),
  asyncHandler(revogarPapelController)
);
igrejasRouter.get(
  '/:igrejaId/designacoes',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: igrejaPapeisParamsSchema }),
  asyncHandler(listDesignacoesController)
);
igrejasRouter.post(
  '/:igrejaId/designacoes',
  roleGuard('ADMIN_LOCAL'),
  validateDto({ params: igrejaPapeisParamsSchema, body: atribuirDesignacaoSchema }),
  asyncHandler(atribuirDesignacaoController)
);
igrejasRouter.delete(
  '/:igrejaId/designacoes/:designacaoId',
  roleGuard('ADMIN_LOCAL'),
  validateDto({ params: revogarDesignacaoParamsSchema }),
  asyncHandler(revogarDesignacaoController)
);

export const auditLogsRouter = Router();
auditLogsRouter.use(authMiddleware, tenantGuard);
auditLogsRouter.get(
  '/',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ query: auditLogsQuerySchema }),
  asyncHandler(listAuditLogsController)
);

export const presbiterioRouter = Router();
presbiterioRouter.use(authMiddleware, tenantGuard);
presbiterioRouter.get('/branding', asyncHandler(getPresbiterioBrandingController));
presbiterioRouter.patch(
  '/branding',
  roleGuard('ADMIN_GLOBAL'),
  validateDto({ body: updatePresbiterioBrandingSchema }),
  asyncHandler(updatePresbiterioBrandingController)
);
presbiterioRouter.post(
  '/branding/logo',
  roleGuard('ADMIN_GLOBAL'),
  validateDto({ body: z.object({ dataUrl: z.string().min(20) }) }),
  asyncHandler(async (req, res) => {
    const { dataUrl } = req.body as { dataUrl: string };
    const saved = await saveBase64Image(dataUrl, 'logos');
    const updated = await coreService.updatePresbiterioBranding(req, { logo_url: saved.url });
    res.status(200).json({ data: updated });
  })
);
