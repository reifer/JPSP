import { Router } from 'express';
import { authMiddleware } from '../../shared/middlewares/auth.middleware';
import { roleGuard } from '../../shared/middlewares/role-guard.middleware';
import { tenantGuard } from '../../shared/middlewares/tenant-guard.middleware';
import { validateDto } from '../../shared/middlewares/validate-dto.middleware';
import { asyncHandler } from '../../shared/utils/async-handler';
import {
  aniversariantesController,
  aprovarPendenteController,
  arquivarPessoaController,
  autocadastroPublicoController,
  batchPessoasController,
  createCampoAdicionalController,
  createCargoController,
  createCategoriaController,
  createPessoaController,
  createVinculoFamiliarController,
  deleteCampoAdicionalController,
  deleteCargoController,
  deleteCategoriaController,
  deleteVinculoFamiliarController,
  exportarPessoasController,
  getPessoaByIdController,
  hardDeletePessoaController,
  historicoPessoasController,
  listCamposAdicionaisController,
  listCargosController,
  listCategoriasController,
  listarPendentesController,
  listPessoasController,
  relatorioController,
  transferirCelulaController,
  transferirPessoaController,
  updateCampoAdicionalController,
  updateCargoController,
  updateCategoriaController,
  updatePessoaController,
  updateStatusPessoaController,
} from './controllers/pessoa.controller';
import {
  aniversariantesQuerySchema,
  aprovarPendenteSchema,
  arquivarPessoaSchema,
  autocadastroPublicoSchema,
  batchPessoasSchema,
  createCampoAdicionalSchema,
  createCargoSchema,
  createCategoriaSchema,
  createPessoaSchema,
  createVinculoFamiliarSchema,
  listPessoasQuerySchema,
  relatorioTipoParamSchema,
  slugParamSchema,
  transferirCelulaSchema,
  transferirPessoaSchema,
  updateCampoAdicionalSchema,
  updateCargoSchema,
  updateCategoriaSchema,
  updatePessoaSchema,
  updateStatusPessoaSchema,
  uuidParamSchema,
  vinculoParamSchema,
} from './schemas/pessoa.schemas';

export const publicPessoasRouter = Router();
publicPessoasRouter.post(
  '/igrejas/:slug/autocadastro',
  validateDto({ params: slugParamSchema, body: autocadastroPublicoSchema }),
  asyncHandler(autocadastroPublicoController)
);

export const pessoasRouter = Router();
pessoasRouter.use(authMiddleware, tenantGuard);

// Rotas estáticas ANTES de /:id
pessoasRouter.get(
  '/pendentes',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  asyncHandler(listarPendentesController)
);
pessoasRouter.post(
  '/pendentes/:id/aprovar',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema, body: aprovarPendenteSchema }),
  asyncHandler(aprovarPendenteController)
);
pessoasRouter.get(
  '/exportar',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ query: listPessoasQuerySchema }),
  asyncHandler(exportarPessoasController)
);
pessoasRouter.get(
  '/aniversariantes',
  validateDto({ query: aniversariantesQuerySchema }),
  asyncHandler(aniversariantesController)
);
pessoasRouter.get(
  '/relatorios/:tipo',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ params: relatorioTipoParamSchema }),
  asyncHandler(relatorioController)
);
pessoasRouter.get(
  '/historico',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  asyncHandler(historicoPessoasController)
);
pessoasRouter.post(
  '/lote',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ body: batchPessoasSchema }),
  asyncHandler(batchPessoasController)
);

// Taxonomias e campos adicionais
pessoasRouter.get('/categorias', asyncHandler(listCategoriasController));
pessoasRouter.post(
  '/categorias',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ body: createCategoriaSchema }),
  asyncHandler(createCategoriaController)
);
pessoasRouter.patch(
  '/categorias/:id',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema, body: updateCategoriaSchema }),
  asyncHandler(updateCategoriaController)
);
pessoasRouter.delete(
  '/categorias/:id',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema }),
  asyncHandler(deleteCategoriaController)
);
pessoasRouter.get('/cargos', asyncHandler(listCargosController));
pessoasRouter.post(
  '/cargos',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ body: createCargoSchema }),
  asyncHandler(createCargoController)
);
pessoasRouter.patch(
  '/cargos/:id',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema, body: updateCargoSchema }),
  asyncHandler(updateCargoController)
);
pessoasRouter.delete(
  '/cargos/:id',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema }),
  asyncHandler(deleteCargoController)
);
pessoasRouter.get('/campos-adicionais', asyncHandler(listCamposAdicionaisController));
pessoasRouter.post(
  '/campos-adicionais',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ body: createCampoAdicionalSchema }),
  asyncHandler(createCampoAdicionalController)
);
pessoasRouter.patch(
  '/campos-adicionais/:id',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema, body: updateCampoAdicionalSchema }),
  asyncHandler(updateCampoAdicionalController)
);
pessoasRouter.delete(
  '/campos-adicionais/:id',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema }),
  asyncHandler(deleteCampoAdicionalController)
);

// CRUD principal
pessoasRouter.get(
  '/',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL', 'TESOUREIRO_LOCAL', 'LIDER_CELULA', 'PROFESSOR_ENSINO'),
  validateDto({ query: listPessoasQuerySchema }),
  asyncHandler(listPessoasController)
);
pessoasRouter.post(
  '/',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA'),
  validateDto({ body: createPessoaSchema }),
  asyncHandler(createPessoaController)
);
pessoasRouter.get(
  '/:id',
  validateDto({ params: uuidParamSchema }),
  asyncHandler(getPessoaByIdController)
);
pessoasRouter.patch(
  '/:id',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'MEMBRO'),
  validateDto({ params: uuidParamSchema, body: updatePessoaSchema }),
  asyncHandler(updatePessoaController)
);
pessoasRouter.patch(
  '/:id/arquivar',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema, body: arquivarPessoaSchema }),
  asyncHandler(arquivarPessoaController)
);
pessoasRouter.patch(
  '/:id/status',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema, body: updateStatusPessoaSchema }),
  asyncHandler(updateStatusPessoaController)
);
pessoasRouter.delete(
  '/:id',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema }),
  asyncHandler(hardDeletePessoaController)
);
pessoasRouter.post(
  '/:id/transferir-celula',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA'),
  validateDto({ params: uuidParamSchema, body: transferirCelulaSchema }),
  asyncHandler(transferirCelulaController)
);
pessoasRouter.post(
  '/:id/transferir',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema, body: transferirPessoaSchema }),
  asyncHandler(transferirPessoaController)
);
pessoasRouter.post(
  '/:id/vinculos-familiares',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema, body: createVinculoFamiliarSchema }),
  asyncHandler(createVinculoFamiliarController)
);
pessoasRouter.delete(
  '/:id/vinculos-familiares/:vinculoId',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: vinculoParamSchema }),
  asyncHandler(deleteVinculoFamiliarController)
);
