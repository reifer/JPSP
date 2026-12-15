import { Router } from 'express';
import { authMiddleware } from '../../../shared/middlewares/auth.middleware';
import { roleGuard, roleOrDesignacaoGuard } from '../../../shared/middlewares/role-guard.middleware';
import { tenantGuard } from '../../../shared/middlewares/tenant-guard.middleware';
import { validateDto } from '../../../shared/middlewares/validate-dto.middleware';
import * as ctrl from '../controllers/dashboard.controller';
import { celulaIdParamSchema } from '../schemas/dashboard.schemas';

export const dashboardRouter = Router();

dashboardRouter.use(authMiddleware, tenantGuard);

dashboardRouter.get(
  '/presbiterio',
  roleGuard('ADMIN_GLOBAL'),
  ctrl.getDashboardPresbiterio
);

dashboardRouter.get(
  '/igreja',
  roleOrDesignacaoGuard({ roles: ['ADMIN_GLOBAL', 'ADMIN_LOCAL'], designacoes: ['FINANCEIRO'] }),
  ctrl.getDashboardIgreja
);

dashboardRouter.get(
  '/celula/:id',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA'),
  validateDto({ params: celulaIdParamSchema }),
  ctrl.getDashboardCelula
);
