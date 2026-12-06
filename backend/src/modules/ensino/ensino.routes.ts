import { Router } from 'express';
import { authMiddleware } from '../../shared/middlewares/auth.middleware';
import { roleGuard } from '../../shared/middlewares/role-guard.middleware';
import { tenantGuard } from '../../shared/middlewares/tenant-guard.middleware';
import { validateDto } from '../../shared/middlewares/validate-dto.middleware';
import { asyncHandler } from '../../shared/utils/async-handler';
import {
  createAcompanhamentoController,
  createCategoriaController,
  createEscolaController,
  createEstudoController,
  createMatriculaController,
  createTurmaController,
  deleteCategoriaController,
  deleteEscolaController,
  deleteEstudoController,
  deleteMatriculaController,
  deleteTurmaController,
  deleteAcompanhamentoController,
  getEstudoController,
  getTurmaController,
  listAcompanhamentosController,
  listCategoriasController,
  listEscolasController,
  listEstudosController,
  listMatriculasController,
  listTurmasController,
  updateAcompanhamentoController,
  updateEscolaController,
  updateEstudoController,
  updateMatriculaController,
  updateTurmaController,
} from './controllers/ensino.controller';
import {
  createAcompanhamentoSchema,
  createEscolaSchema,
  createEstudoCategoriaSchema,
  createEstudoSchema,
  createMatriculaSchema,
  createTurmaSchema,
  ensinoListQuerySchema,
  matriculaParamSchema,
  updateAcompanhamentoSchema,
  updateEscolaSchema,
  updateEstudoSchema,
  updateMatriculaSchema,
  updateTurmaSchema,
  uuidParamSchema,
} from './schemas/ensino.schemas';

export const ensinoRouter = Router();
ensinoRouter.use(
  authMiddleware,
  tenantGuard,
  roleGuard(
    'ADMIN_GLOBAL',
    'DIRETORIA_PRESBITERIO',
    'ADMIN_LOCAL',
    'PROFESSOR_ENSINO',
    'LIDER_CELULA',
    'MEMBRO'
  )
);

// Estudos & Categorias
ensinoRouter.get('/estudos/categorias', asyncHandler(listCategoriasController));
ensinoRouter.post(
  '/estudos/categorias',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ body: createEstudoCategoriaSchema }),
  asyncHandler(createCategoriaController)
);
ensinoRouter.delete(
  '/estudos/categorias/:id',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema }),
  asyncHandler(deleteCategoriaController)
);
ensinoRouter.get(
  '/estudos',
  validateDto({ query: ensinoListQuerySchema }),
  asyncHandler(listEstudosController)
);
ensinoRouter.post(
  '/estudos',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ body: createEstudoSchema }),
  asyncHandler(createEstudoController)
);
ensinoRouter.get('/estudos/:id', validateDto({ params: uuidParamSchema }), asyncHandler(getEstudoController));
ensinoRouter.patch(
  '/estudos/:id',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema, body: updateEstudoSchema }),
  asyncHandler(updateEstudoController)
);
ensinoRouter.delete(
  '/estudos/:id',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema }),
  asyncHandler(deleteEstudoController)
);

// Escolas
ensinoRouter.get('/escolas', asyncHandler(listEscolasController));
ensinoRouter.post(
  '/escolas',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ body: createEscolaSchema }),
  asyncHandler(createEscolaController)
);
ensinoRouter.patch(
  '/escolas/:id',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema, body: updateEscolaSchema }),
  asyncHandler(updateEscolaController)
);
ensinoRouter.delete(
  '/escolas/:id',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema }),
  asyncHandler(deleteEscolaController)
);

// Turmas & Matrículas
ensinoRouter.get(
  '/turmas',
  validateDto({ query: ensinoListQuerySchema }),
  asyncHandler(listTurmasController)
);
ensinoRouter.post(
  '/turmas',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ body: createTurmaSchema }),
  asyncHandler(createTurmaController)
);
ensinoRouter.get('/turmas/:id', validateDto({ params: uuidParamSchema }), asyncHandler(getTurmaController));
ensinoRouter.patch(
  '/turmas/:id',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema, body: updateTurmaSchema }),
  asyncHandler(updateTurmaController)
);
ensinoRouter.delete(
  '/turmas/:id',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema }),
  asyncHandler(deleteTurmaController)
);
ensinoRouter.get(
  '/turmas/:id/matriculas',
  validateDto({ params: uuidParamSchema }),
  asyncHandler(listMatriculasController)
);
ensinoRouter.post(
  '/turmas/:id/matriculas',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema, body: createMatriculaSchema }),
  asyncHandler(createMatriculaController)
);
ensinoRouter.patch(
  '/turmas/:id/matriculas/:pessoaId',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL', 'PROFESSOR_ENSINO'),
  validateDto({ params: matriculaParamSchema, body: updateMatriculaSchema }),
  asyncHandler(updateMatriculaController)
);
ensinoRouter.delete(
  '/turmas/:id/matriculas/:pessoaId',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ params: matriculaParamSchema }),
  asyncHandler(deleteMatriculaController)
);

// Acompanhamento Pessoal
ensinoRouter.get('/acompanhamentos', asyncHandler(listAcompanhamentosController));
ensinoRouter.post(
  '/acompanhamentos',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA'),
  validateDto({ body: createAcompanhamentoSchema }),
  asyncHandler(createAcompanhamentoController)
);
ensinoRouter.patch(
  '/acompanhamentos/:id',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA'),
  validateDto({ params: uuidParamSchema, body: updateAcompanhamentoSchema }),
  asyncHandler(updateAcompanhamentoController)
);
ensinoRouter.delete(
  '/acompanhamentos/:id',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL'),
  validateDto({ params: uuidParamSchema }),
  asyncHandler(deleteAcompanhamentoController)
);
