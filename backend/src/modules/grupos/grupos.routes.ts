import { Router } from 'express';
import { authMiddleware } from '../../shared/middlewares/auth.middleware';
import { roleGuard } from '../../shared/middlewares/role-guard.middleware';
import { tenantGuard } from '../../shared/middlewares/tenant-guard.middleware';
import { validateDto } from '../../shared/middlewares/validate-dto.middleware';
import { asyncHandler } from '../../shared/utils/async-handler';
import { celulaReuniaoSyncSchema } from '../dashboard/schemas/dashboard.schemas';
import { syncReunioesOffline } from './services/celula-sync.service';
import {
  addMembroController,
  archiveCelulaController,
  createCategoriaController,
  createCelulaController,
  createReuniaoController,
  createVisitanteController,
  deleteCategoriaController,
  getCelulaDetailController,
  getMetricasReunioesController,
  listCategoriasController,
  listCelulasController,
  listMembrosController,
  listReunioesController,
  relatorioCelulaController,
  updateCategoriaController,
  updateCelulaController,
  updateMembroController,
  updateReuniaoController,
} from './controllers/celula.controller';
import {
  AddMembroCelulaSchema,
  CelulaMembroParamSchema,
  CelulaReuniaoParamSchema,
  CreateCategoriaCelulaSchema,
  CreateCelulaSchema,
  CreateReuniaoCelulaSchema,
  CreateVisitanteCelulaSchema,
  ListCelulasQuerySchema,
  MetricasReunioesQuerySchema,
  RelatorioCelulaQuerySchema,
  RelatorioCelulaTipoParamSchema,
  UpdateCategoriaCelulaSchema,
  UpdateCelulaSchema,
  UpdateMembroCelulaSchema,
  UpdateReuniaoCelulaSchema,
  UuidIdParamSchema,
} from './schemas/celula.schemas';

export const celulasRouter = Router();
celulasRouter.use(authMiddleware, tenantGuard);

// Relatórios ANTES de /:id
celulasRouter.get(
  '/relatorios/:tipo',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ params: RelatorioCelulaTipoParamSchema, query: RelatorioCelulaQuerySchema }),
  asyncHandler(relatorioCelulaController)
);

celulasRouter.get(
  '/',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL', 'LIDER_CELULA', 'MEMBRO'),
  validateDto({ query: ListCelulasQuerySchema }),
  asyncHandler(listCelulasController)
);
celulasRouter.post(
  '/',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA'),
  validateDto({ body: CreateCelulaSchema }),
  asyncHandler(createCelulaController)
);
celulasRouter.get(
  '/:id',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL', 'LIDER_CELULA', 'MEMBRO'),
  validateDto({ params: UuidIdParamSchema }),
  asyncHandler(getCelulaDetailController)
);
celulasRouter.patch(
  '/:id',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA'),
  validateDto({ params: UuidIdParamSchema, body: UpdateCelulaSchema }),
  asyncHandler(updateCelulaController)
);
celulasRouter.delete(
  '/:id',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: UuidIdParamSchema }),
  asyncHandler(archiveCelulaController)
);

// Membros & Visitantes
celulasRouter.get(
  '/:id/membros',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA', 'MEMBRO'),
  validateDto({ params: UuidIdParamSchema }),
  asyncHandler(listMembrosController)
);
celulasRouter.post(
  '/:id/membros',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA'),
  validateDto({ params: UuidIdParamSchema, body: AddMembroCelulaSchema }),
  asyncHandler(addMembroController)
);
celulasRouter.patch(
  '/:id/membros/:membroId',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: CelulaMembroParamSchema, body: UpdateMembroCelulaSchema }),
  asyncHandler(updateMembroController)
);
celulasRouter.post(
  '/:id/visitantes',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA'),
  validateDto({ params: UuidIdParamSchema, body: CreateVisitanteCelulaSchema }),
  asyncHandler(createVisitanteController)
);

// Reuniões & Frequência
celulasRouter.get(
  '/:id/reunioes',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA', 'MEMBRO'),
  validateDto({ params: UuidIdParamSchema }),
  asyncHandler(listReunioesController)
);
celulasRouter.get(
  '/:id/reunioes/metricas',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL', 'LIDER_CELULA', 'MEMBRO'),
  validateDto({ params: UuidIdParamSchema, query: MetricasReunioesQuerySchema }),
  asyncHandler(getMetricasReunioesController)
);
celulasRouter.post(
  '/:id/reunioes/sync',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA'),
  validateDto({ params: UuidIdParamSchema, body: celulaReuniaoSyncSchema }),
  asyncHandler(async (req, res) => {
    const data = await syncReunioesOffline(req, String(req.params.id), req.body);
    res.json({ data });
  })
);
celulasRouter.post(
  '/:id/reunioes',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA'),
  validateDto({ params: UuidIdParamSchema, body: CreateReuniaoCelulaSchema }),
  asyncHandler(createReuniaoController)
);
celulasRouter.patch(
  '/:id/reunioes/:reuniaoId',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA'),
  validateDto({ params: CelulaReuniaoParamSchema, body: UpdateReuniaoCelulaSchema }),
  asyncHandler(updateReuniaoController)
);

export const celulaCategoriasRouter = Router();
celulaCategoriasRouter.use(authMiddleware, tenantGuard);

celulaCategoriasRouter.get(
  '/',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL', 'LIDER_CELULA', 'MEMBRO'),
  asyncHandler(listCategoriasController)
);
celulaCategoriasRouter.post(
  '/',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ body: CreateCategoriaCelulaSchema }),
  asyncHandler(createCategoriaController)
);
celulaCategoriasRouter.patch(
  '/:id',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: UuidIdParamSchema, body: UpdateCategoriaCelulaSchema }),
  asyncHandler(updateCategoriaController)
);
celulaCategoriasRouter.delete(
  '/:id',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: UuidIdParamSchema }),
  asyncHandler(deleteCategoriaController)
);
