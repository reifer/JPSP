import { Router } from 'express';
import { authMiddleware } from '../../shared/middlewares/auth.middleware';
import { roleGuard } from '../../shared/middlewares/role-guard.middleware';
import { tenantGuard } from '../../shared/middlewares/tenant-guard.middleware';
import { validateDto } from '../../shared/middlewares/validate-dto.middleware';
import { asyncHandler } from '../../shared/utils/async-handler';
import {
  calendarioController,
  cancelarInscricaoController,
  checkinOnlineController,
  checkinSyncController,
  createAtividadeController,
  createCategoriaController,
  createEventoController,
  createInscricoesController,
  createMuralController,
  deleteAtividadeController,
  deleteCategoriaController,
  deleteEventoController,
  deleteMuralController,
  duplicarEventoController,
  feedIcsController,
  getEventoDetailController,
  listCategoriasController,
  listEventosController,
  listInscricoesController,
  listMuraisController,
  updateAtividadeController,
  updateCategoriaController,
  updateEventoController,
  updateMuralController,
} from './controllers/agenda.controller';
import {
  CalendarioQuerySchema,
  CheckinOfflineSyncSchema,
  CheckinOnlineSchema,
  CreateAgendaCategoriaSchema,
  CreateAtividadeSchema,
  CreateEventoSchema,
  CreateInscricaoSchema,
  CreateMuralSchema,
  InscricaoParamSchema,
  SlugParamSchema,
  UpdateAgendaCategoriaSchema,
  UpdateAtividadeSchema,
  UpdateEventoSchema,
  UpdateMuralSchema,
  UuidParamSchema,
} from './schemas/agenda.schemas';

export const publicAgendaRouter = Router();
publicAgendaRouter.get(
  '/:slug/agenda.ics',
  validateDto({ params: SlugParamSchema }),
  asyncHandler(feedIcsController)
);

export const agendaRouter = Router();
agendaRouter.use(authMiddleware, tenantGuard);

// Categorias
agendaRouter.get('/categorias', asyncHandler(listCategoriasController));
agendaRouter.post(
  '/categorias',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ body: CreateAgendaCategoriaSchema }),
  asyncHandler(createCategoriaController)
);
agendaRouter.patch(
  '/categorias/:id',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ params: UuidParamSchema, body: UpdateAgendaCategoriaSchema }),
  asyncHandler(updateCategoriaController)
);
agendaRouter.delete(
  '/categorias/:id',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ params: UuidParamSchema }),
  asyncHandler(deleteCategoriaController)
);

// Calendário & Atividades
agendaRouter.get(
  '/calendario',
  validateDto({ query: CalendarioQuerySchema }),
  asyncHandler(calendarioController)
);
agendaRouter.post(
  '/atividades',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ body: CreateAtividadeSchema }),
  asyncHandler(createAtividadeController)
);
agendaRouter.patch(
  '/atividades/:id',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ params: UuidParamSchema, body: UpdateAtividadeSchema }),
  asyncHandler(updateAtividadeController)
);
agendaRouter.delete(
  '/atividades/:id',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ params: UuidParamSchema }),
  asyncHandler(deleteAtividadeController)
);

// Eventos, Inscrições & Check-in
agendaRouter.get('/eventos', asyncHandler(listEventosController));
agendaRouter.post(
  '/eventos',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ body: CreateEventoSchema }),
  asyncHandler(createEventoController)
);
agendaRouter.get(
  '/eventos/:id',
  validateDto({ params: UuidParamSchema }),
  asyncHandler(getEventoDetailController)
);
agendaRouter.patch(
  '/eventos/:id',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ params: UuidParamSchema, body: UpdateEventoSchema }),
  asyncHandler(updateEventoController)
);
agendaRouter.post(
  '/eventos/:id/duplicar',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ params: UuidParamSchema }),
  asyncHandler(duplicarEventoController)
);
agendaRouter.delete(
  '/eventos/:id',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ params: UuidParamSchema }),
  asyncHandler(deleteEventoController)
);
agendaRouter.get(
  '/eventos/:id/inscricoes',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL', 'TESOUREIRO_LOCAL'),
  validateDto({ params: UuidParamSchema }),
  asyncHandler(listInscricoesController)
);
agendaRouter.post(
  '/eventos/:id/inscricoes',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'MEMBRO'),
  validateDto({ params: UuidParamSchema, body: CreateInscricaoSchema }),
  asyncHandler(createInscricoesController)
);
agendaRouter.patch(
  '/eventos/:id/inscricoes/:inscricaoId/cancelar',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'MEMBRO'),
  validateDto({ params: InscricaoParamSchema }),
  asyncHandler(cancelarInscricaoController)
);
agendaRouter.post(
  '/eventos/:id/checkin',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL', 'LIDER_CELULA'),
  validateDto({ params: UuidParamSchema, body: CheckinOnlineSchema }),
  asyncHandler(checkinOnlineController)
);
agendaRouter.post(
  '/eventos/:id/checkin/sync',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL', 'LIDER_CELULA'),
  validateDto({ params: UuidParamSchema, body: CheckinOfflineSyncSchema }),
  asyncHandler(checkinSyncController)
);

// Murais
agendaRouter.get('/murais', asyncHandler(listMuraisController));
agendaRouter.post(
  '/murais',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ body: CreateMuralSchema }),
  asyncHandler(createMuralController)
);
agendaRouter.patch(
  '/murais/:id',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ params: UuidParamSchema, body: UpdateMuralSchema }),
  asyncHandler(updateMuralController)
);
agendaRouter.delete(
  '/murais/:id',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL'),
  validateDto({ params: UuidParamSchema }),
  asyncHandler(deleteMuralController)
);
